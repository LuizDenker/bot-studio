import type { CanonicalItem, TargetKind, TriggerType } from '@bothub/shared';
import {
  MemoryLockStore,
  MemoryQuotaBudget,
  asDiscoveryProvider,
  runRule,
  type EngineDeps,
  type TargetAdapter,
} from '@bothub/core';
import { createInMemoryRepositories } from '../../../packages/core/test/in-memory';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app';
import { createRunEventWriter } from '../src/run-events';
import { createInMemoryOAuthStore, createInMemorySessionStore } from './support';

const published: CanonicalItem = {
  fingerprint: 'fp-release-e2e',
  provider: 'YOUTUBE',
  externalId: 'release-e2e',
  type: 'VIDEO',
  title: 'Lançamento de release',
  url: 'https://www.youtube.com/watch?v=release-e2e',
  durationSec: 240,
  publishedAt: new Date('2026-11-30T12:00:00Z'),
};

const targetAdapter = (kind: TargetKind): TargetAdapter => ({
  kind,
  async add() {
    return { status: 'ADDED', externalId: `ext-${kind.toLowerCase()}` };
  },
});

async function setup() {
  const repos = createInMemoryRepositories();
  const sessionStore = createInMemorySessionStore();
  const oauthStore = createInMemoryOAuthStore();
  const enqueueManualRun = vi.fn(
    async (_input: {
      runId: string;
      ruleId: string;
      trigger?: TriggerType;
      outboxId?: string;
    }) => {},
  );

  const app = await buildApp({
    logger: false,
    sessionStore,
    oauthStore,
    users: repos.users,
    bots: repos.bots,
    rules: repos.rules,
    runs: repos.runs,
    events: repos.events,
    items: repos.items,
    subscriptions: repos.subscriptions,
    targets: repos.targets,
    transaction: repos.transaction,
    outbox: repos.outbox,
    enqueueManualRun,
    allowDevSession: true,
    publicBaseUrl: 'https://bothub.test',
    cacheMaxAge: 60,
  });

  const login = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/dev-session',
    payload: { email: 'release-e2e@example.com', name: 'Ana' },
  });
  expect(login.statusCode).toBe(201);
  const cookie = login.cookies.find((entry) => entry.name === 'bothub_session')?.value;
  expect(cookie).toBeTruthy();

  return { app, repos, sessionStore, oauthStore, enqueueManualRun, cookie: cookie! };
}

type Context = Awaited<ReturnType<typeof setup>>;
let ctx: Context;

beforeEach(async () => {
  ctx = await setup();
});

afterEach(async () => {
  await ctx.app.close();
});

describe('E2E de release', () => {
  it('executa o fluxo clonar → rodar → eventos → assinar → baixar → revogar', async () => {
    const catalog = await ctx.app.inject({ method: 'GET', url: '/api/v1/catalog' });
    expect(catalog.statusCode).toBe(200);
    expect(catalog.json().presets).toHaveLength(3);

    const clone = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/catalog/synthwave-semanal/clone',
      cookies: { bothub_session: ctx.cookie },
    });
    expect(clone.statusCode).toBe(201);
    const bot = clone.json().bot as { id: string };

    const rules = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/bots/${bot.id}/rules`,
      cookies: { bothub_session: ctx.cookie },
    });
    expect(rules.statusCode).toBe(200);
    const rule = rules.json().rules[0] as { id: string; type: string };
    expect(rule.type).toBe('youtube.search');

    const targets = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/bots/${bot.id}/targets`,
      cookies: { bothub_session: ctx.cookie },
    });
    expect(targets.json().targets).toHaveLength(2);

    const run = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/bots/${bot.id}/run`,
      cookies: { bothub_session: ctx.cookie },
      payload: { ruleId: rule.id },
    });
    expect(run.statusCode).toBe(202);
    expect(run.json()).toMatchObject({ status: 'QUEUED' });
    expect(ctx.enqueueManualRun).toHaveBeenCalledTimes(1);

    const call = ctx.enqueueManualRun.mock.calls[0];
    if (!call) throw new Error('enqueueManualRun não foi chamado');
    const intent = call[0];
    expect(intent).toMatchObject({ ruleId: rule.id, trigger: 'MANUAL' });
    expect(intent.outboxId).toBeTruthy();

    const deps: EngineDeps = {
      repositories: ctx.repos,
      providers: {
        'youtube.search': asDiscoveryProvider({
          id: 'YOUTUBE',
          async discover() {
            return [published];
          },
        }),
      },
      locks: new MemoryLockStore(),
      quota: new MemoryQuotaBudget(),
      adapters: {
        M3U8: targetAdapter('M3U8'),
        YOUTUBE_PLAYLIST: targetAdapter('YOUTUBE_PLAYLIST'),
      },
      onEvent: createRunEventWriter(ctx.repos.events, ctx.repos.rules),
    };
    const executed = await runRule(
      { ruleId: rule.id, runId: intent.runId, trigger: 'MANUAL' },
      deps,
    );
    expect(executed.status).toBe('SUCCEEDED');
    expect(executed.stats).toMatchObject({ found: 1, added: 2, failed: 0 });

    const runs = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/bots/${bot.id}/runs?limit=10`,
      cookies: { bothub_session: ctx.cookie },
    });
    expect(runs.statusCode).toBe(200);
    expect(runs.json()).toMatchObject({ hasMore: false, nextCursor: null });
    expect(runs.json().runs[0]).toMatchObject({ status: 'SUCCEEDED', queuedAt: expect.any(String) });

    const events = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/bots/${bot.id}/events?limit=20`,
      cookies: { bothub_session: ctx.cookie },
    });
    expect(events.statusCode).toBe(200);
    const kinds = events.json().events.map((event: { kind: string }) => event.kind);
    expect(kinds).toContain('rule.queued');
    expect(kinds).toContain('rule.started');
    expect(kinds).toContain('rule.finished');

    const subscription = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/bots/${bot.id}/subscriptions`,
      cookies: { bothub_session: ctx.cookie },
      payload: { format: 'RSS_FEED' },
    });
    expect(subscription.statusCode).toBe(201);
    const feedUrl = subscription.json().url as string;

    const feed = await ctx.app.inject({ method: 'GET', url: feedUrl });
    expect(feed.statusCode).toBe(200);
    expect(feed.headers['cache-control']).toBe('private, max-age=60');
    expect(feed.body).toContain('Lançamento de release');
    expect(feed.body).toContain('https://www.youtube.com/watch?v=release-e2e');

    const revoked = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/v1/subscriptions/${subscription.json().id}`,
      cookies: { bothub_session: ctx.cookie },
    });
    expect(revoked.json()).toEqual({ revoked: true });
    const afterRevoke = await ctx.app.inject({ method: 'GET', url: feedUrl });
    expect(afterRevoke.statusCode).toBe(404);
  });

  it('bloqueia um segundo usuário em todo o bot do primeiro', async () => {
    const bot = await ctx.repos.bots.create({ userId: 'usr-other', name: 'Bot privado' });
    await ctx.repos.rules.create({
      botId: bot.id,
      type: 'rss.aggregate',
      trigger: { type: 'MANUAL' },
      config: {},
    });
    const secondLogin = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/dev-session',
      payload: { email: 'intruso@example.com' },
    });
    const intruderCookie = secondLogin.cookies.find(
      (entry) => entry.name === 'bothub_session',
    )?.value;
    expect(intruderCookie).toBeTruthy();

    for (const [method, url] of [
      ['GET', `/api/v1/bots/${bot.id}/runs`],
      ['GET', `/api/v1/bots/${bot.id}/events`],
      ['GET', `/api/v1/bots/${bot.id}/rules`],
      ['POST', `/api/v1/bots/${bot.id}/run`],
      ['POST', `/api/v1/bots/${bot.id}/subscriptions`],
    ] as const) {
      const response = await ctx.app.inject({
        method,
        url,
        cookies: { bothub_session: intruderCookie! },
        ...(method === 'POST' ? { payload: {} } : {}),
      });
      expect(response.statusCode, `${method} ${url}`).toBe(403);
    }
  });

  it('expõe a especificação e a Swagger UI sem autenticação', async () => {
    const spec = await ctx.app.inject({ method: 'GET', url: '/openapi.json' });
    expect(spec.statusCode).toBe(200);
    expect(spec.json().openapi).toBe('3.1.0');

    const ui = await ctx.app.inject({ method: 'GET', url: '/docs/' });
    expect(ui.statusCode).toBe(200);
    expect(ui.body).toContain('swagger-ui');
  });
});
