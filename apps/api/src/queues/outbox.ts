import type { RunOutboxRepository } from '@bothub/core';
import type { TriggerType } from '@bothub/shared';

export interface OutboxPublisherOptions {
  outbox: RunOutboxRepository;
  enqueue: (input: {
    runId: string;
    ruleId: string;
    trigger: TriggerType;
    outboxId: string;
  }) => Promise<void>;
  onError?: (error: unknown, entryId: string) => void;
}

/** Publica um lote; chamadas concorrentes são serializadas por `claim`. */
export async function publishPendingOutbox(
  options: OutboxPublisherOptions,
  limit = 20,
): Promise<number> {
  const pending = await options.outbox.listPending(limit);
  let published = 0;

  for (const entry of pending) {
    if (!(await options.outbox.claim(entry.id))) continue;
    try {
      await options.enqueue({
        runId: entry.runId,
        ruleId: entry.ruleId,
        trigger: entry.trigger,
        outboxId: entry.id,
      });
      await options.outbox.markPublished(entry.id);
      published += 1;
    } catch (error) {
      options.onError?.(error, entry.id);
      await options.outbox.markFailed(
        entry.id,
        error instanceof Error ? error.message : String(error),
      );
    }
  }

  return published;
}

/** Heartbeat leve para instalações sem worker dedicado consumindo a outbox. */
export function startOutboxPublisher(
  options: OutboxPublisherOptions,
  intervalMs = 2_000,
): () => void {
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    void publishPendingOutbox(options)
      .catch((error) => options.onError?.(error, 'tick'))
      .finally(() => {
        running = false;
      });
  }, intervalMs);
  if (typeof timer !== 'number') timer.unref?.();
  return () => clearInterval(timer);
}
