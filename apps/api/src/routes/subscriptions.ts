import { randomBytes } from 'node:crypto';
import type { BotRepository, SubscriptionRepository } from '@bothub/core';
import { feedPath, SUBSCRIPTION_FORMATS } from '@bothub/formats';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { HttpError } from '../auth/errors';
import type { SessionStore } from '../auth/stores';
import { requireSession } from './auth';

export interface SubscriptionRoutesOptions {
  sessionStore: SessionStore;
  subscriptions: SubscriptionRepository;
  bots: BotRepository;
}

const createSchema = z.object({
  format: z.enum(SUBSCRIPTION_FORMATS),
});

interface IdParams {
  botId?: string;
  id?: string;
}

function parseLimit(value: unknown): number {
  const parsed = typeof value === 'string' ? Number(value) : Number.NaN;
  return Number.isFinite(parsed) ? Math.max(1, Math.min(200, Math.floor(parsed))) : 50;
}

/** Gestão autenticada dos tokens públicos de cada bot. */
export async function subscriptionRoutes(
  app: FastifyInstance,
  options: SubscriptionRoutesOptions,
): Promise<void> {
  app.post('/bots/:botId/subscriptions', async (request, reply) => {
    const session = await requireSession(request, options.sessionStore);
    const { botId } = request.params as IdParams;
    if (!botId) throw new HttpError(400, 'botId obrigatório');
    const bot = await options.bots.findById(botId);
    if (!bot || bot.userId !== session.userId) {
      throw new HttpError(403, 'Bot não pertence ao usuário');
    }

    const input = createSchema.safeParse(request.body);
    if (!input.success) throw new HttpError(400, 'Formato inválido');

    const subscription = await options.subscriptions.create({
      botId: bot.id,
      token: randomBytes(24).toString('base64url'),
      format: input.data.format,
    });
    return reply.code(201).send({
      id: subscription.id,
      token: subscription.token,
      format: subscription.format,
      url: feedPath(input.data.format, subscription.token),
    });
  });

  app.get('/bots/:botId/subscriptions', async (request) => {
    const session = await requireSession(request, options.sessionStore);
    const { botId } = request.params as IdParams;
    if (!botId) throw new HttpError(400, 'botId obrigatório');
    const bot = await options.bots.findById(botId);
    if (!bot || bot.userId !== session.userId) {
      throw new HttpError(403, 'Bot não pertence ao usuário');
    }
    const { limit } = request.query as { limit?: string };
    return { subscriptions: await options.subscriptions.listByBot(bot.id, parseLimit(limit)) };
  });

  app.delete('/subscriptions/:id', async (request) => {
    const session = await requireSession(request, options.sessionStore);
    const { id } = request.params as IdParams;
    if (!id) throw new HttpError(400, 'id obrigatório');
    const subscription = await options.subscriptions.findById(id);
    if (!subscription) throw new HttpError(404, 'Assinatura não encontrada');
    const bot = await options.bots.findById(subscription.botId);
    if (!bot || bot.userId !== session.userId) {
      throw new HttpError(403, 'Bot não pertence ao usuário');
    }
    const revoked = await options.subscriptions.revoke(id);
    return { revoked: revoked.revoked };
  });
}
