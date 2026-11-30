import 'dotenv/config';
import { buildApp } from './app';
import { assertProductionEnv, env } from './env';
import { enqueueManualRun } from './queues/bot-queue';
import { createRuntime, startBackgroundJobs } from './runtime';
import { initTelemetry, shutdownTelemetry } from './telemetry';

assertProductionEnv();
initTelemetry();

const runtime = createRuntime();
const stopBackgroundJobs = startBackgroundJobs(runtime);
const app = await buildApp({
  bots: runtime.repositories.bots,
  rules: runtime.repositories.rules,
  runs: runtime.repositories.runs,
  events: runtime.repositories.events,
  items: runtime.repositories.items,
  users: runtime.repositories.users,
  subscriptions: runtime.repositories.subscriptions,
  targets: runtime.repositories.targets,
  transaction: runtime.repositories.transaction,
  outbox: runtime.repositories.outbox,
  redis: runtime.redis,
  cacheMaxAge: env.feedCacheMaxAge,
  allowDevSession: env.devSessionEnabled,
  enqueueManualRun: ({ runId, ruleId, trigger = 'MANUAL', outboxId }) =>
    enqueueManualRun(runtime.queue, { runId, ruleId, trigger, outboxId }),
});

try {
  await app.listen({ port: env.apiPort, host: '0.0.0.0' });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}

let shuttingDown = false;
async function shutdown(): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  stopBackgroundJobs();
  await app.close();
  await runtime.redis.quit();
  await shutdownTelemetry();
}

process.once('SIGTERM', () => void shutdown());
process.once('SIGINT', () => void shutdown());
