import type { RuleRecord } from '@bothub/core';
import type { JobsOptions } from 'bullmq';
import { describe, expect, it } from 'vitest';
import {
  enqueueManualRun,
  scheduleRule,
  syncRuleSchedules,
  unscheduleRule,
  type RuleQueue,
  type RunRuleJob,
} from '../src/queues/bot-queue';
import { nextQuotaReset } from '../src/queues/quota';

class FakeQueue implements RuleQueue {
  readonly jobs: Array<{ name: string; data: RunRuleJob; options?: JobsOptions }> = [];
  repeatables: Array<{ id?: string | null; key: string }> = [];

  async add(name: string, data: RunRuleJob, options?: JobsOptions): Promise<unknown> {
    this.jobs.push({ name, data, options });
    if (options?.repeat) {
      this.repeatables.push({ id: options.jobId ?? null, key: `repeat:${options.jobId ?? this.jobs.length}` });
    }
    return {};
  }

  async getRepeatableJobs(): Promise<Array<{ id?: string | null; key: string }>> {
    return this.repeatables;
  }

  async removeRepeatableByKey(key: string): Promise<boolean> {
    const before = this.repeatables.length;
    this.repeatables = this.repeatables.filter((job) => job.key !== key);
    return this.repeatables.length < before;
  }
}

function rule(id: string, overrides: Partial<RuleRecord> = {}): RuleRecord {
  return {
    id,
    botId: 'bot-1',
    type: 'youtube.search',
    config: { query: 'synthwave' },
    trigger: { type: 'CRON', cron: '0 9 * * 5', tz: 'America/Sao_Paulo' },
    enabled: true,
    lastRunAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

describe('fila de bots', () => {
  it('cria jobs repetíveis com cron, tz, retry e backoff', async () => {
    const queue = new FakeQueue();
    await scheduleRule(queue, rule('rule-1'));

    const job = queue.jobs[0];
    expect(job?.name).toBe('runRule');
    expect(job?.data).toMatchObject({ ruleId: 'rule-1', trigger: 'CRON' });
    expect(job?.options).toMatchObject({
      jobId: 'schedule-rule-1',
      attempts: 3,
      backoff: { type: 'exponential', delay: 5_000 },
      repeat: { pattern: '0 9 * * 5', tz: 'America/Sao_Paulo' },
    });
  });

  it('não agenda regras desabilitadas ou manuais', async () => {
    const queue = new FakeQueue();
    await scheduleRule(queue, rule('rule-off', { enabled: false }));
    await scheduleRule(queue, rule('rule-manual', { trigger: { type: 'MANUAL' } }));

    expect(queue.jobs).toEqual([]);
  });

  it('usa jobId determinístico para execução manual', async () => {
    const queue = new FakeQueue();
    const at = new Date('2026-11-27T12:00:00.000Z');
    await enqueueManualRun(queue, { ruleId: 'rule-1', runId: 'run-1', at });

    expect(queue.jobs[0]?.options?.jobId).toBe('manual-rule-1-1795780800000-run-1');
    expect(queue.jobs[0]?.data).toMatchObject({
      ruleId: 'rule-1',
      runId: 'run-1',
      trigger: 'MANUAL',
      scheduledAt: at.toISOString(),
    });
  });

  it('reconcilia agendamentos e remove jobs obsoletos', async () => {
    const queue = new FakeQueue();
    await scheduleRule(queue, rule('rule-old'));
    await syncRuleSchedules(queue, [
      rule('rule-new'),
      rule('rule-off', { enabled: false }),
    ]);

    expect(queue.repeatables.map((job) => job.id)).toEqual(['schedule-rule-new']);

    await unscheduleRule(queue, 'rule-new');
    expect(queue.repeatables).toEqual([]);
  });
});

describe('orçamento diário', () => {
  it('calcula o reset à meia-noite do Pacífico (PST e PDT)', () => {
    expect(nextQuotaReset(new Date('2026-11-27T17:00:00Z')).toISOString()).toBe(
      '2026-11-28T08:00:00.000Z',
    );
    expect(nextQuotaReset(new Date('2026-07-15T17:00:00Z')).toISOString()).toBe(
      '2026-07-16T07:00:00.000Z',
    );
  });
});
