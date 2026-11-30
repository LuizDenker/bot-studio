import type {
  RepositoryBundle,
  RunEventRecord,
  RunOutboxRecord,
  RunRecord,
} from '@bothub/core';
import { describe, expect, it, vi } from 'vitest';
import { createRunIntent } from '../src/run-intent';

function setup() {
  const runs = new Map<string, RunRecord>();
  const events = new Map<string, RunEventRecord>();
  const outbox = new Map<string, RunOutboxRecord>();
  let sequence = 0;

  const bundle = {
    runs: {
      async create(input: Parameters<RepositoryBundle['runs']['create']>[0]) {
        const record: RunRecord = {
          id: `run_${++sequence}`,
          botId: input.botId,
          ruleId: input.ruleId ?? null,
          trigger: input.trigger ?? 'MANUAL',
          status: 'QUEUED',
          queuedAt: new Date(),
          startedAt: null,
          finishedAt: null,
          stats: { found: 0, added: 0, skipped: 0, failed: 0, quotaUsed: 0 },
          error: null,
        };
        runs.set(record.id, record);
        return record;
      },
    },
    events: {
      async create(input: Parameters<NonNullable<RepositoryBundle['events']>['create']>[0]) {
        const record: RunEventRecord = {
          id: `event_${events.size + 1}`,
          botId: input.botId,
          runId: input.runId ?? null,
          ruleId: input.ruleId ?? null,
          kind: input.kind,
          tone: input.tone ?? 'info',
          message: input.message,
          details: input.details ?? {},
          createdAt: new Date(),
        };
        events.set(record.id, record);
        return record;
      },
    },
    outbox: {
      async createPending(
        input: Parameters<NonNullable<RepositoryBundle['outbox']>['createPending']>[0],
      ) {
        const record: RunOutboxRecord = {
          id: `outbox_${outbox.size + 1}`,
          runId: input.runId,
          ruleId: input.ruleId,
          trigger: input.trigger,
          status: 'PENDING',
          attempts: 0,
          lastError: null,
          createdAt: new Date(),
          publishedAt: null,
        };
        outbox.set(record.id, record);
        return record;
      },
      async listPending() {
        return [...outbox.values()].filter((entry) => entry.status === 'PENDING');
      },
      async claim(id: string) {
        const record = outbox.get(id);
        if (!record || record.status !== 'PENDING') return false;
        record.status = 'PROCESSING';
        record.attempts += 1;
        return true;
      },
      async markPublished(id: string) {
        const record = outbox.get(id);
        if (record) {
          record.status = 'PUBLISHED';
          record.publishedAt = new Date();
        }
      },
      async markFailed(id: string, error: string) {
        const record = outbox.get(id);
        if (record) {
          record.lastError = error;
          record.status = 'PENDING';
        }
      },
    },
  } as unknown as RepositoryBundle;

  const transaction = async <T>(fn: (repositories: RepositoryBundle) => Promise<T>): Promise<T> => {
    const copyRuns = new Map(runs);
    const copyEvents = new Map(events);
    const copyOutbox = new Map(outbox);
    try {
      return await fn(bundle);
    } catch (error) {
      runs.clear();
      events.clear();
      outbox.clear();
      for (const [id, value] of copyRuns) runs.set(id, value);
      for (const [id, value] of copyEvents) events.set(id, value);
      for (const [id, value] of copyOutbox) outbox.set(id, value);
      throw error;
    }
  };

  const enqueue = vi.fn(async () => {});
  const input = {
    botId: 'bot-1',
    ruleId: 'rule-1',
    trigger: 'MANUAL' as const,
    event: { kind: 'rule.queued', message: 'Execução enfileirada' },
  };
  const options = {
    runs: bundle.runs,
    events: bundle.events,
    outbox: bundle.outbox!,
    transaction,
    enqueue,
  };
  return { options, input, enqueue, runs, events, outbox };
}

describe('intenção de execução com outbox', () => {
  it('grava Run, evento e outbox antes de publicar', async () => {
    const { options, input, enqueue, runs, events, outbox } = setup();
    const run = await createRunIntent(input, options);

    expect(runs.size).toBe(1);
    expect(events.size).toBe(1);
    expect(outbox.size).toBe(1);
    expect(enqueue).toHaveBeenCalledWith({
      runId: run.id,
      ruleId: 'rule-1',
      trigger: 'MANUAL',
      outboxId: 'outbox_1',
    });
    expect(outbox.get('outbox_1')).toMatchObject({ status: 'PUBLISHED' });
  });

  it('não grava nada se a transação falhar', async () => {
    const { options, input, enqueue, runs, events, outbox } = setup();
    await expect(
      createRunIntent(input, {
        ...options,
        transaction: async () => {
          throw new Error('falha na transação');
        },
      }),
    ).rejects.toThrow('falha na transação');

    expect(enqueue).not.toHaveBeenCalled();
    expect(runs.size).toBe(0);
    expect(events.size).toBe(0);
    expect(outbox.size).toBe(0);
  });

  it('mantém a intenção retentável quando o enqueue falha', async () => {
    const { options, input, enqueue, runs, events, outbox } = setup();
    enqueue.mockRejectedValueOnce(new Error('Redis fora'));

    await expect(createRunIntent(input, options)).rejects.toThrow('Redis fora');
    expect(runs.size).toBe(1);
    expect(events.size).toBe(1);
    expect(outbox.get('outbox_1')).toMatchObject({
      status: 'PENDING',
      lastError: 'Redis fora',
    });
  });
});
