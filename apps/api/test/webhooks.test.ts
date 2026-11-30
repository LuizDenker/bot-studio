import { createHmac } from 'node:crypto';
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
import type { AppOptions } from '../src/auth/options';
import { createFakeRedis } from './support-redis';

const secret = 'webhook-secret-de-teste';
const bots = new Map<string, BotRecord>();
const rules = new Map<string, RuleRecord>();
const runs = new Map<string, RunRecord>();
const events = new Map<string, RunEventRecord>();
const enqueue = vi.fn(async () => {});
let sequence = 0;

const botsRepo: BotRepository = {
  async create() {
    throw new Error('não usado');
  },
  async findById(id) {
    return bots.get(id) ?? null;
  },
  async listByUser() {
    return [];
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
  async listByBot() {
    return [];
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
  async start() {
    throw new Error('não usado');
  },
  async finish() {
    throw new Error('não usado');
  },
  async listByBot() {
    return [...runs.values()];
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
  async listByBot() {
    return [...events.values()];
  },
  async listByRun() {
    return [...events.values()];
  },
};

function sign(rawBody: string, timestamp = String(Date.now()), value = secret): string {
  return `sha256=${createHmac('sha256', `webhook:${value}`)
    .update(`${timestamp}.`)
    .update(rawBody)
    .digest('hex')}`;
}

function payload(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    ruleId: 'rule-1',
    event: 'novo-video',
    data: { id: 'abc' },
    jti: 'entrega-unica-0001',
    ...overrides,
  });
}

async function injectWebhook(
  app: Awaited<ReturnType<typeof buildApp>>,
  rawBody: string,
  options: { provider?: string; timestamp?: string; signature?: string } = {},
) {
  const timestamp = options.timestamp ?? String(Date.now());
  const signature = options.signature ?? sign(rawBody, timestamp);
  return app.inject({
    method: 'POST',
    url: `/webhooks/${options.provider ?? 'youtube'}`,
    headers: {
      'content-type': 'application/json',
      'x-bothub-timestamp': timestamp,
      'x-bothub-signature': signature,
    },
    payload: rawBody,
  });
}

async function setup(overrides: AppOptions = {}) {
  const app = await buildApp({
    logger: false,
    bots: botsRepo,
    rules: rulesRepo,
    runs: runsRepo,
    events: eventsRepo,
    enqueueManualRun: enqueue,
    webhookSecret: secret,
    ...overrides,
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
    config: {},
    trigger: { type: 'WEBHOOK', tz: 'America/Sao_Paulo' },
    enabled: true,
    lastRunAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  return app;
}

describe('webhooks assinados', () => {
  let app: Awaited<ReturnType<typeof setup>>;

  beforeEach(async () => {
    bots.clear();
    rules.clear();
    runs.clear();
    events.clear();
    enqueue.mockClear();
    sequence = 0;
    app = await setup();
  });

  afterEach(async () => {
    await app.close();
  });

  it('cria o Run e enfileira a regra WEBHOOK', async () => {
    const response = await injectWebhook(app, payload());

    expect(response.statusCode).toBe(202);
    expect(response.json()).toMatchObject({ status: 'QUEUED', runId: 'run_1' });
    expect(runs.get('run_1')).toMatchObject({
      trigger: 'WEBHOOK',
      botId: 'bot-1',
      ruleId: 'rule-1',
    });
    expect(enqueue).toHaveBeenCalledWith({
      runId: 'run_1',
      ruleId: 'rule-1',
      trigger: 'WEBHOOK',
    });
    expect([...events.values()]).toMatchObject([
      { kind: 'rule.queued', tone: 'info', details: { provider: 'youtube', event: 'novo-video' } },
    ]);
  });

  it('rejeita assinatura inválida e timestamp antigo', async () => {
    const raw = payload();
    const invalid = await injectWebhook(app, raw, { signature: sign(raw, undefined, 'outro') });
    expect(invalid.statusCode).toBe(401);

    const stale = await injectWebhook(app, raw, {
      timestamp: String(Date.now() - 10 * 60 * 1000),
    });
    expect(stale.statusCode).toBe(401);
    expect(enqueue).not.toHaveBeenCalled();
    expect(runs.size).toBe(0);
  });

  it('exige assinatura e payload válidos', async () => {
    const missing = await app.inject({
      method: 'POST',
      url: '/webhooks/youtube',
      headers: { 'content-type': 'application/json' },
      payload: payload(),
    });
    expect(missing.statusCode).toBe(401);

    const invalidPayload = await injectWebhook(app, JSON.stringify({ ruleId: '' }));
    expect(invalidPayload.statusCode).toBe(400);
  });

  it('nega provider incompatível, regra CRON e bot desativado', async () => {
    const wrongProvider = await injectWebhook(app, payload(), { provider: 'spotify' });
    expect(wrongProvider.statusCode).toBe(400);

    rules.set('rule-1', { ...rules.get('rule-1')!, trigger: { type: 'CRON', cron: '0 9 * * *' } });
    const cronRule = await injectWebhook(app, payload({ jti: 'entrega-cron-0001' }), {
      provider: 'generic',
    });
    expect(cronRule.statusCode).toBe(409);

    rules.set('rule-1', { ...rules.get('rule-1')!, trigger: { type: 'WEBHOOK' } });
    bots.set('bot-1', { ...bots.get('bot-1')!, enabled: false });
    const disabledBot = await injectWebhook(app, payload({ jti: 'entrega-bot-off-0001' }));
    expect(disabledBot.statusCode).toBe(409);

    expect(enqueue).not.toHaveBeenCalled();
  });

  it('aceita o provider generic para qualquer tipo de regra', async () => {
    const response = await injectWebhook(app, payload(), { provider: 'generic' });
    expect(response.statusCode).toBe(202);
  });

  it('rejeita replay da mesma entrega assinada', async () => {
    const raw = payload();
    const first = await injectWebhook(app, raw);
    expect(first.statusCode).toBe(202);

    const replay = await injectWebhook(app, raw);
    expect(replay.statusCode).toBe(401);
    expect(replay.json()).toMatchObject({ error: 'Entrega já processada' });
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(runs.size).toBe(1);
  });

  it('aceita jtis distintos para entregas de mesmo conteúdo', async () => {
    const first = await injectWebhook(app, payload({ jti: 'entrega-unica-0002' }));
    const second = await injectWebhook(app, payload({ jti: 'entrega-unica-0003' }));
    expect(first.statusCode).toBe(202);
    expect(second.statusCode).toBe(202);
    expect(runs.size).toBe(2);
  });

  it('exige jti explícito em produção', async () => {
    const productionApp = await buildApp({
      logger: false,
      bots: botsRepo,
      rules: rulesRepo,
      runs: runsRepo,
      events: eventsRepo,
      enqueueManualRun: enqueue,
      webhookSecret: secret,
      nodeEnv: 'production',
    });
    try {
      const withoutJti = await injectWebhook(productionApp, payload({ jti: undefined }));
      expect(withoutJti.statusCode).toBe(401);
      expect(withoutJti.json()).toMatchObject({ error: 'Identificador da entrega ausente' });

      const withJti = await injectWebhook(productionApp, payload({ jti: 'entrega-unica-0004' }));
      expect(withJti.statusCode).toBe(202);
    } finally {
      await productionApp.close();
    }
  });

  it('compartilha o jti entre duas instâncias quando Redis é injetado', async () => {
    const redis = createFakeRedis();
    const apiA = await setup({ redis: redis.asRedis() });
    const apiB = await setup({ redis: redis.asRedis() });

    try {
      const jti = 'entrega-redis-0001';
      const raw = payload({ jti });
      const first = await injectWebhook(apiA, raw);
      expect(first.statusCode).toBe(202);
      expect(redis.data.has(`bothub:webhook:jti:${jti}`)).toBe(true);

      const replay = await injectWebhook(apiB, raw);
      expect(replay.statusCode).toBe(401);
      expect(replay.json()).toMatchObject({ error: 'Entrega já processada' });
      expect(enqueue).toHaveBeenCalledTimes(1);
    } finally {
      await apiA.close();
      await apiB.close();
    }
  });

  it('não aceita assinatura gerada com SESSION_SECRET', async () => {
    const raw = payload();
    const response = await injectWebhook(app, raw, {
      signature: sign(raw, undefined, 'dev-only-change-me'),
    });
    expect(response.statusCode).toBe(401);
    expect(runs.size).toBe(0);
  });
});
