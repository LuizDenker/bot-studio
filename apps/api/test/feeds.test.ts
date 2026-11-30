import { createInMemoryRepositories } from '../../../packages/core/test/in-memory';
import { XMLParser } from 'fast-xml-parser';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { createInMemorySessionStore, createSessionToken } from './support';

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_' });

async function setup() {
  const repos = createInMemoryRepositories();
  const sessionStore = createInMemorySessionStore();
  const app = await buildApp({
    logger: false,
    sessionStore,
    bots: repos.bots,
    rules: repos.rules,
    runs: repos.runs,
    items: repos.items,
    subscriptions: repos.subscriptions,
    publicBaseUrl: 'https://bothub.test',
  });

  const user = await repos.users.findOrCreate('ana@example.com', 'Ana');
  const bot = await repos.bots.create({
    userId: user.id,
    name: 'Synthwave Semanal',
    description: 'Novidades da semana',
  });
  const target = await repos.targets.create({
    botId: bot.id,
    kind: 'M3U8',
    name: 'M3U8',
    config: {},
  });
  const item = await repos.items.upsert({
    provider: 'YOUTUBE',
    type: 'VIDEO',
    title: 'Synthwave & Chill',
    url: 'https://www.youtube.com/watch?v=abc123',
    durationSec: 180,
    publishedAt: new Date('2026-11-25T10:00:00Z'),
    payload: { artist: 'Composer A' },
  });
  await repos.occurrences.record({ itemId: item.id, targetId: target.id, status: 'ADDED' });
  const subscription = await repos.subscriptions.create({
    botId: bot.id,
    token: 'token-publico-1',
    format: 'RSS_FEED',
  });

  return {
    app,
    repos,
    user,
    bot,
    subscription,
    cookie: await createSessionToken(sessionStore, user.id),
    sessionStore,
  };
}

type Context = Awaited<ReturnType<typeof setup>>;
let ctx: Context;

beforeEach(async () => {
  ctx = await setup();
});

afterEach(async () => {
  await ctx.app.close();
});

describe('feeds públicos', () => {
  it('gera RSS 2.0 com os itens do bot e headers corretos', async () => {
    const response = await ctx.app.inject({ method: 'GET', url: '/feeds/token-publico-1/rss.xml' });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('application/rss+xml');
    expect(response.headers['content-disposition']).toContain('attachment');
    expect(response.headers['cache-control']).toBe('private, max-age=300');
    expect(response.headers.etag).toBeTruthy();

    const channel = parser.parse(response.body).rss.channel;
    expect(channel.title).toBe('Synthwave Semanal');
    expect(channel.item.title).toBe('Synthwave & Chill');
    expect(channel.item.enclosure['@_url']).toBe('https://www.youtube.com/watch?v=abc123');
    expect(channel['atom:link']['@_href']).toBe(
      'https://bothub.test/feeds/token-publico-1/rss.xml',
    );
  });

  it('retorna 304 para ETag correspondente', async () => {
    const first = await ctx.app.inject({ method: 'GET', url: '/feeds/token-publico-1/rss.xml' });
    const second = await ctx.app.inject({
      method: 'GET',
      url: '/feeds/token-publico-1/rss.xml',
      headers: { 'if-none-match': first.headers.etag as string },
    });

    expect(second.statusCode).toBe(304);
    expect(second.body).toBe('');
  });

  it('gera M3U8 e XSPF com durações corretas', async () => {
    const m3u8 = await ctx.app.inject({
      method: 'GET',
      url: '/feeds/token-publico-1/playlist.m3u8',
    });
    expect(m3u8.statusCode).toBe(200);
    expect(m3u8.headers['content-type']).toContain('application/vnd.apple.mpegurl');
    expect(m3u8.body).toContain('#EXTINF:180,Composer A - Synthwave & Chill');

    const xspf = await ctx.app.inject({
      method: 'GET',
      url: '/feeds/token-publico-1/playlist.xspf',
    });
    expect(xspf.headers['content-type']).toContain('application/xspf+xml');
    const track = parser.parse(xspf.body).playlist.trackList.track;
    expect(track.duration).toBe(180_000);
  });

  it('gera OPML com todas as assinaturas ativas do bot do token', async () => {
    await ctx.repos.subscriptions.create({
      botId: ctx.bot.id,
      token: 'token-publico-2',
      format: 'M3U8',
    });
    await ctx.repos.subscriptions.create({
      botId: ctx.bot.id,
      token: 'token-revogado',
      format: 'OPML',
      revoked: true,
    });

    const response = await ctx.app.inject({
      method: 'GET',
      url: '/feeds/token-publico-1/subscriptions.opml',
    });
    expect(response.headers['content-type']).toContain('text/x-opml');
    const outlines = parser.parse(response.body).opml.body.outline;
    expect(outlines).toHaveLength(2);
    // Ordem é determinística por createdAt/id, mas irrelevante para o OPML.
    expect(outlines.map((outline: { '@_xmlUrl'?: string }) => outline['@_xmlUrl']).sort()).toEqual([
      'https://bothub.test/feeds/token-publico-1/rss.xml',
      'https://bothub.test/feeds/token-publico-2/rss.xml',
    ]);
    expect(JSON.stringify(response.body)).not.toContain('token-revogado');
  });

  it('não expõe tokens de assinaturas de outros bots nem de outros usuários', async () => {
    const outroBot = await ctx.repos.bots.create({
      userId: ctx.user.id,
      name: 'Outro Bot do Mesmo Usuário',
    });
    await ctx.repos.subscriptions.create({
      botId: outroBot.id,
      token: 'token-outro-bot-mesmo-usuario',
      format: 'RSS_FEED',
    });

    const outroUsuario = await ctx.repos.users.findOrCreate('bruno@example.com', 'Bruno');
    const botDeOutro = await ctx.repos.bots.create({
      userId: outroUsuario.id,
      name: 'Bot de Outro Usuário',
    });
    await ctx.repos.subscriptions.create({
      botId: botDeOutro.id,
      token: 'token-outro-usuario',
      format: 'RSS_FEED',
    });

    const response = await ctx.app.inject({
      method: 'GET',
      url: '/feeds/token-publico-1/subscriptions.opml',
    });

    expect(response.statusCode).toBe(200);
    expect(response.body).toContain('token-publico-1');
    expect(response.body).not.toContain('token-outro-bot-mesmo-usuario');
    expect(response.body).not.toContain('token-outro-usuario');
    const parsed = parser.parse(response.body).opml.body.outline;
    const outlines = Array.isArray(parsed) ? parsed : [parsed];
    expect(outlines).toHaveLength(1);
    expect(outlines[0]['@_xmlUrl']).toBe('https://bothub.test/feeds/token-publico-1/rss.xml');
  });

  it('nega token desconhecido e token revogado', async () => {
    const unknown = await ctx.app.inject({ method: 'GET', url: '/feeds/nao-existe/rss.xml' });
    expect(unknown.statusCode).toBe(404);

    await ctx.repos.subscriptions.revoke(ctx.subscription.id);
    const revoked = await ctx.app.inject({ method: 'GET', url: '/feeds/token-publico-1/rss.xml' });
    expect(revoked.statusCode).toBe(404);
  });
});

describe('gestão de assinaturas', () => {
  it('emite um token e o feed passa a funcionar', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/bots/${ctx.bot.id}/subscriptions`,
      cookies: { bothub_session: ctx.cookie },
      payload: { format: 'M3U8' },
    });

    expect(response.statusCode).toBe(201);
    const body = response.json();
    expect(body.format).toBe('M3U8');
    expect(body.token).toBeTruthy();
    expect(body.url).toBe(`/feeds/${body.token}/playlist.m3u8`);

    const feed = await ctx.app.inject({ method: 'GET', url: body.url });
    expect(feed.statusCode).toBe(200);
  });

  it('valida o formato e exige sessão', async () => {
    const invalid = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/bots/${ctx.bot.id}/subscriptions`,
      cookies: { bothub_session: ctx.cookie },
      payload: { format: 'YOUTUBE_PLAYLIST' },
    });
    expect(invalid.statusCode).toBe(400);

    const anonymous = await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/bots/${ctx.bot.id}/subscriptions`,
      payload: { format: 'RSS_FEED' },
    });
    expect(anonymous.statusCode).toBe(401);
  });

  it('revoga a assinatura e o feed deixa de funcionar', async () => {
    const response = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/v1/subscriptions/${ctx.subscription.id}`,
      cookies: { bothub_session: ctx.cookie },
    });
    expect(response.json()).toEqual({ revoked: true });

    const feed = await ctx.app.inject({ method: 'GET', url: '/feeds/token-publico-1/rss.xml' });
    expect(feed.statusCode).toBe(404);
  });
});
