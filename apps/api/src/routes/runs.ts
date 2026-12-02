import type {
  BotRepository,
  RepositoryBundle,
  RuleRepository,
  RunEventRepository,
  RunOutboxRepository,
  RunRepository,
} from '@bothub/core';
import type { TriggerType } from '@bothub/shared';
import type { FastifyInstance } from 'fastify';
import { HttpError } from '../auth/errors';
import { createRunIntent } from '../run-intent';
import { requireSession } from './auth';
import type { SessionRecord, SessionStore } from '../auth/stores';

export interface RunsRoutesOptions {
  sessionStore: SessionStore;
  bots: BotRepository;
  rules: RuleRepository;
  runs: RunRepository;
  /** Ausente em instalações antigas: a timeline simplesmente aparece vazia. */
  events?: RunEventRepository;
  /** Presente no bundle Prisma: grava Run + evento + outbox atomicamente. */
  transaction?: RepositoryBundle['transaction'];
  outbox?: RunOutboxRepository;
  enqueueManualRun: (input: {
    runId: string;
    ruleId: string;
    trigger?: TriggerType;
    outboxId?: string;
  }) => Promise<void>;
}

interface IdParams {
  ruleId?: string;
  botId?: string;
}

export async function runsRoutes(app: FastifyInstance, options: RunsRoutesOptions): Promise<void> {
  /** Cria o Run antes de enfileirar, para que a resposta já traga o runId. */
  async function startRun(session: SessionRecord, botId: string, ruleId: string) {
    const rule = await options.rules.findById(ruleId);
    if (!rule || rule.botId !== botId) throw new HttpError(404, 'Regra não encontrada');
    const bot = await options.bots.findById(botId);
    if (!bot || bot.userId !== session.userId) throw new HttpError(403, 'Bot não pertence ao usuário');

    const run = await createRunIntent(
      {
        botId: bot.id,
        ruleId: rule.id,
        trigger: 'MANUAL',
        event: {
          kind: 'rule.queued',
          tone: 'info',
          message: 'Execução enfileirada pelo painel',
          details: { trigger: 'MANUAL' },
        },
      },
      {
        runs: options.runs,
        events: options.events,
        transaction: options.transaction,
        outbox: options.outbox,
        enqueue: ({ runId, ruleId, trigger, outboxId }) =>
          options.enqueueManualRun({ runId, ruleId, trigger, outboxId }),
      },
    );
    return { runId: run.id, status: 'QUEUED' as const };
  }

  app.post('/rules/:ruleId/run', async (request, reply) => {
    const session = await requireSession(request, options.sessionStore);
    const { ruleId } = request.params as IdParams;
    if (!ruleId) throw new HttpError(400, 'ruleId obrigatório');
    const rule = await options.rules.findById(ruleId);
    if (!rule) throw new HttpError(404, 'Regra não encontrada');
    return reply.code(202).send(await startRun(session, rule.botId, rule.id));
  });

  /** Rota da especificação: dispara uma regra do bot (a primeira ativa por padrão). */
  app.post('/bots/:botId/run', async (request, reply) => {
    const session = await requireSession(request, options.sessionStore);
    const { botId } = request.params as IdParams;
    if (!botId) throw new HttpError(400, 'botId obrigatório');
    const body = (request.body ?? {}) as { ruleId?: string };
    let ruleId = body.ruleId;
    if (!ruleId) {
      const rules = await options.rules.listByBot(botId);
      const rule = rules.find((entry) => entry.enabled) ?? rules[0];
      if (!rule) throw new HttpError(404, 'Bot não possui regras');
      ruleId = rule.id;
    }
    return reply.code(202).send(await startRun(session, botId, ruleId));
  });

  async function assertBotOwnership(session: SessionRecord, botId: string) {
    const bot = await options.bots.findById(botId);
    if (!bot || bot.userId !== session.userId) throw new HttpError(403, 'Bot não pertence ao usuário');
  }

  async function loadRunsSnapshot(botId: string) {
    const page = options.runs.listByBotPage
      ? await options.runs.listByBotPage(botId, { limit: 50 })
      : {
          runs: await options.runs.listByBot(botId, 50),
          nextCursor: null,
          hasMore: false,
        };
    return page;
  }

  async function loadEventsSnapshot(botId: string) {
    if (options.events?.listByBotPage) {
      return options.events.listByBotPage(botId, { limit: 200 });
    }
    return {
      events: options.events ? await options.events.listByBot(botId, 200) : [],
      nextCursor: null,
      hasMore: false,
    };
  }

  app.get('/bots/:botId/runs', async (request) => {
    const session = await requireSession(request, options.sessionStore);
    const { botId } = request.params as IdParams;
    if (!botId) throw new HttpError(400, 'botId obrigatório');
    await assertBotOwnership(session, botId);
    return loadRunsSnapshot(botId);
  });

  app.get('/bots/:botId/events', async (request) => {
    const session = await requireSession(request, options.sessionStore);
    const { botId } = request.params as IdParams;
    if (!botId) throw new HttpError(400, 'botId obrigatório');
    await assertBotOwnership(session, botId);
    return loadEventsSnapshot(botId);
  });

  app.get('/bots/:botId/runs/stream', async (request, reply) => {
    const session = await requireSession(request, options.sessionStore);
    const { botId } = request.params as IdParams;
    if (!botId) throw new HttpError(400, 'botId obrigatório');
    await assertBotOwnership(session, botId);

    reply.hijack();
    const raw = reply.raw;
    raw.statusCode = 200;
    raw.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    raw.setHeader('Cache-Control', 'no-cache, no-transform');
    raw.setHeader('Connection', 'keep-alive');
    raw.setHeader('X-Accel-Buffering', 'no');
    raw.flushHeaders?.();

    let closed = false;
    const timerRef: { current?: ReturnType<typeof setInterval> } = {};

    const send = (event: string, payload: unknown) => {
      if (closed) return;
      raw.write(`event: ${event}\n`);
      raw.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    const heartbeat = setInterval(() => {
      if (!closed) raw.write(': ping\n\n');
    }, 15_000);

    const cleanup = () => {
      if (closed) return;
      closed = true;
      if (timerRef.current !== undefined) clearInterval(timerRef.current);
      clearInterval(heartbeat);
    };

    raw.on('close', cleanup);
    raw.on('error', cleanup);

    try {
      const [runsPage, eventsPage] = await Promise.all([
        loadRunsSnapshot(botId),
        loadEventsSnapshot(botId),
      ]);
      send('snapshot', {
        runs: runsPage.runs,
        events: eventsPage.events,
        at: new Date().toISOString(),
      });
    } catch (error) {
      send('error', { message: (error as Error).message ?? 'Falha ao carregar dados' });
      cleanup();
      raw.end();
      return;
    }

    if (closed) return;

    let running = false;
    timerRef.current = setInterval(async () => {
      if (closed || running) return;
      running = true;
      try {
        const [runsPage, eventsPage] = await Promise.all([
          loadRunsSnapshot(botId),
          loadEventsSnapshot(botId),
        ]);
        send('update', {
          runs: runsPage.runs,
          events: eventsPage.events,
          at: new Date().toISOString(),
        });
      } catch {
        send('error', { message: 'Falha ao sincronizar' });
        cleanup();
        raw.end();
      } finally {
        running = false;
      }
    }, 2_000);
  });
}
