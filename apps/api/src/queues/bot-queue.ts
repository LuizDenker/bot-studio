import { Queue, type ConnectionOptions, type JobsOptions } from 'bullmq';
import type { RuleRecord } from '@bothub/core';
import type { TriggerType } from '@bothub/shared';
import { env } from '../env';

export const RUN_RULE_JOB = 'runRule';

export interface RunRuleJob {
  ruleId: string;
  trigger: TriggerType;
  runId?: string;
  scheduledAt?: string;
}

export interface RuleQueue {
  add(name: string, data: RunRuleJob, options?: JobsOptions): Promise<unknown>;
  getRepeatableJobs(): Promise<Array<{ id?: string | null; key: string }>>;
  removeRepeatableByKey(key: string): Promise<boolean>;
}

export function createBotQueue(connection: ConnectionOptions = { url: env.redisUrl }): Queue<RunRuleJob> {
  return new Queue<RunRuleJob>('bots', { connection });
}

const jobOptions = (): JobsOptions => ({
  attempts: 3,
  backoff: { type: 'exponential', delay: 5_000 },
  removeOnComplete: 1_000,
  removeOnFail: 5_000,
});

/** Enfileira uma execução manual com id determinístico (evita duplo disparo). */
export async function enqueueManualRun(
  queue: RuleQueue,
  input: { ruleId: string; runId?: string; trigger?: TriggerType; at?: Date; outboxId?: string },
): Promise<void> {
  const at = input.at ?? new Date();
  const jobId = input.outboxId
    ? `outbox-${input.outboxId}`
    : `manual-${input.ruleId}-${at.getTime()}${input.runId ? `-${input.runId}` : ''}`;
  await queue.add(
    RUN_RULE_JOB,
    {
      ruleId: input.ruleId,
      runId: input.runId,
      trigger: input.trigger ?? 'MANUAL',
      scheduledAt: at.toISOString(),
    },
    {
      ...jobOptions(),
      // BullMQ não aceita ':' em jobId customizado.
      jobId,
    },
  );
}

/** Cria/atualiza o job repetível de uma regra CRON. */
export async function scheduleRule(queue: RuleQueue, rule: RuleRecord): Promise<void> {
  if (!rule.enabled || rule.trigger.type !== 'CRON' || !rule.trigger.cron) return;
  await queue.add(
    RUN_RULE_JOB,
    {
      ruleId: rule.id,
      trigger: 'CRON',
      scheduledAt: '',
    },
    {
      ...jobOptions(),
      jobId: `schedule-${rule.id}`,
      repeat: { pattern: rule.trigger.cron, tz: rule.trigger.tz ?? 'America/Sao_Paulo' },
    },
  );
}

export async function unscheduleRule(queue: RuleQueue, ruleId: string): Promise<void> {
  const jobs = await queue.getRepeatableJobs();
  for (const job of jobs) {
    if (job.id === `schedule-${ruleId}` || job.key.includes(`:${ruleId}:`)) {
      await queue.removeRepeatableByKey(job.key);
    }
  }
}

/** Reconcilia os jobs repetíveis com as regras atuais do banco. */
export async function syncRuleSchedules(queue: RuleQueue, rules: RuleRecord[]): Promise<void> {
  // Remove todos os agendamentos antes de recriá-los: se o cron/tz de uma regra
  // mudou, o BullMQ trataria o padrão antigo como um job repetível separado.
  for (const job of await queue.getRepeatableJobs()) {
    await queue.removeRepeatableByKey(job.key);
  }
  for (const rule of rules) await scheduleRule(queue, rule);
}
