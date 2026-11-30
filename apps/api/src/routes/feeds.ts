import { createHash } from 'node:crypto';
import type {
  BotRepository,
  BotRecord,
  ItemRepository,
  SubscriptionRecord,
  SubscriptionRepository,
} from '@bothub/core';
import { feedPath, toM3U, toM3U8, toOPML, toRSS, toXSPF } from '@bothub/formats';
import type { CanonicalItem } from '@bothub/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { HttpError } from '../auth/errors';

export interface FeedsRoutesOptions {
  subscriptions: SubscriptionRepository;
  items: ItemRepository;
  bots: BotRepository;
  publicBaseUrl?: string;
  cacheMaxAge?: number;
  now?: () => Date;
}

interface TokenParams {
  token?: string;
}

const DEFAULT_CACHE_MAX_AGE = 300;
const FEED_ITEM_LIMIT = 100;
const OPML_SUBSCRIPTION_LIMIT = 100;

function sendCached(
  request: FastifyRequest,
  reply: FastifyReply,
  options: {
    body: string;
    contentType: string;
    filename: string;
    maxAge: number;
  },
): FastifyReply {
  const etag = `"${createHash('sha256').update(options.body).digest('hex').slice(0, 16)}"`;
  reply.header('ETag', etag);
  if (request.headers['if-none-match'] === etag) {
    return reply.code(304).send();
  }
  return reply
    .header('Content-Type', options.contentType)
    .header('Content-Disposition', `attachment; filename="${options.filename}"`)
    .header('Cache-Control', `private, max-age=${options.maxAge}`)
    .header('X-Content-Type-Options', 'nosniff')
    .send(options.body);
}

/** Rotas públicas: o token da Subscription é a única credencial. */
export async function feedsRoutes(app: FastifyInstance, options: FeedsRoutesOptions): Promise<void> {
  const baseUrl = (options.publicBaseUrl ?? 'http://localhost:3000').replace(/\/$/, '');
  const maxAge = options.cacheMaxAge ?? DEFAULT_CACHE_MAX_AGE;

  async function resolve(token: string): Promise<{
    subscription: SubscriptionRecord;
    bot: BotRecord;
    items: CanonicalItem[];
  }> {
    const subscription = await options.subscriptions.findByToken(token);
    if (!subscription || subscription.revoked) {
      throw new HttpError(404, 'Feed não encontrado ou revogado');
    }
    const bot = await options.bots.findById(subscription.botId);
    if (!bot || !bot.enabled) {
      throw new HttpError(404, 'Bot não encontrado ou desativado');
    }
    const records = await options.items.listByBot(bot.id, FEED_ITEM_LIMIT);
    return {
      subscription,
      bot,
      items: records.map((record) => ({
        fingerprint: record.fingerprint,
        provider: record.provider,
        ...(record.externalId ? { externalId: record.externalId } : {}),
        type: record.type as CanonicalItem['type'],
        title: record.title,
        url: record.url,
        ...(record.durationSec !== null ? { durationSec: record.durationSec } : {}),
        ...(record.publishedAt ? { publishedAt: record.publishedAt } : {}),
        payload: record.payload,
      })),
    };
  }

  function metaFor(bot: BotRecord, token: string) {
    return {
      title: bot.name,
      description: bot.description ?? `Novidades do ${bot.name}`,
      link: `${baseUrl}/bots/${bot.id}`,
      feedUrl: `${baseUrl}${feedPath('RSS_FEED', token)}`,
      language: 'pt-br',
      author: bot.name,
      generator: 'Bothub',
    };
  }

  app.get('/feeds/:token/rss.xml', async (request, reply) => {
    const { token } = request.params as TokenParams;
    const { bot, items } = await resolve(token!);
    return sendCached(request, reply, {
      body: toRSS(items, metaFor(bot, token!)),
      contentType: 'application/rss+xml; charset=utf-8',
      filename: `${bot.id}-feed.xml`,
      maxAge,
    });
  });

  app.get('/feeds/:token/playlist.m3u8', async (request, reply) => {
    const { token } = request.params as TokenParams;
    const { bot, items } = await resolve(token!);
    return sendCached(request, reply, {
      body: toM3U8(items, { title: bot.name }),
      contentType: 'application/vnd.apple.mpegurl; charset=utf-8',
      filename: `${bot.id}-playlist.m3u8`,
      maxAge,
    });
  });

  app.get('/feeds/:token/playlist.m3u', async (request, reply) => {
    const { token } = request.params as TokenParams;
    const { bot, items } = await resolve(token!);
    return sendCached(request, reply, {
      body: toM3U(items, { title: bot.name }),
      contentType: 'audio/mpegurl; charset=utf-8',
      filename: `${bot.id}-playlist.m3u`,
      maxAge,
    });
  });

  app.get('/feeds/:token/playlist.xspf', async (request, reply) => {
    const { token } = request.params as TokenParams;
    const { bot, items } = await resolve(token!);
    return sendCached(request, reply, {
      body: toXSPF(items, { title: bot.name, author: bot.name }),
      contentType: 'application/xspf+xml; charset=utf-8',
      filename: `${bot.id}-playlist.xspf`,
      maxAge,
    });
  });

  app.get('/feeds/:token/subscriptions.opml', async (request, reply) => {
    const { token } = request.params as TokenParams;
    const { bot } = await resolve(token!);
    // O token é credencial de um único bot: a exportação não pode revelar tokens de
    // assinaturas de outros bots do mesmo usuário (ou de outros usuários).
    const all = await options.subscriptions.listByBot(bot.id, OPML_SUBSCRIPTION_LIMIT);
    const outlines = all
      .filter((entry) => !entry.revoked)
      .map((entry) => ({
        title: bot.name,
        xmlUrl: `${baseUrl}${feedPath('RSS_FEED', entry.token)}`,
      }));

    return sendCached(request, reply, {
      body: toOPML(outlines, {
        title: `Assinaturas de ${bot.name}`,
        date: options.now?.() ?? new Date(),
      }),
      contentType: 'text/x-opml; charset=utf-8',
      filename: `${bot.id}-subscriptions.opml`,
      maxAge,
    });
  });
}
