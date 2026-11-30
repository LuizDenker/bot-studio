import 'dotenv/config';
import { buildApp } from './app';
import { assertProductionEnv, env } from './env';
import { enqueueManualRun } from './queues/bot-queue';
import { createRuntime } from './runtime';
import { initTelemetry, shutdownTelemetry } from './telemetry';

assertProductionEnv();
initTelemetry();

const runtime = createRuntime();
const app = await buildApp({
  bots: runtime.repositories.bots,
  rules: runtime.repositories.rules,
  runs: runtime.repositories.runs,
  events: runtime.repositories.events,
  items: runtime.repositories.items,
  users: runtime.repositories.users,
  subscriptions: runtime.repositories.subscriptions,
  targets: runtime.repositories.targets,
  redis: runtime.redis,
  allowDevSession: env.devSessionEnabled,
  enqueueManualRun: ({ runId, ruleId, trigger = 'MANUAL' }) =>
    enqueueManualRun(runtime.queue, { runId, ruleId, trigger }),
});

try {
  await app.listen({ port: env.apiPort, host: '0.0.0.0' });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}

process.once('SIGTERM', () => void shutdownTelemetry());
process.once('SIGINT', () => void shutdownTelemetry());
