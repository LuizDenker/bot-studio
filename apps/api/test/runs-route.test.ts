import type {
  BotRecord,
  BotRepository,
  NewRunEvent,
  RuleRecord,
  RuleRepository,
  RunEventRecord,
  RunEventRepository,
  RunRecord,
  RunRepository,
} from '@bothub/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app';
import { createInMemorySessionStore, createSessionToken } from './support';

const sessionStore = createInMemorySessionStore();
const bots = new Map<string, BotRecord>();
const rules = new Map<string, RuleRecord>();
const runs = new Map<string, RunRecord>();
const events = new Map<string, RunEventRecord>();
let sequence = 0;
const enqueue = vi.fn(async () => {});

const botsRepo: BotRepository = {
  async create() {
    throw new Error('não usado');
  },
  async findById(id) {
    return bots.get(id) ?? null;
  },
  async listByUser(userId) {
    return [...bots.values()].filter((bot) => bot.userId === userId);
  },
  async update() {
    throw new Error('não usado');
  },
  async delete() {
    throw new Error('não usado');
  },
};

const rulesRepo: RuleRepository = {
  async create() {
    throw new Error('não usado');
  },
  async findById(id) {
    return rules.get(id) ?? null;
  },
  async listByBot(botId) {
    return [...rules.values()].filter((rule) => rule.botId === botId);
  },
  async listAll() {
    return [...rules.values()];
  },
  async update() {
    throw new Error('não usado');
  },
  async updateLastRun() {},
  async delete() {
    throw new Error('não usado');
  },
};

const runsRepo: RunRepository = {
  async create(input) {
    const id = `run_${++sequence}`;
    const run: RunRecord = {
      id,
      botId: input.botId,
      ruleId: input.ruleId ?? null,
      trigger: input.trigger ?? 'MANUAL',
      status: 'QUEUED',
      stats: { found: 0, added: 0, skipped: 0, failed: 0, quotaUsed: 0 },
      error: null,
      queuedAt: new Date(),
      startedAt: new Date(),
      finishedAt: null,
    };
    runs.set(id, run);
    return run;
  },
  async start(id) {
    const run = runs.get(id);
    if (!run) throw new Error('run não encontrado');
    run.status = 'RUNNING';
    return run;
  },
  async finish(id, status, stats, error = null) {
    const run = runs.get(id);
    if (!run) throw new Error('run não encontrado');
    run.status = status;
    run.stats = stats;
    run.error = error;
    run.finishedAt = new Date();
    return run;
  },
  async listByBot(botId, limit = 20) {
    return [...runs.values()]
      .filter((run) => run.botId === botId)
      .slice(0, limit);
  },
};

const eventsRepo: RunEventRepository = {
  async create(input: NewRunEvent) {
    const event: RunEventRecord = {
      id: `event_${events.size + 1}`,
      botId: input.botId,
      runId: input.runId ?? null,
      ruleId: input.ruleId ?? null,
      kind: input.kind,
      tone: input.tone ?? 'info',
      message: input.message,
      details: input.details ?? {},
      createdAt: new Date(),
    };
    events.set(event.id, event);
    return event;
  },
  async listByBot(botId, limit = 200) {
    return [...events.values()]
      .filter((event) => event.botId === botId)
      .slice(0, limit);
  },
  async listByRun(runId, limit = 200) {
    return [...events.values()]
      .filter((event) => event.runId === runId)
      .slice(0, limit);
  },
};

async function setup() {
  const app = await buildApp({
    logger: false,
    sessionStore,
    bots: botsRepo,
    rules: rulesRepo,
    runs: runsRepo,
    events: eventsRepo,
    enqueueManualRun: enqueue,
  });

  bots.set('bot-1', {
    id: 'bot-1',
    userId: 'user-1',
    name: 'Bot',
    description: null,
    timezone: 'America/Sao_Paulo',
    enabled: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  rules.set('rule-1', {
    id: 'rule-1',
    botId: 'bot-1',
    type: 'youtube.search',
    config: { query: 'synthwave', maxResults: 10 },
    trigger: { type: 'CRON', cron: '0 9 * * 5', tz: 'America/Sao_Paulo' },
    enabled: true,
    lastRunAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  return { app, cookie: await createSessionToken(sessionStore, 'user-1') };
}

describe('rotas de execução', () => {
  let app: Awaited<ReturnType<typeof setup>>['app'];
  let cookie: string;

  beforeEach(async () => {
    bots.clear();
    rules.clear();
    runs.clear();
    events.clear();
    enqueue.mockClear();
    ({ app, cookie } = await setup());
  });

  afterEach(async () => {
    await app.close();
  });

  it('exige sessão para disparar uma regra', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/rules/rule-1/run',
    });
    expect(response.statusCode).toBe(401);
  });

  it('cria o Run e enfileira a execução manual', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/rules/rule-1/run',
      cookies: { bothub_session: cookie },
    });

    expect(response.statusCode).toBe(202);
    expect(response.json()).toMatchObject({ status: 'QUEUED', runId: 'run_1' });
    expect(enqueue).toHaveBeenCalledWith({
      runId: 'run_1',
      ruleId: 'rule-1',
      trigger: 'MANUAL',
    });
    expect(runs.get('run_1')).toMatchObject({
      status: 'QUEUED',
      trigger: 'MANUAL',
      botId: 'bot-1',
      ruleId: 'rule-1',
    });
    expect([...events.values()]).toMatchObject([
      { kind: 'rule.queued', runId: 'run_1', botId: 'bot-1', tone: 'info' },
    ]);
  });

  it('nega o disparo de uma regra de outro usuário', async () => {
    bots.set('bot-1', { ...bots.get('bot-1')!, userId: 'user-2' });
    const otherCookie = await createSessionToken(sessionStore, 'user-1');

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/rules/rule-1/run',
      cookies: { bothub_session: otherCookie },
    });

    expect(response.statusCode).toBe(403);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('lista os runs do bot', async () => {
    await runsRepo.create({ botId: 'bot-1', ruleId: 'rule-1', trigger: 'CRON' });
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/bots/bot-1/runs',
      cookies: { bothub_session: cookie },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().runs).toHaveLength(1);
  });

  it('exige sessão para ler a timeline', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/bots/bot-1/events',
    });
    expect(response.statusCode).toBe(401);
  });

  it('lista os eventos do bot com limite e escopo de usuário', async () => {
    await eventsRepo.create({
      botId: 'bot-1',
      runId: 'run_1',
      ruleId: 'rule-1',
      kind: 'rule.finished',
      tone: 'success',
      message: 'Execução concluída',
      details: { status: 'SUCCEEDED' },
    });
    await eventsRepo.create({
      botId: 'bot-2',
      kind: 'rule.locked',
      message: 'Outro bot',
    });

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/bots/bot-1/events?limit=10',
      cookies: { bothub_session: cookie },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json().events).toHaveLength(1);
    expect(response.json().events[0]).toMatchObject({
      kind: 'rule.finished',
      tone: 'success',
      runId: 'run_1',
      message: 'Execução concluída',
    });

    bots.set('bot-1', { ...bots.get('bot-1')!, userId: 'user-2' });
    const forbidden = await app.inject({
      method: 'GET',
      url: '/api/v1/bots/bot-1/events',
      cookies: { bothub_session: cookie },
    });
    expect(forbidden.statusCode).toBe(403);
  });

  it('protege o stream de execuções e entrega o snapshot inicial', async () => {
    const unauthorized = await app.inject({
      method: 'GET',
      url: '/api/v1/bots/bot-1/runs/stream',
    });
    expect(unauthorized.statusCode).toBe(401);

    await runsRepo.create({ botId: 'bot-1', ruleId: 'rule-1', trigger: 'CRON' });
    await eventsRepo.create({
      botId: 'bot-1',
      runId: 'run_1',
      ruleId: 'rule-1',
      kind: 'rule.queued',
      message: 'Na fila',
    });

    await app.listen({ port: 0, host: '127.0.0.1' });
    const address = app.server.address();
    if (!address || typeof address === 'string') throw new Error('porta indisponível');

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4_000);
    try {
      const response = await fetch(
        `http://127.0.0.1:${address.port}/api/v1/bots/bot-1/runs/stream`,
        {
          headers: { cookie: `bothub_session=${cookie}` },
          signal: controller.signal,
        },
      );
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toContain('text/event-stream');

      const reader = response.body?.getReader();
      if (!reader) throw new Error('sem corpo no stream');
      const decoder = new TextDecoder();
      let buffer = '';
      while (!buffer.includes('event: snapshot')) {
        const chunk = await reader.read();
        if (chunk.done) break;
        buffer += decoder.decode(chunk.value, { stream: true });
      }

      expect(buffer).toContain('event: snapshot');
      const payloadLine = buffer
        .split('\n')
        .find((line) => line.startsWith('data: ') && line.includes('"runs"'));
      expect(payloadLine).toBeTruthy();
      const payload = JSON.parse(payloadLine!.slice('data: '.length)) as {
        runs: unknown[];
        events: unknown[];
      };
      expect(payload.runs).toHaveLength(1);
      expect(payload.events).toHaveLength(1);
      await reader.cancel();
    } finally {
      clearTimeout(timeout);
      controller.abort();
    }
  });
});
