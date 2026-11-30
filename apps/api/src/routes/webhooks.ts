import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type {
  BotRepository,
  RepositoryBundle,
  RuleRepository,
  RunEventRepository,
  RunOutboxRepository,
  RunRepository,
} from '@bothub/core';
import { RULE_TYPES, type TriggerType } from '@bothub/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { HttpError } from '../auth/errors';
import { createRunIntent } from '../run-intent';
import { createInMemoryWebhookReplayGuard, type WebhookReplayGuard } from './webhook-replay';

const TIMESTAMP_TOLERANCE_MS = 5 * 60 * 1000;
const RULE_PROVIDERS = new Set(RULE_TYPES.map((type) => type.split('.')[0]));
const WEBHOOK_PROVIDERS = new Set([...RULE_PROVIDERS, 'generic']);

const webhookPayloadSchema = z.object({
  ruleId: z.string().min(1),
  event: z.string().min(1).max(120).optional(),
  data: z.record(z.string(), z.unknown()).default({}),
  /** Identificador único da entrega; obrigatório em produção. */
  jti: z.string().min(8).max(200).optional(),
});

export interface WebhookRoutesOptions {
  bots: BotRepository;
  rules: RuleRepository;
  runs: RunRepository;
  events?: RunEventRepository;
  /** Segredo exclusivo dos webhooks, distinto de `SESSION_SECRET`. */
  secret: string;
  /** Em produção, exige `jti` explícito no payload assinado. */
  requireJti?: boolean;
  replayGuard?: WebhookReplayGuard;
  /** Presente no bundle Prisma: grava Run + evento + outbox atomicamente. */
  transaction?: RepositoryBundle['transaction'];
  outbox?: RunOutboxRepository;
  enqueueWebhookRun: (input: {
    runId: string;
    ruleId: string;
    trigger?: TriggerType;
    outboxId?: string;
  }) => Promise<void>;
}

function verifySignature(
  rawBody: Buffer,
  timestamp: string,
  signature: string,
  secret: string,
): boolean {
  const sentAt = Number(timestamp);
  if (!Number.isInteger(sentAt) || Math.abs(Date.now() - sentAt) > TIMESTAMP_TOLERANCE_MS) {
    return false;
  }

  const signatureHex = /^sha256=([a-f0-9]{64})$/i.exec(signature)?.[1];
  if (!signatureHex) return false;

  const expected = createHmac('sha256', `webhook:${secret}`)
    .update(`${timestamp}.`)
    .update(rawBody)
    .digest();
  return timingSafeEqual(expected, Buffer.from(signatureHex, 'hex'));
}

export async function webhookRoutes(app: FastifyInstance, options: WebhookRoutesOptions) {
  const replayGuard = options.replayGuard ?? createInMemoryWebhookReplayGuard();

  // Parser escopado a este plugin: as demais rotas continuam recebendo JSON parseado.
  app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (_request, body, done) => {
    done(null, body);
  });

  app.post('/webhooks/:provider', async (request, reply) => {
    const { provider } = request.params as { provider: string };
    if (!WEBHOOK_PROVIDERS.has(provider)) throw new HttpError(404, 'Provider não suportado');

    const timestamp = request.headers['x-bothub-timestamp'];
    const signature = request.headers['x-bothub-signature'];
    if (typeof timestamp !== 'string' || typeof signature !== 'string') {
      throw new HttpError(401, 'Assinatura ausente');
    }

    const rawBody = Buffer.isBuffer(request.body)
      ? request.body
      : Buffer.from(JSON.stringify(request.body ?? {}));
    if (!verifySignature(rawBody, timestamp, signature, options.secret)) {
      throw new HttpError(401, 'Assinatura inválida');
    }

    let payload: unknown;
    try {
      payload = JSON.parse(rawBody.toString('utf8'));
    } catch {
      throw new HttpError(400, 'Payload inválido');
    }

    const parsed = webhookPayloadSchema.safeParse(payload);
    if (!parsed.success) throw new HttpError(400, 'Payload inválido');

    if (options.requireJti && !parsed.data.jti) {
      throw new HttpError(401, 'Identificador da entrega ausente');
    }
    // Senders antigos não enviam jti: derivamos um da própria assinatura para
    // continuar bloqueando a repetição da mesma entrega assinada.
    const jti =
      parsed.data.jti ?? createHash('sha256').update(signature).update(rawBody).digest('hex');
    if (!(await replayGuard.consume(jti))) {
      throw new HttpError(401, 'Entrega já processada');
    }

    const rule = await options.rules.findById(parsed.data.ruleId);
    if (!rule) throw new HttpError(404, 'Regra não encontrada');
    if (!rule.enabled || rule.trigger.type !== 'WEBHOOK') {
      throw new HttpError(409, 'Regra não aceita webhooks');
    }
    if (provider !== 'generic' && !rule.type.startsWith(`${provider}.`)) {
      throw new HttpError(400, `Regra não pertence ao provider ${provider}`);
    }

    const bot = await options.bots.findById(rule.botId);
    if (!bot || !bot.enabled) throw new HttpError(409, 'Bot indisponível');

    const run = await createRunIntent(
      {
        botId: bot.id,
        ruleId: rule.id,
        trigger: 'WEBHOOK',
        event: {
          kind: 'rule.queued',
          tone: 'info',
          message: 'Execução disparada por webhook',
          details: { trigger: 'WEBHOOK', provider, event: parsed.data.event ?? null },
        },
      },
      {
        runs: options.runs,
        events: options.events,
        transaction: options.transaction,
        outbox: options.outbox,
        enqueue: ({ runId, ruleId, trigger, outboxId }) =>
          options.enqueueWebhookRun({ runId, ruleId, trigger, outboxId }),
      },
    );

    return reply.code(202).send({ runId: run.id, status: 'QUEUED' });
  });
}
