import type {
  NewRunEvent,
  RuleRecord,
  RuleRepository,
  RunEventRecord,
  RunEventRepository,
} from '@bothub/core';
import { describe, expect, it } from 'vitest';
import { createRunEventWriter } from '../src/run-events';

function fixture() {
  const created: NewRunEvent[] = [];
  const rule: RuleRecord = {
    id: 'rule-1',
    botId: 'bot-1',
    type: 'youtube.search',
    config: {},
    trigger: { type: 'CRON', cron: '0 9 * * 5', tz: 'UTC' },
    enabled: true,
    lastRunAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const events: RunEventRepository = {
    async create(input) {
      created.push(input);
      const record: RunEventRecord = {
        ...input,
        id: `event_${created.length}`,
        runId: input.runId ?? null,
        ruleId: input.ruleId ?? null,
        tone: input.tone ?? 'info',
        details: input.details ?? {},
        createdAt: new Date(),
      };
      return record;
    },
    async listByBot() {
      return [];
    },
    async listByRun(runId) {
      return created
        .filter((entry) => entry.runId === runId)
        .map((entry, index) => ({
          ...entry,
          id: `event_${index + 1}`,
          runId: entry.runId ?? null,
          ruleId: entry.ruleId ?? null,
          tone: entry.tone ?? 'info',
          details: entry.details ?? {},
          createdAt: new Date(),
        }));
    },
  };

  const rules: RuleRepository = {
    async create() {
      throw new Error('não usado');
    },
    async findById(id) {
      return id === rule.id ? rule : null;
    },
    async listByBot() {
      return [rule];
    },
    async listAll() {
      return [rule];
    },
    async update() {
      throw new Error('não usado');
    },
    async updateLastRun() {},
    async delete() {
      throw new Error('não usado');
    },
  };

  return { created, events, rules };
}

describe('ponte onEvent → timeline', () => {
  it('resolve o bot pelo ruleId e traduz falhas em evento de erro', async () => {
    const { created, events, rules } = fixture();
    const write = createRunEventWriter(events, rules);

    await write('rule.failed', { ruleId: 'rule-1', runId: 'run-1', error: 'cota excedida' });

    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      botId: 'bot-1',
      runId: 'run-1',
      ruleId: 'rule-1',
      kind: 'rule.failed',
      tone: 'error',
      message: 'Falha: cota excedida',
    });
  });

  it('respeita botId explícito, tons por status e serializa detalhes', async () => {
    const { created, events, rules } = fixture();
    const write = createRunEventWriter(events, rules);

    await write('rule.finished', {
      botId: 'bot-2',
      runId: 'run-2',
      status: 'PARTIAL',
      found: 3,
      scheduledAt: new Date('2026-11-28T12:00:00Z'),
    });

    expect(created[0]).toMatchObject({
      botId: 'bot-2',
      tone: 'warning',
      message: 'Execução concluída com avisos',
    });
    expect(created[0]?.details).toEqual({
      botId: 'bot-2',
      runId: 'run-2',
      status: 'PARTIAL',
      found: 3,
      scheduledAt: '2026-11-28T12:00:00.000Z',
    });
  });

  it('não duplica marcos quando o job é reprocessado com o mesmo runId', async () => {
    const { created, events, rules } = fixture();
    const write = createRunEventWriter(events, rules);

    await write('rule.started', { botId: 'bot-1', runId: 'run-1', trigger: 'MANUAL' });
    await write('rule.failed', { botId: 'bot-1', runId: 'run-1', error: 'cota', phase: 'discovery' });
    await write('rule.started', { botId: 'bot-1', runId: 'run-1', trigger: 'MANUAL' });
    await write('rule.failed', { botId: 'bot-1', runId: 'run-1', error: 'cota', phase: 'engine' });

    expect(created.map((entry) => entry.kind)).toEqual(['rule.started', 'rule.failed']);
  });

  it('não derruba o job quando a persistência falha', async () => {
    const { rules } = fixture();
    const events: RunEventRepository = {
      async create() {
        throw new Error('banco fora');
      },
      async listByBot() {
        return [];
      },
      async listByRun() {
        return [];
      },
    };
    const write = createRunEventWriter(events, rules);

    await expect(write('rule.started', { ruleId: 'rule-1' })).resolves.toBeUndefined();
  });
});
