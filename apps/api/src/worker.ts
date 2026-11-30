import 'dotenv/config';
import { assertProductionEnv } from './env';
import { createBotWorker, createRuntime, syncSchedules } from './runtime';
import { initTelemetry, shutdownTelemetry } from './telemetry';

assertProductionEnv();
initTelemetry();

const runtime = createRuntime();
const worker = createBotWorker(runtime);

worker.on('completed', (job) => {
  console.log(JSON.stringify({ event: 'job.completed', jobId: job.id, name: job.name }));
});
worker.on('failed', (job, error) => {
  console.error(JSON.stringify({ event: 'job.failed', jobId: job?.id, error: error.message }));
});

try {
  await syncSchedules(runtime);
  console.log(JSON.stringify({ event: 'worker.ready' }));
} catch (error) {
  console.error(JSON.stringify({ event: 'worker.schedule_error', error: String(error) }));
  process.exitCode = 1;
}

async function shutdown(): Promise<void> {
  await worker.close();
  await runtime.redis.quit();
  await shutdownTelemetry();
}

process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());
