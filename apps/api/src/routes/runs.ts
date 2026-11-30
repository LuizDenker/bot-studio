import type {
  BotRepository,
  RuleRepository,
  RunEventRepository,
  RunRepository,
} from '@bothub/core';
import type { FastifyInstance } from 'fastify';
import { HttpError } from '../auth/errors';
import { requireSession } from './auth';
import type { SessionRecord, SessionStore } from '../auth/stores';

export interface RunsRoutesOptions {
  sessionStore: SessionStore;
  bots: BotRepository;
  rules: RuleRepository;
  runs: RunRepository;
  /** Ausente em instalações antigas: a timeline simplesmente aparece vazia. */
  events?: RunEventRepository;
  enqueueManualRun: (input: { runId: string; ruleId: string }) => Promise<void>;
}

interface IdParams {
  ruleId?: string;
  botId?: string;
}

function parseLimit(value: unknown): number {
  const parsed = typeof value === 'string' ? Number(value) : Number.NaN;
  return Number.isFinite(parsed) ? Math.max(1, Math.min(200, Math.floor(parsed))) : 200;
}

export async function runsRoutes(app: FastifyInstance, options: RunsRoutesOptions): Promise<void> {
  /** Cria o Run antes de enfileirar, para que a resposta já traga o runId. */
  async function startRun(session: SessionRecord, botId: string, ruleId: string) {
    const rule = await options.rules.findById(ruleId);
    if (!rule || rule.botId !== botId) throw new HttpError(404, 'Regra não encontrada');
    const bot = await options.bots.findById(botId);
    if (!bot || bot.userId !== session.userId) throw new HttpError(403, 'Bot não pertence ao usuário');

    const run = await options.runs.create({ botId: bot.id, ruleId: rule.id, trigger: 'MANUAL' });
    if (options.events) {
      await options.events.create({
        botId: bot.id,
        runId: run.id,
        ruleId: rule.id,
        kind: 'rule.queued',
        tone: 'info',
        message: 'Execução enfileirada pelo painel',
        details: { trigger: 'MANUAL' },
      });
    }
    await options.enqueueManualRun({ runId: run.id, ruleId: rule.id });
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

  app.get('/bots/:botId/runs', async (request) => {
    const session = await requireSession(request, options.sessionStore);
    const { botId } = request.params as IdParams;
    if (!botId) throw new HttpError(400, 'botId obrigatório');
    const bot = await options.bots.findById(botId);
    if (!bot || bot.userId !== session.userId) throw new HttpError(403, 'Bot não pertence ao usuário');
    return { runs: await options.runs.listByBot(botId, 50) };
  });

  app.get('/bots/:botId/events', async (request) => {
    const session = await requireSession(request, options.sessionStore);
    const { botId } = request.params as IdParams;
    if (!botId) throw new HttpError(400, 'botId obrigatório');
    const bot = await options.bots.findById(botId);
    if (!bot || bot.userId !== session.userId) throw new HttpError(403, 'Bot não pertence ao usuário');
    const { limit } = request.query as { limit?: string };
    return { events: options.events ? await options.events.listByBot(botId, parseLimit(limit)) : [] };
  });
}
