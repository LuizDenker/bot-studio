import type {
  RunEventRepository,
  RunOutboxRepository,
  RunRecord,
  RepositoryBundle,
} from '@bothub/core';
import type { TriggerType } from '@bothub/shared';

export interface RunIntentOptions {
  runs: RepositoryBundle['runs'];
  events?: RunEventRepository;
  transaction?: RepositoryBundle['transaction'];
  outbox?: RunOutboxRepository;
  enqueue: (input: {
    runId: string;
    ruleId: string;
    trigger: TriggerType;
    outboxId?: string;
  }) => Promise<void>;
}

export interface RunIntentInput {
  botId: string;
  ruleId: string;
  trigger: TriggerType;
  event: {
    kind: string;
    tone?: 'info' | 'success' | 'warning' | 'error';
    message: string;
    details?: Record<string, unknown>;
  };
}

/**
 * Grava Run + evento + outbox em uma transação e só então publica na fila.
 * Sem transação/outbox (testes e embeds), mantém o fluxo sequencial antigo.
 */
export async function createRunIntent(
  input: RunIntentInput,
  options: RunIntentOptions,
): Promise<RunRecord> {
  const trigger = input.trigger;

  if (options.transaction && options.outbox) {
    const { run, outbox } = await options.transaction(async (tx) => {
      const created = await tx.runs.create({
        botId: input.botId,
        ruleId: input.ruleId,
        trigger,
      });
      if (tx.events) {
        await tx.events.create({
          botId: input.botId,
          runId: created.id,
          ruleId: input.ruleId,
          tone: 'info',
          ...input.event,
        });
      }
      const intent = await tx.outbox!.createPending({
        runId: created.id,
        ruleId: input.ruleId,
        trigger,
      });
      return { run: created, outbox: intent };
    });

    try {
      await options.enqueue({ runId: run.id, ruleId: input.ruleId, trigger, outboxId: outbox.id });
      await options.outbox.markPublished(outbox.id);
    } catch (error) {
      await options.outbox.markFailed(outbox.id, error instanceof Error ? error.message : String(error));
      throw error;
    }
    return run;
  }

  const run = await options.runs.create({ botId: input.botId, ruleId: input.ruleId, trigger });
  if (options.events) {
    await options.events.create({
      botId: input.botId,
      runId: run.id,
      ruleId: input.ruleId,
      tone: 'info',
      ...input.event,
    });
  }
  await options.enqueue({ runId: run.id, ruleId: input.ruleId, trigger });
  return run;
}
