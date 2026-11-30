import type { BotService } from '@bothub/core';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { HttpError } from '../auth/errors';
import type { OAuthAccountStore, SessionStore } from '../auth/stores';
import { requireSession } from './auth';

export interface BotsRoutesOptions {
  sessionStore: SessionStore;
  botService: BotService;
  oauthStore: OAuthAccountStore;
}

const createBotSchema = z.object({
  name: z.string().min(1),
  description: z.string().nullable().optional(),
  timezone: z.string().min(1).optional(),
  enabled: z.boolean().optional(),
});

const patchBotSchema = createBotSchema.partial();

const targetSchema = z.object({
  kind: z.enum([
    'YOUTUBE_PLAYLIST',
    'SPOTIFY_PLAYLIST',
    'M3U',
    'M3U8',
    'XSPF',
    'RSS_FEED',
    'OPML',
  ]),
  name: z.string().min(1),
  config: z.record(z.string(), z.unknown()).default({}),
  accountId: z.string().nullable().optional(),
});

const patchRuleSchema = z.union([
  z.object({ enabled: z.boolean() }),
  z.object({
    type: z.enum([
      'youtube.search',
      'podcast.watch',
      'podcast.discover',
      'rss.aggregate',
      'spotify.search',
    ]),
    trigger: z.object({ type: z.enum(['CRON', 'MANUAL', 'WEBHOOK']) }).passthrough(),
    params: z.record(z.string(), z.unknown()),
  }),
]);

interface IdParams {
  botId?: string;
  ruleId?: string;
  targetId?: string;
}

function invalidBody(): HttpError {
  return new HttpError(400, 'Corpo da requisição inválido');
}

/** Contas OAuth só podem ser referenciadas pelo próprio dono, mesmo em config aninhada. */
async function assertAccountOwnership(
  options: BotsRoutesOptions,
  userId: string,
  data: { accountId?: string | null; config: Record<string, unknown>; kind: string },
): Promise<void> {
  const candidates = [data.accountId, data.config.accountId];
  for (const candidate of candidates) {
    if (typeof candidate !== 'string' || !candidate) continue;
    const provider = data.kind === 'SPOTIFY_PLAYLIST' ? 'SPOTIFY' : 'YOUTUBE';
    const owned = await options.oauthStore.findOwnedById(userId, provider, candidate);
    if (!owned) throw new HttpError(403, 'Conta conectada não pertence a este usuário');
  }
}

/** CRUD de bots, regras e destinos usado pelo hub. */
export async function botsRoutes(app: FastifyInstance, options: BotsRoutesOptions) {
  app.get('/bots', async (request) => {
    const session = await requireSession(request, options.sessionStore);
    return { bots: await options.botService.listForUser(session.userId) };
  });

  app.post('/bots', async (request, reply) => {
    const session = await requireSession(request, options.sessionStore);
    const parsed = createBotSchema.safeParse(request.body);
    if (!parsed.success) throw invalidBody();
    const bot = await options.botService.createForUserId(session.userId, parsed.data);
    return reply.code(201).send({ bot });
  });

  app.get('/bots/:botId', async (request) => {
    const session = await requireSession(request, options.sessionStore);
    const { botId } = request.params as IdParams;
    return { bot: await options.botService.getOwned(session.userId, botId!) };
  });

  app.patch('/bots/:botId', async (request) => {
    const session = await requireSession(request, options.sessionStore);
    const { botId } = request.params as IdParams;
    const parsed = patchBotSchema.safeParse(request.body);
    if (!parsed.success) throw invalidBody();
    return { bot: await options.botService.updateBot(session.userId, botId!, parsed.data) };
  });

  app.delete('/bots/:botId', async (request) => {
    const session = await requireSession(request, options.sessionStore);
    const { botId } = request.params as IdParams;
    await options.botService.deleteBot(session.userId, botId!);
    return { ok: true };
  });

  app.get('/bots/:botId/rules', async (request) => {
    const session = await requireSession(request, options.sessionStore);
    const { botId } = request.params as IdParams;
    return { rules: await options.botService.listRules(session.userId, botId!) };
  });

  app.post('/bots/:botId/rules', async (request, reply) => {
    const session = await requireSession(request, options.sessionStore);
    const { botId } = request.params as IdParams;
    const rule = await options.botService.addRule(session.userId, botId!, request.body);
    return reply.code(201).send({ rule });
  });

  app.patch('/rules/:ruleId', async (request) => {
    const session = await requireSession(request, options.sessionStore);
    const { ruleId } = request.params as IdParams;
    const parsed = patchRuleSchema.safeParse(request.body);
    if (!parsed.success) throw invalidBody();
    const rule =
      'enabled' in parsed.data
        ? await options.botService.setRuleEnabled(session.userId, ruleId!, parsed.data.enabled)
        : await options.botService.updateRule(session.userId, ruleId!, parsed.data);
    return { rule };
  });

  app.delete('/rules/:ruleId', async (request) => {
    const session = await requireSession(request, options.sessionStore);
    const { ruleId } = request.params as IdParams;
    await options.botService.removeRule(session.userId, ruleId!);
    return { ok: true };
  });

  app.get('/bots/:botId/targets', async (request) => {
    const session = await requireSession(request, options.sessionStore);
    const { botId } = request.params as IdParams;
    return { targets: await options.botService.listTargets(session.userId, botId!) };
  });

  app.post('/bots/:botId/targets', async (request, reply) => {
    const session = await requireSession(request, options.sessionStore);
    const { botId } = request.params as IdParams;
    const parsed = targetSchema.safeParse(request.body);
    if (!parsed.success) throw invalidBody();
    await assertAccountOwnership(options, session.userId, parsed.data);
    const target = await options.botService.addTarget(session.userId, botId!, parsed.data);
    return reply.code(201).send({ target });
  });

  app.delete('/targets/:targetId', async (request) => {
    const session = await requireSession(request, options.sessionStore);
    const { targetId } = request.params as IdParams;
    await options.botService.removeTarget(session.userId, targetId!);
    return { ok: true };
  });
}
