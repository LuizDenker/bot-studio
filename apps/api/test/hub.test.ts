import { createInMemoryRepositories } from '../../../packages/core/test/in-memory';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app';
import {
  createInMemoryOAuthStore,
  createInMemorySessionStore,
  createSessionToken,
} from './support';

async function setup() {
  const repos = createInMemoryRepositories();
  const sessionStore = createInMemorySessionStore();
  const oauthStore = createInMemoryOAuthStore();
  const enqueueManualRun = vi.fn(async () => {});
  const app = await buildApp({
    logger: false,
    sessionStore,
    oauthStore,
    bots: repos.bots,
    rules: repos.rules,
    runs: repos.runs,
    users: repos.users,
    items: repos.items,
    subscriptions: repos.subscriptions,
    targets: repos.targets,
    allowDevSession: true,
    enqueueManualRun,
  });
  const user = await repos.users.findOrCreate('ana@example.com', 'Ana');
  const cookie = await createSessionToken(sessionStore, user.id);
  return { app, repos, user, cookie, enqueueManualRun, sessionStore, oauthStore };
}

type Context = Awaited<ReturnType<typeof setup>>;
let ctx: Context;

beforeEach(async () => {
  ctx = await setup();
});

afterEach(async () => {
  await ctx.app.close();
});

describe('catálogo e clone', () => {
  it('lista presets com filtros de busca, categoria e formato', async () => {
    const all = await ctx.app.inject({ method: 'GET', url: '/api/v1/catalog' });
    expect(all.statusCode).toBe(200);
    expect(all.json().presets).toHaveLength(3);
    expect(all.json().presets[0]).toMatchObject({
      slug: 'synthwave-semanal',
      category: 'YOUTUBE',
      personality: expect.objectContaining({ palette: 'cobalt', voice: expect.any(String) }),
    });

    const search = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/catalog?q=podcast&type=PODCAST',
    });
    expect(search.json().presets).toHaveLength(1);
    expect(search.json().presets[0].slug).toBe('podcast-tech-diario');

    const byFormat = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/catalog?format=XSPF',
    });
    expect(byFormat.json().presets.map((preset: { slug: string }) => preset.slug)).toEqual([
      'agregador-rss',
    ]);
  });

  it('clona um preset com regras e destinos, exigindo sessão', async () => {
    const anonymous = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/catalog/synthwave-semanal/clone',
    });
    expect(anonymous.statusCode).toBe(401);

    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/catalog/synthwave-semanal/clone',
      cookies: { bothub_session: ctx.cookie },
    });
    expect(response.statusCode).toBe(201);
    const bot = response.json().bot;
    expect(bot.name).toBe('Synthwave Semanal');

    const rules = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/bots/${bot.id}/rules`,
      cookies: { bothub_session: ctx.cookie },
    });
    expect(rules.json().rules).toHaveLength(1);
    expect(rules.json().rules[0].type).toBe('youtube.search');

    const targets = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/bots/${bot.id}/targets`,
      cookies: { bothub_session: ctx.cookie },
    });
    expect(targets.json().targets).toHaveLength(2);

    const missing = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/catalog/inexistente/clone',
      cookies: { bothub_session: ctx.cookie },
    });
    expect(missing.statusCode).toBe(404);
  });

  it('gera IDs novos a cada clone do mesmo preset', async () => {
    const first = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/catalog/synthwave-semanal/clone',
      cookies: { bothub_session: ctx.cookie },
    });
    const second = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/catalog/synthwave-semanal/clone',
      cookies: { bothub_session: ctx.cookie },
    });
    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(201);

    const firstTargets = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/bots/${first.json().bot.id}/targets`,
      cookies: { bothub_session: ctx.cookie },
    });
    const secondTargets = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/bots/${second.json().bot.id}/targets`,
      cookies: { bothub_session: ctx.cookie },
    });
    const ids = (body: { json(): { targets: Array<{ id: string }> } }) =>
      body.json().targets.map((target) => target.id);
    expect(ids(firstTargets)).not.toEqual(ids(secondTargets));
  });
});

describe('CRUD do hub', () => {
  async function createBot() {
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/bots',
      cookies: { bothub_session: ctx.cookie },
      payload: { name: 'Meu bot', description: 'Teste', timezone: 'UTC' },
    });
    expect(response.statusCode).toBe(201);
    return response.json().bot as { id: string };
  }

  it('cria, lista, atualiza e remove bots', async () => {
    const bot = await createBot();
    const list = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/bots',
      cookies: { bothub_session: ctx.cookie },
    });
    expect(list.json().bots).toHaveLength(1);

    const patched = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/bots/${bot.id}`,
      cookies: { bothub_session: ctx.cookie },
      payload: { name: 'Bot renomeado', enabled: false },
    });
    expect(patched.json().bot).toMatchObject({ name: 'Bot renomeado', enabled: false });

    const removed = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/v1/bots/${bot.id}`,
      cookies: { bothub_session: ctx.cookie },
    });
    expect(removed.json()).toEqual({ ok: true });
    const after = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/bots',
      cookies: { bothub_session: ctx.cookie },
    });
    expect(after.json().bots).toHaveLength(0);
  });

  it('valida e edita regras com o mesmo schema do motor', async () => {
    const bot = await createBot();
    const invalid = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/bots/${bot.id}/rules`,
      cookies: { bothub_session: ctx.cookie },
      payload: { type: 'youtube.search', trigger: { type: 'CRON' }, params: {} },
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json().error).toContain('Regra inválida');

    const created = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/bots/${bot.id}/rules`,
      cookies: { bothub_session: ctx.cookie },
      payload: {
        type: 'youtube.search',
        trigger: { type: 'CRON', cron: '0 9 * * 5', tz: 'UTC' },
        params: { query: 'teste' },
      },
    });
    expect(created.statusCode).toBe(201);
    const rule = created.json().rule as { id: string };

    const updated = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/rules/${rule.id}`,
      cookies: { bothub_session: ctx.cookie },
      payload: {
        type: 'youtube.search',
        trigger: { type: 'CRON', cron: '0 10 * * 5', tz: 'UTC' },
        params: { query: 'novo termo', maxResults: 5 },
      },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().rule.config).toMatchObject({ query: 'novo termo', maxResults: 5 });

    const disabled = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/rules/${rule.id}`,
      cookies: { bothub_session: ctx.cookie },
      payload: { enabled: false },
    });
    expect(disabled.json().rule.enabled).toBe(false);

    const deleted = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/v1/rules/${rule.id}`,
      cookies: { bothub_session: ctx.cookie },
    });
    expect(deleted.json()).toEqual({ ok: true });
  });

  it('rejeita destino que referencia conta OAuth de outro usuário', async () => {
    const bot = await createBot();
    const other = await ctx.repos.users.findOrCreate('outro@example.com', 'Outro');
    const account = await ctx.oauthStore.upsert({
      userId: other.id,
      provider: 'YOUTUBE',
      providerUserId: 'outro-provider-user',
      accessToken: 'cipher',
      accessTokenIv: 'iv',
      accessTokenTag: 'tag',
      refreshToken: null,
      refreshTokenIv: null,
      refreshTokenTag: null,
      scopes: [],
      expiresAt: null,
    });

    const response = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/bots/${bot.id}/targets`,
      cookies: { bothub_session: ctx.cookie },
      payload: {
        kind: 'YOUTUBE_PLAYLIST',
        name: 'Playlist emprestada',
        config: { accountId: account.id },
      },
    });
    expect(response.statusCode).toBe(403);
  });

  it('gerencia destinos e dispara uma regra pelo bot', async () => {
    const bot = await createBot();
    const created = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/bots/${bot.id}/targets`,
      cookies: { bothub_session: ctx.cookie },
      payload: { kind: 'M3U8', name: 'Playlist', config: { fileName: 'bot.m3u8' } },
    });
    expect(created.statusCode).toBe(201);
    const target = created.json().target as { id: string };

    const rule = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/bots/${bot.id}/rules`,
      cookies: { bothub_session: ctx.cookie },
      payload: {
        type: 'rss.aggregate',
        trigger: { type: 'MANUAL' },
        params: { feeds: ['https://example.com/feed.xml'] },
      },
    });
    expect(rule.statusCode).toBe(201);

    const run = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/bots/${bot.id}/run`,
      cookies: { bothub_session: ctx.cookie },
      payload: {},
    });
    expect(run.statusCode).toBe(202);
    expect(run.json().status).toBe('QUEUED');
    expect(ctx.enqueueManualRun).toHaveBeenCalledTimes(1);

    const runs = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/bots/${bot.id}/runs`,
      cookies: { bothub_session: ctx.cookie },
    });
    expect(runs.json().runs).toHaveLength(1);

    const deleted = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/v1/targets/${target.id}`,
      cookies: { bothub_session: ctx.cookie },
    });
    expect(deleted.json()).toEqual({ ok: true });
  });

  it('dev-session aceita email do seed e mantém o cookie', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/dev-session',
      payload: { email: 'seed@local.dev' },
    });
    expect(response.statusCode).toBe(201);
    const cookie = response.cookies.find((entry) => entry.name === 'bothub_session');
    expect(cookie?.httpOnly).toBe(true);

    const bots = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/bots',
      cookies: { bothub_session: cookie!.value },
    });
    expect(bots.statusCode).toBe(200);
  });

  it('devolve a URL do feed conforme o formato da assinatura', async () => {
    const bot = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/bots',
      cookies: { bothub_session: ctx.cookie },
      payload: { name: 'Saídas' },
    });
    const id = bot.json().bot.id as string;
    for (const [format, expected] of [
      ['M3U8', 'playlist.m3u8'],
      ['XSPF', 'playlist.xspf'],
      ['RSS_FEED', 'rss.xml'],
      ['OPML', 'subscriptions.opml'],
    ] as const) {
      const response = await ctx.app.inject({
        method: 'POST',
        url: `/api/v1/bots/${id}/subscriptions`,
        cookies: { bothub_session: ctx.cookie },
        payload: { format },
      });
      expect(response.statusCode).toBe(201);
      expect(response.json().url).toContain(`/${expected}`);
    }
  });
});
