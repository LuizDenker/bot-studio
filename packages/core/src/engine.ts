import type { CanonicalItem, RunStatus, TriggerType } from '@bothub/shared';
import type { TargetAdapter } from './adapters';
import { NotFoundError, ValidationError } from './errors';
import type { DiscoveryContext, Provider } from './providers';
import { parseRuleInput } from './rules';
import type {
  ItemRepository,
  OccurrenceRepository,
  RunRepository,
  RuleRepository,
  TargetRepository,
} from './repositories';
import { emptyStats } from './services';
import type { ItemRecord, NewItem, RunRecord } from './models';

/** Provider com parâmetros arbitrários, normalizado para o registro de providers. */
export type DiscoveryProvider = {
  readonly id: CanonicalItem['provider'];
  discover(params: Record<string, unknown>, context?: DiscoveryContext): Promise<CanonicalItem[]>;
};

/** Converte um Provider tipado para o formato usado pelo motor. */
export function asDiscoveryProvider<T>(provider: Provider<T>): DiscoveryProvider {
  return provider as unknown as DiscoveryProvider;
}

export interface LockHandle {
  key: string;
  token: string;
}

export interface LockStore {
  acquire(key: string, ttlMs: number): Promise<LockHandle | null>;
  release(handle: LockHandle): Promise<void>;
}

/** Lock em memória para desenvolvimento e testes (sem Redis). */
export class MemoryLockStore implements LockStore {
  private readonly entries = new Map<string, { token: string; expiresAt: number }>();

  async acquire(key: string, ttlMs: number): Promise<LockHandle | null> {
    const entry = this.entries.get(key);
    if (entry && entry.expiresAt > Date.now()) return null;
    const token = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    this.entries.set(key, { token, expiresAt: Date.now() + ttlMs });
    return { key, token };
  }

  async release(handle: LockHandle): Promise<void> {
    const entry = this.entries.get(handle.key);
    if (entry?.token === handle.token) this.entries.delete(handle.key);
  }
}

export interface QuotaDecision {
  allowed: boolean;
  used: number;
  limit: number;
  resetAt: Date;
}

export interface QuotaBudget {
  consume(units: number): Promise<QuotaDecision>;
  usage(): Promise<QuotaDecision>;
  pauseUntil?(at: Date): Promise<void>;
  isPaused?(): Promise<Date | null>;
}

export class QuotaExceededError extends Error {
  constructor(
    message: string,
    readonly resetAt: Date,
  ) {
    super(message);
    this.name = 'QuotaExceededError';
  }
}

/** Orçamento em memória para desenvolvimento e testes (sem Redis). */
export class MemoryQuotaBudget implements QuotaBudget {
  private used = 0;
  private pausedUntil: Date | null = null;

  constructor(
    private readonly limit = 10_000,
    private readonly resetAt: Date = new Date(Date.now() + 24 * 60 * 60 * 1000),
  ) {}

  async consume(units: number): Promise<QuotaDecision> {
    if (this.used + units > this.limit) {
      throw new QuotaExceededError('Orçamento diário excedido', this.resetAt);
    }
    this.used += units;
    return { allowed: true, used: this.used, limit: this.limit, resetAt: this.resetAt };
  }

  async usage(): Promise<QuotaDecision> {
    return { allowed: this.used < this.limit, used: this.used, limit: this.limit, resetAt: this.resetAt };
  }

  async pauseUntil(at: Date): Promise<void> {
    this.pausedUntil = at;
  }

  async isPaused(): Promise<Date | null> {
    return this.pausedUntil;
  }
}

export interface EngineRepositories {
  rules: RuleRepository;
  targets: TargetRepository;
  runs: RunRepository;
  items: ItemRepository;
  occurrences: OccurrenceRepository;
}

export const DEFAULT_LOCK_TTL_MS = 10 * 60 * 1000;

export interface EngineDeps {
  repositories: EngineRepositories;
  providers: Record<string, DiscoveryProvider>;
  adapters: Partial<Record<string, TargetAdapter>>;
  locks: LockStore;
  quota: QuotaBudget;
  lockTtlMs?: number;
  now?: () => Date;
  /** Pode ser assíncrono: o worker grava cada evento antes de concluir o job. */
  onEvent?: (event: string, detail: Record<string, unknown>) => void | Promise<void>;
}

export interface RunRuleInput {
  ruleId: string;
  trigger?: TriggerType;
  scheduledAt?: Date;
  /** Quando a API cria o Run antes de enfileirar, o worker reaproveita o mesmo id. */
  runId?: string;
}

export interface RunRuleResult {
  status?: RunStatus;
  runId?: string;
  stats?: ReturnType<typeof emptyStats>;
  skipped?: 'LOCKED' | 'DISABLED' | 'QUOTA_PAUSED' | 'NO_ADAPTER';
  pausedUntil?: Date;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isRetryable(error: unknown): boolean {
  return !(error instanceof ValidationError || error instanceof NotFoundError || error instanceof QuotaExceededError);
}

function toNewItem(item: CanonicalItem): NewItem {
  const publishedAt = item.publishedAt ? new Date(item.publishedAt) : null;
  return {
    fingerprint: item.fingerprint,
    provider: item.provider,
    externalId: item.externalId ?? null,
    type: item.type,
    title: item.title,
    url: item.url,
    durationSec: item.durationSec ?? null,
    publishedAt: publishedAt && !Number.isNaN(publishedAt.getTime()) ? publishedAt : null,
    payload: item.payload ?? {},
  };
}

/**
 * Executa uma regra: valida o JSON salvo, descobre itens, persiste `Item`,
 * aplica os adaptadores respeitando occurrences e finaliza o `Run`.
 *
 * Erros transitórios são relançados para o BullMQ aplicar backoff; erros de
 * validação/cota são registrados como FAILED sem retry.
 */
export async function runRule(input: RunRuleInput, deps: EngineDeps): Promise<RunRuleResult> {
  const now = deps.now ?? (() => new Date());
  const scheduledAt = input.scheduledAt ?? now();
  const lock = await deps.locks.acquire(`rule:${input.ruleId}`, deps.lockTtlMs ?? DEFAULT_LOCK_TTL_MS);
  if (!lock) {
    await deps.onEvent?.('rule.locked', {
      ruleId: input.ruleId,
      ...(input.runId ? { runId: input.runId } : {}),
      trigger: input.trigger ?? 'MANUAL',
    });
    return { skipped: 'LOCKED' };
  }

  const { rules, targets, runs, items, occurrences } = deps.repositories;
  let run: RunRecord | undefined;
  const stats = emptyStats();
  const errors: string[] = [];
  let finalized = false;
  let failureReported = false;

  try {
    const pausedUntil = await deps.quota.isPaused?.();
    if (pausedUntil && pausedUntil.getTime() > now().getTime()) {
      await deps.onEvent?.('rule.skipped', {
        ruleId: input.ruleId,
        ...(input.runId ? { runId: input.runId } : {}),
        reason: 'QUOTA_PAUSED',
        pausedUntil: pausedUntil.toISOString(),
      });
      return { skipped: 'QUOTA_PAUSED', pausedUntil };
    }

    const rule = await rules.findById(input.ruleId);
    if (!rule) throw new NotFoundError('Regra não encontrada');
    if (!rule.enabled) {
      await deps.onEvent?.('rule.skipped', {
        ruleId: rule.id,
        botId: rule.botId,
        ...(input.runId ? { runId: input.runId } : {}),
        reason: 'DISABLED',
      });
      return { skipped: 'DISABLED' };
    }

    run = input.runId
      ? await runs.start(input.runId)
      : await runs.start(
          (
            await runs.create({
              botId: rule.botId,
              ruleId: rule.id,
              trigger: input.trigger ?? 'MANUAL',
            })
          ).id,
        );

    await deps.onEvent?.('rule.started', {
      ruleId: rule.id,
      runId: run.id,
      botId: rule.botId,
      trigger: run.trigger,
      scheduledAt: scheduledAt.toISOString(),
    });

    const parsed = parseRuleInput({
      type: rule.type,
      trigger: rule.trigger,
      params: rule.config,
    });
    const provider = deps.providers[rule.type];
    if (!provider) throw new ValidationError(`Provider não registrado: ${rule.type}`);

    const consume = async (units: number): Promise<void> => {
      if (units <= 0) return;
      await deps.quota.consume(units);
      stats.quotaUsed += units;
    };

    let discovered: CanonicalItem[];
    try {
      discovered = await provider.discover(parsed.params as unknown as Record<string, unknown>, {
        since: rule.lastRunAt ?? undefined,
        onQuota: consume,
        onError: (error, source) => errors.push(`${source ?? rule.type}: ${errorMessage(error)}`),
      });
    } catch (error) {
      errors.push(`descoberta: ${errorMessage(error)}`);
      stats.failed += 1;
      finalized = true;
      failureReported = true;
      if (error instanceof QuotaExceededError) await deps.quota.pauseUntil?.(error.resetAt);
      await runs.finish(run.id, 'FAILED', stats, errors.join('; '));
      await deps.onEvent?.('rule.failed', {
        ruleId: rule.id,
        runId: run.id,
        botId: rule.botId,
        error: errorMessage(error),
        phase: 'discovery',
      });
      if (isRetryable(error)) throw error;
      return { status: 'FAILED', runId: run.id, stats };
    }

    await deps.onEvent?.('rule.discovered', {
      ruleId: rule.id,
      runId: run.id,
      botId: rule.botId,
      count: discovered.length,
      errors: errors.length,
    });

    const persisted: Array<{ item: CanonicalItem; record: ItemRecord }> = [];
    const seen = new Set<string>();
    for (const item of discovered) {
      if (seen.has(item.fingerprint)) continue;
      seen.add(item.fingerprint);
      persisted.push({ item, record: await items.upsert(toNewItem(item)) });
    }
    stats.found = persisted.length;
    await deps.onEvent?.('rule.persisted', {
      ruleId: rule.id,
      runId: run.id,
      botId: rule.botId,
      count: persisted.length,
    });

    const ruleTargets = await targets.listByBot(rule.botId);
    for (const target of ruleTargets) {
      const targetStats = { found: persisted.length, added: 0, skipped: 0, failed: 0 };
      const adapter = deps.adapters[target.kind];
      if (!adapter) {
        errors.push(`adapter ausente: ${target.kind}`);
        stats.failed += persisted.length;
        targetStats.failed += persisted.length;
        await deps.onEvent?.('rule.target', {
          ruleId: rule.id,
          runId: run.id,
          botId: rule.botId,
          target: target.kind,
          ...targetStats,
        });
        continue;
      }

      const adapterConfig = { ...target.config, accountId: target.accountId };
      for (const { item, record } of persisted) {
        if (await occurrences.exists(record.id, target.id)) {
          stats.skipped += 1;
          targetStats.skipped += 1;
          continue;
        }
        try {
          await consume(adapter.quotaCost ?? 0);
          const result = await adapter.add(item, adapterConfig);
          await occurrences.record({
            itemId: record.id,
            targetId: target.id,
            status: result.status,
            externalId: result.externalId ?? null,
            message: result.message ?? null,
          });
          if (result.status === 'ADDED') {
            stats.added += 1;
            targetStats.added += 1;
          } else if (result.status === 'SKIPPED') {
            stats.skipped += 1;
            targetStats.skipped += 1;
          } else {
            stats.failed += 1;
            targetStats.failed += 1;
          }
        } catch (error) {
          // Sem occurrence: uma nova tentativa pode adicionar o item depois.
          errors.push(`${target.kind}: ${errorMessage(error)}`);
          stats.failed += 1;
          targetStats.failed += 1;
        }
      }

      try {
        await adapter.commit?.(adapterConfig);
      } catch (error) {
        errors.push(`${target.kind}.commit: ${errorMessage(error)}`);
        stats.failed += 1;
        targetStats.failed += 1;
      }

      await deps.onEvent?.('rule.target', {
        ruleId: rule.id,
        runId: run.id,
        botId: rule.botId,
        target: target.kind,
        ...targetStats,
      });
    }

    const status: RunStatus = errors.length > 0 || stats.failed > 0 ? 'PARTIAL' : 'SUCCEEDED';
    finalized = true;
    await runs.finish(run.id, status, stats, errors.length > 0 ? errors.join('; ') : null);
    if (status === 'SUCCEEDED') await rules.updateLastRun(rule.id, scheduledAt);
    await deps.onEvent?.('rule.finished', {
      ruleId: rule.id,
      runId: run.id,
      botId: rule.botId,
      status,
      ...stats,
      errors: errors.length,
    });

    return { status, runId: run.id, stats };
  } catch (error) {
    if (run && !finalized) {
      await runs.finish(run.id, 'FAILED', stats, errorMessage(error));
    }
    if (!failureReported) {
      await deps.onEvent?.('rule.failed', {
        ruleId: input.ruleId,
        ...(run ? { runId: run.id, botId: run.botId } : {}),
        error: errorMessage(error),
        phase: 'engine',
      });
    }
    if (isRetryable(error)) throw error;
    return { status: 'FAILED', runId: run?.id, stats };
  } finally {
    await deps.locks.release(lock);
  }
}
