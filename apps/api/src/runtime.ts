import { asDiscoveryProvider, runRule, type EngineDeps } from '@bothub/core';
import { Worker } from 'bullmq';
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
import { RUN_RULE_JOB, createBotQueue, syncRuleSchedules, type RunRuleJob } from './queues/bot-queue';
import { RedisLockStore } from './queues/locks';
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
    onEvent: recordRunEvent,
  };

  return { redis, repositories, providers, adapters, queue, engineDeps };
}

export type Runtime = ReturnType<typeof createRuntime>;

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
