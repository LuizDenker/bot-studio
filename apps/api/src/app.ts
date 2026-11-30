import { fileURLToPath } from 'node:url';
import { DomainError } from '@bothub/core';
import { BotService } from '@bothub/core';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import Fastify, { type FastifyRequest, type FastifyServerOptions } from 'fastify';
import { loadEncryptionKey } from './auth/crypto';
import { HttpError } from './auth/errors';
import type { AppOptions } from './auth/options';
import { createGoogleOAuthClient, createSpotifyOAuthClient } from './auth/oauth-client';
import { createInMemoryOAuthNonceStore } from './auth/oauth-nonce';
import { RedisOAuthNonceStore } from './auth/oauth-nonce-redis';
import { createPrismaOAuthAccountStore, createPrismaSessionStore } from './auth/stores';
import { env } from './env';
import { metrics } from './metrics';
import { recordHttpRequest } from './telemetry';
import { authRoutes } from './routes/auth';
import { botsRoutes } from './routes/bots';
import { catalogRoutes } from './routes/catalog';
import { openApiRoutes } from './routes/docs';
import { feedsRoutes } from './routes/feeds';
import { healthRoutes } from './routes/health';
import { metricsRoutes } from './routes/metrics';
import { runsRoutes } from './routes/runs';
import { subscriptionRoutes } from './routes/subscriptions';
import { webhookRoutes } from './routes/webhooks';
import { RedisWebhookReplayGuard } from './routes/webhook-replay-redis';

// Nunca registramos a query string: o callback OAuth contém `code` e `state`.
function redactRequest(request: FastifyRequest) {
  return {
    method: request.method,
    url: request.url.split('?')[0],
    host: request.hostname,
    remoteAddress: request.ip,
  };
}

const requestStarts = new WeakMap<FastifyRequest, [number, number]>();

export async function buildApp(options: AppOptions = {}) {
  const configured = options.logger;
  const logger: FastifyServerOptions['logger'] =
    configured === false
      ? false
      : {
          level: env.logLevel,
          ...(typeof configured === 'object' ? configured : {}),
          serializers: {
            ...(typeof configured === 'object' ? configured.serializers : {}),
            req: redactRequest,
          },
        };

  const app = Fastify({ logger });

  // Observabilidade por requisição: usa o template da rota e nunca a query string.
  app.addHook('onRequest', async (request) => {
    requestStarts.set(request, process.hrtime());
  });

  app.addHook('onResponse', async (request, reply) => {
    const startedAt = requestStarts.get(request) ?? process.hrtime();
    const elapsed = process.hrtime(startedAt);
    const durationMs = elapsed[0] * 1_000 + elapsed[1] / 1_000_000;
    const route = request.routeOptions?.url ?? request.url.split('?')[0] ?? 'unknown';
    const labels = { method: request.method, route, status: reply.statusCode };

    metrics.increment('bothub_http_requests_total', labels);
    metrics.observe('bothub_http_request_duration_ms', labels, durationMs);
    recordHttpRequest({
      ...labels,
      durationMs,
      startedAt,
      requestId: request.id,
    });
    requestStarts.delete(request);
  });

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof HttpError) {
      return reply.code(error.statusCode).send({ error: error.message });
    }
    if (error instanceof DomainError) {
      const status =
        error.code === 'VALIDATION_ERROR'
          ? 400
          : error.code === 'NOT_FOUND'
            ? 404
            : error.code === 'FORBIDDEN'
              ? 403
              : 400;
      return reply.code(status).send({ error: error.message });
    }
    const httpError = error as { statusCode?: number; message?: string };
    const status = httpError.statusCode;
    if (status && status >= 400 && status < 500) {
      return reply.code(status).send({ error: httpError.message ?? 'Erro na requisição' });
    }
    app.log.error(error);
    return reply.code(500).send({ error: 'Erro interno' });
  });

  await app.register(cors, {
    origin: env.corsOrigin,
    credentials: true,
  });
  await app.register(cookie, { secret: env.sessionSecret });
  await app.register(rateLimit, {
    max: 100,
    timeWindow: '1 minute',
    ...(options.redis
      ? { redis: options.redis, keyGenerator: (request: FastifyRequest) => request.ip }
      : {}),
  });

  await app.register(swagger, {
    mode: 'static',
    specification: {
      path: fileURLToPath(new URL('./docs/openapi.json', import.meta.url)),
      baseDir: fileURLToPath(new URL('./docs', import.meta.url)),
    },
  });
  await app.register(swaggerUi, {
    routePrefix: '/docs',
    theme: { title: 'Bothub API — Swagger UI' },
    uiConfig: { docExpansion: 'list', deepLinking: true, persistAuthorization: true },
  });
  await app.register(openApiRoutes);

  await app.register(healthRoutes, { readinessProbes: options.readinessProbes });
  await app.register(metricsRoutes);
  const nodeEnv = (options.nodeEnv ?? env.nodeEnv).trim().toLowerCase();
  const oauthNonceStore =
    options.oauthNonceStore ??
    (options.redis ? new RedisOAuthNonceStore(options.redis) : createInMemoryOAuthNonceStore());
  const webhookReplayGuard =
    options.webhookReplayGuard ??
    (options.redis ? new RedisWebhookReplayGuard(options.redis) : undefined);

  await app.register(authRoutes, {
    prefix: '/api/v1',
    nodeEnv,
    sessionStore: options.sessionStore ?? createPrismaSessionStore(),
    oauthStore: options.oauthStore ?? createPrismaOAuthAccountStore(),
    oauthClientFactory:
      options.oauthClientFactory ??
      ((provider) =>
        provider === 'SPOTIFY' ? createSpotifyOAuthClient() : createGoogleOAuthClient()),
    spotifyOAuthClientFactory: options.spotifyOAuthClientFactory,
    getEncryptionKey: options.getEncryptionKey ?? (() => loadEncryptionKey(env.tokenEncryptionKey)),
    stateSecret: options.stateSecret ?? env.sessionSecret,
    publicBaseUrl: options.publicBaseUrl ?? env.publicBaseUrl,
    cookieSecure: options.cookieSecure ?? (nodeEnv === 'production' || env.publicBaseUrl.startsWith('https://')),
    allowDevSession:
      (options.allowDevSession ?? env.devSessionEnabled) && nodeEnv !== 'production',
    oauthNonceStore,
    users: options.users,
  });

  const botService =
    options.botService ??
    (options.users && options.bots && options.rules && options.targets && options.runs
      ? new BotService({
          users: options.users,
          bots: options.bots,
          rules: options.rules,
          targets: options.targets,
          runs: options.runs,
          ...(options.transaction ? { transaction: options.transaction } : {}),
        })
      : undefined);

  if (botService) {
    const sessionStore = options.sessionStore ?? createPrismaSessionStore();
    await app.register(catalogRoutes, { prefix: '/api/v1', sessionStore, botService });
    await app.register(botsRoutes, {
      prefix: '/api/v1',
      sessionStore,
      botService,
      oauthStore: options.oauthStore ?? createPrismaOAuthAccountStore(),
    });
  }

  if (options.bots && options.rules && options.runs && options.enqueueManualRun) {
    await app.register(runsRoutes, {
      prefix: '/api/v1',
      sessionStore: options.sessionStore ?? createPrismaSessionStore(),
      bots: options.bots,
      rules: options.rules,
      runs: options.runs,
      events: options.events,
      transaction: options.transaction,
      outbox: options.outbox,
      enqueueManualRun: options.enqueueManualRun,
    });
    await app.register(webhookRoutes, {
      bots: options.bots,
      rules: options.rules,
      runs: options.runs,
      events: options.events,
      transaction: options.transaction,
      outbox: options.outbox,
      secret: options.webhookSecret ?? env.webhookSecret,
      requireJti: options.webhookRequireJti ?? nodeEnv === 'production',
      replayGuard: webhookReplayGuard,
      enqueueWebhookRun: ({ runId, ruleId, trigger = 'WEBHOOK', outboxId }) =>
        options.enqueueManualRun!({ runId, ruleId, trigger, outboxId }),
    });
  }

  if (options.subscriptions && options.bots) {
    await app.register(subscriptionRoutes, {
      prefix: '/api/v1',
      sessionStore: options.sessionStore ?? createPrismaSessionStore(),
      subscriptions: options.subscriptions,
      bots: options.bots,
    });
  }

  if (options.subscriptions && options.items && options.bots) {
    await app.register(feedsRoutes, {
      subscriptions: options.subscriptions,
      items: options.items,
      bots: options.bots,
      publicBaseUrl: options.publicBaseUrl ?? env.publicBaseUrl,
      cacheMaxAge: options.cacheMaxAge ?? env.feedCacheMaxAge,
    });
  }

  return app;
}
