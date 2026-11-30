import { asDiscoveryProvider, reconcilePendingOccurrences, runRule, type EngineDeps } from '@bothub/core';
import { Worker } from 'bullmq';
import type { TriggerType } from '@bothub/shared';
import Redis from 'ioredis';
import {
  createSpotifyAccessTokenProvider,
  createSpotifyPlaylistClient,
  createTargetAdapters,
  createYouTubeAccessTokenProvider,
  createYouTubePlaylistClient,
} from './adapters';
import { prisma } from './db';
import { env } from './env';
import {
  RUN_RULE_JOB,
  createBotQueue,
  enqueueManualRun,
  syncRuleSchedules,
  type RunRuleJob,
} from './queues/bot-queue';
import { RedisLockStore } from './queues/locks';
import { publishPendingOutbox, startOutboxPublisher } from './queues/outbox';
import { RedisQuotaBudget } from './queues/quota';
import { createCache } from './providers/cache';
import { createProviderRegistry } from './providers';
import { createRepositories } from './repositories';
import { createRunEventWriter } from './run-events';
import { recordRunEvent as recordTelemetryEvent } from './telemetry';

export function createRuntime() {
  const redis = new Redis(env.redisUrl, { maxRetriesPerRequest: null });
  const repositories = createRepositories();
  const providers = createProviderRegistry({ cache: createCache(env.redisUrl) });
  const youtubeClient = createYouTubePlaylistClient(createYouTubeAccessTokenProvider({ db: prisma }));
  const spotifyClient = createSpotifyPlaylistClient(createSpotifyAccessTokenProvider({ db: prisma }));
  const adapters = createTargetAdapters(youtubeClient, spotifyClient);
  const queue = createBotQueue(redis);
  const recordRunEvent = createRunEventWriter(repositories.events, repositories.rules, {
    observer: recordTelemetryEvent,
  });

  const engineDeps: EngineDeps = {
    repositories,
    providers: Object.fromEntries(
      Object.entries(providers).map(([key, provider]) => [key, asDiscoveryProvider(provider)]),
    ),
    adapters,
    locks: new RedisLockStore(redis),
    quota: new RedisQuotaBudget(redis, { limit: env.youtubeDailyQuota }),
    lockTtlMs: env.lockTtlMs,
    lockRenewIntervalMs: env.lockRenewIntervalMs,
    onEvent: recordRunEvent,
  };

  return { redis, repositories, providers, adapters, queue, engineDeps };
}

export type Runtime = ReturnType<typeof createRuntime>;

/**
 * Publica a outbox e reconcilia reservas órfãs. Pode rodar em API e worker ao mesmo tempo:
 * `claim` por CAS evita publicação duplicada e a reconciliação não reenvia efeitos externos.
 */
export function startBackgroundJobs(runtime: Runtime): () => void {
  const outbox = runtime.repositories.outbox;
  const publisherOptions = outbox
    ? {
        outbox,
        enqueue: (input: {
          runId: string;
          ruleId: string;
          trigger: TriggerType;
          outboxId: string;
        }) => enqueueManualRun(runtime.queue, input),
        onError: (error: unknown, entryId: string) =>
          console.error(
            JSON.stringify({
              event: 'outbox.publish_failed',
              entryId,
              error: error instanceof Error ? error.message : String(error),
            }),
          ),
      }
    : null;

  if (publisherOptions) {
    void publishPendingOutbox(publisherOptions).catch((error) =>
      publisherOptions.onError(error, 'startup'),
    );
  }
  const stopOutbox = publisherOptions
    ? startOutboxPublisher(publisherOptions, env.outboxPublisherIntervalMs)
    : () => {};

  const reconciliationTimer: ReturnType<typeof setInterval> = setInterval(() => {
    void reconcilePendingOccurrences({
      repositories: runtime.repositories,
      adapters: runtime.adapters,
    })
      .then((result) => {
        if (result.inspected > 0 || result.failed > 0) {
          console.log(JSON.stringify({ event: 'occurrence.reconciled', ...result }));
        }
      })
      .catch((error) =>
        console.error(
          JSON.stringify({
            event: 'occurrence.reconciliation_failed',
            error: error instanceof Error ? error.message : String(error),
          }),
        ),
      );
  }, env.pendingReconciliationIntervalMs);
  if (typeof reconciliationTimer !== 'number') reconciliationTimer.unref?.();

  return () => {
    stopOutbox();
    clearInterval(reconciliationTimer);
  };
}

export function createBotWorker(runtime: Runtime): Worker<RunRuleJob> {
  return new Worker<RunRuleJob>(
    'bots',
    async (job) => {
      if (job.name !== RUN_RULE_JOB) return;
      const { ruleId, trigger, runId, scheduledAt } = job.data;
      return runRule(
        {
          ruleId,
          trigger,
          ...(runId ? { runId } : {}),
          ...(scheduledAt ? { scheduledAt: new Date(scheduledAt) } : {}),
        },
        runtime.engineDeps,
      );
    },
    {
      connection: runtime.redis,
      concurrency: env.workerConcurrency,
      limiter: { max: 100, duration: 60_000 },
    },
  );
}

export async function syncSchedules(runtime: Runtime): Promise<void> {
  const rules = await runtime.repositories.rules.listAll();
  await syncRuleSchedules(runtime.queue, rules);
}
