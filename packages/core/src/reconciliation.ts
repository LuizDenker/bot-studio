import type { CanonicalItem } from '@bothub/shared';
import type { TargetAdapter } from './adapters';
import type { EngineRepositories } from './engine';
import type { ItemRecord } from './models';

export const DEFAULT_PENDING_STALE_MS = 60 * 1000;

export interface ReconciliationDeps {
  repositories: EngineRepositories;
  adapters: Partial<Record<string, TargetAdapter>>;
  now?: () => Date;
}

export interface ReconciliationResult {
  inspected: number;
  confirmed: number;
  failed: number;
  skipped: number;
}

function toCanonical(item: ItemRecord): CanonicalItem {
  return {
    fingerprint: item.fingerprint,
    provider: item.provider,
    ...(item.externalId ? { externalId: item.externalId } : {}),
    type: item.type as CanonicalItem['type'],
    title: item.title,
    url: item.url,
    ...(item.durationSec === null ? {} : { durationSec: item.durationSec }),
    ...(item.publishedAt ? { publishedAt: item.publishedAt } : {}),
    payload: item.payload,
  };
}

/**
 * Reconcilia reservas PENDING deixadas por execuções interrompidas.
 *
 * Nunca reenvia cegamente: se o adapter não consegue confirmar o efeito externo,
 * a occurrence é marcada como FAILED para evitar duplicação. Operadores podem
 * reaplicar manualmente depois de conferir o destino.
 */
export async function reconcilePendingOccurrences(
  deps: ReconciliationDeps,
  options: { staleAfterMs?: number; limit?: number } = {},
): Promise<ReconciliationResult> {
  const result: ReconciliationResult = { inspected: 0, confirmed: 0, failed: 0, skipped: 0 };
  const repositories = deps.repositories;
  if (!repositories.occurrences.listPending) return result;

  const now = (deps.now ?? (() => new Date()))().getTime();
  const staleAfterMs = options.staleAfterMs ?? DEFAULT_PENDING_STALE_MS;
  const pending = await repositories.occurrences.listPending(options.limit ?? 100);
  const confirm = repositories.occurrences.complete ?? repositories.occurrences.record;

  for (const occurrence of pending) {
    if (now - occurrence.createdAt.getTime() < staleAfterMs) {
      result.skipped += 1;
      continue;
    }
    result.inspected += 1;

    const target = await repositories.targets.findById(occurrence.targetId);
    const item = repositories.items.findById
      ? await repositories.items.findById(occurrence.itemId)
      : null;
    const adapter = target ? deps.adapters[target.kind] : undefined;

    if (!target || !item || !adapter?.check) {
      await confirm({
        itemId: occurrence.itemId,
        targetId: occurrence.targetId,
        status: 'FAILED',
        message: 'Resultado externo indeterminado; não reenviado automaticamente',
      });
      result.failed += 1;
      continue;
    }

    try {
      const present = await adapter.check(toCanonical(item), {
        ...target.config,
        accountId: target.accountId,
      });
      await confirm({
        itemId: occurrence.itemId,
        targetId: occurrence.targetId,
        status: present ? 'ADDED' : 'FAILED',
        message: present ? 'Confirmado na reconciliação' : 'Não encontrado no destino',
      });
      if (present) result.confirmed += 1;
      else result.failed += 1;
    } catch (error) {
      await confirm({
        itemId: occurrence.itemId,
        targetId: occurrence.targetId,
        status: 'FAILED',
        message: `Falha na reconciliação: ${error instanceof Error ? error.message : String(error)}`,
      });
      result.failed += 1;
    }
  }

  return result;
}
