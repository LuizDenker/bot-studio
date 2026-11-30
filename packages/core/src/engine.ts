import type { CanonicalItem, RunStatus, TriggerType } from '@bothub/shared';
import type { TargetAdapter } from './adapters';
import { NotFoundError, ValidationError } from './errors';
import type { DiscoveryContext, Provider } from './providers';
import { parseRuleInput } from './rules';
import type {
  BotRepository,
  ItemRepository,
  OccurrenceRepository,
  RunEventRepository,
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
  /** Renovação segura por token; opcional para compatibilidade com stores antigos. */
  extend?(handle: LockHandle, ttlMs: number): Promise<boolean>;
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

  async extend(handle: LockHandle, ttlMs: number): Promise<boolean> {
    const entry = this.entries.get(handle.key);
    if (!entry || entry.token !== handle.token) return false;
    entry.expiresAt = Date.now() + ttlMs;
    return true;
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
  /** Presentes quando o bundle completo é injetado (Prisma/API). */
  bots?: BotRepository;
  events?: RunEventRepository;
}

export const DEFAULT_LOCK_TTL_MS = 10 * 60 * 1000;

export interface EngineDeps {
  repositories: EngineRepositories;
  providers: Record<string, DiscoveryProvider>;
  adapters: Partial<Record<string, TargetAdapter>>;
  locks: LockStore;
  quota: QuotaBudget;
  lockTtlMs?: number;
  /** Heartbeat da trava; habilitado pelo worker em produção. */
  lockRenewIntervalMs?: number;
  now?: () => Date;
  /**
   * Pode ser assíncrono: o worker grava cada evento antes de concluir o job.
   * `persist: false` indica que o evento já será gravado na transação final.
   */
  onEvent?: (
    event: string,
    detail: Record<string, unknown>,
    options?: { persist?: boolean },
  ) => void | Promise<void>;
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

function startLockRenewal(
  deps: EngineDeps,
  handle: LockHandle,
  ttlMs: number,
): NodeJS.Timeout | number | null {
  const intervalMs = deps.lockRenewIntervalMs;
  if (!intervalMs || !deps.locks.extend) return null;
  const timer = setInterval(() => {
    void deps.locks.extend!(handle, ttlMs).catch(() => {
      // Se a renovação falhar, a próxima execução respeita o TTL original.
    });
  }, intervalMs);
  if (typeof timer !== 'number') timer.unref?.();
  return timer;
}

async function emit(
  deps: EngineDeps,
  event: string,
  detail: Record<string, unknown>,
  persist = true,
): Promise<void> {
  await deps.onEvent?.(event, detail, { persist });
}

async function finishSkippedRun(
  deps: EngineDeps,
  input: RunRuleInput,
  status: 'LOCKED' | 'DISABLED' | 'QUOTA_PAUSED',
  reason: string,
): Promise<string | undefined> {
  const { runs, rules } = deps.repositories;
  let runId = input.runId;
  if (!runId) {
    const rule = await rules.findById(input.ruleId);
    if (!rule) return undefined;
    const created = await runs.create({
      botId: rule.botId,
      ruleId: rule.id,
      trigger: input.trigger ?? 'MANUAL',
    });
    runId = created.id;
  }
  if (runs.skip) await runs.skip(runId, status, reason);
  else await runs.finish(runId, 'FAILED', emptyStats(), reason);
  return runId;
}

async function finalizeRun(
  deps: EngineDeps,
  options: {
    run: RunRecord;
    ruleId: string;
    status: RunStatus;
    stats: ReturnType<typeof emptyStats>;
    error?: string | null;
    scheduledAt: Date;
    details: Record<string, unknown>;
    eventKind?: string;
    eventMessage: string;
  },
): Promise<void> {
  const {
    run,
    ruleId,
    status,
    stats,
    error = null,
    scheduledAt,
    details,
    eventKind = 'rule.finished',
    eventMessage,
  } = options;
  const repos = deps.repositories;
  const commit = async (target: EngineRepositories): Promise<void> => {
    await target.runs.finish(run.id, status, stats, error);
    if (target.events) {
      const existing = await target.events.listByRun(run.id, 200);
      if (!existing.some((entry) => entry.kind === eventKind)) {
        const tone = status === 'SUCCEEDED' ? 'success' : status === 'FAILED' ? 'error' : 'warning';
        await target.events.create({
          botId: run.botId,
          runId: run.id,
          ruleId,
          kind: eventKind,
          tone,
          message: eventMessage,
          details,
        });
      }
    }
    if (status === 'SUCCEEDED') await target.rules.updateLastRun(ruleId, scheduledAt);
  };

  const transaction = (
    repos as EngineRepositories & {
      transaction?: <T>(fn: (repositories: EngineRepositories) => Promise<T>) => Promise<T>;
    }
  ).transaction;
  if (transaction) await transaction(commit);
  else await commit(repos);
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
  const lockTtlMs = deps.lockTtlMs ?? DEFAULT_LOCK_TTL_MS;
  const lock = await deps.locks.acquire(`rule:${input.ruleId}`, lockTtlMs);
  if (!lock) {
    const runId = await finishSkippedRun(deps, input, 'LOCKED', 'Regra já em execução');
    await emit(deps, 'rule.locked', {
      ruleId: input.ruleId,
      ...(runId ? { runId } : {}),
      trigger: input.trigger ?? 'MANUAL',
    });
    return { skipped: 'LOCKED', runId };
  }

  const { rules, targets, runs, items, occurrences } = deps.repositories;
  let run: RunRecord | undefined;
  let renewalTimer: NodeJS.Timeout | number | null = null;
  const stats = emptyStats();
  const errors: string[] = [];
  let finalized = false;
  let failureReported = false;

  try {
    renewalTimer = startLockRenewal(deps, lock, lockTtlMs);
    const pausedUntil = await deps.quota.isPaused?.();
    if (pausedUntil && pausedUntil.getTime() > now().getTime()) {
      const runId = await finishSkippedRun(
        deps,
        input,
        'QUOTA_PAUSED',
        `Cota pausada até ${pausedUntil.toISOString()}`,
      );
      await emit(deps, 'rule.skipped', {
        ruleId: input.ruleId,
        ...(runId ? { runId } : {}),
        reason: 'QUOTA_PAUSED',
        pausedUntil: pausedUntil.toISOString(),
      });
      return { skipped: 'QUOTA_PAUSED', pausedUntil, runId };
    }

    const rule = await rules.findById(input.ruleId);
    if (!rule) throw new NotFoundError('Regra não encontrada');
    if (!rule.enabled) {
      const runId = await finishSkippedRun(deps, input, 'DISABLED', 'Regra desativada');
      await emit(deps, 'rule.skipped', {
        ruleId: rule.id,
        botId: rule.botId,
        ...(runId ? { runId } : {}),
        reason: 'DISABLED',
      });
      return { skipped: 'DISABLED', runId };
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

    await emit(deps, 'rule.started', {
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
      const details = {
        ruleId: rule.id,
        runId: run.id,
        botId: rule.botId,
        error: errorMessage(error),
        phase: 'discovery',
      };
      await finalizeRun(deps, {
        run,
        ruleId: rule.id,
        status: 'FAILED',
        stats,
        error: errors.join('; '),
        scheduledAt,
        details,
        eventKind: 'rule.failed',
        eventMessage: `Falha: ${errorMessage(error)}`,
      });
      await emit(deps, 'rule.failed', details, false);
      if (isRetryable(error)) throw error;
      return { status: 'FAILED', runId: run.id, stats };
    }

    await emit(deps, 'rule.discovered', {
      ruleId: rule.id,
      runId: run.id,
      botId: rule.botId,
      count: discovered.length,
      errors: errors.length,
    });

    const bot = deps.repositories.bots ? await deps.repositories.bots.findById(rule.botId) : null;
    const ownerScope = bot?.userId;
    const persisted: Array<{ item: CanonicalItem; record: ItemRecord }> = [];
    const seen = new Set<string>();
    for (const item of discovered) {
      if (seen.has(item.fingerprint)) continue;
      seen.add(item.fingerprint);
      const input = toNewItem(item);
      if (ownerScope) input.scopeKey = `${ownerScope}:${item.fingerprint}`;
      persisted.push({ item, record: await items.upsert(input) });
    }
    stats.found = persisted.length;
    await emit(deps, 'rule.persisted', {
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
        await emit(deps, 'rule.target', {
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
        // Reserva PENDING antes de qualquer efeito externo: contribuições concorrentes
        // recebem acquired=false e não chamam o adapter duas vezes.
        const reservation = occurrences.reserve
          ? await occurrences.reserve(record.id, target.id)
          : { record: null, acquired: !(await occurrences.exists(record.id, target.id)) };
        if (!reservation.acquired) {
          stats.skipped += 1;
          targetStats.skipped += 1;
          continue;
        }
        try {
          await consume(adapter.quotaCost ?? 0);
          const result = await adapter.add(item, adapterConfig);
          const confirm = occurrences.complete ?? occurrences.record;
          await confirm({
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
          // A reserva permanece PENDING: a reconciliação decide se o efeito externo
          // aconteceu, evitando reenvio cego que duplicaria a entrega.
          errors.push(`${target.kind}: ${errorMessage(error)} (occurrence pendente)`);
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

      await emit(deps, 'rule.target', {
        ruleId: rule.id,
        runId: run.id,
        botId: rule.botId,
        target: target.kind,
        ...targetStats,
      });
    }

    const status: RunStatus = errors.length > 0 || stats.failed > 0 ? 'PARTIAL' : 'SUCCEEDED';
    finalized = true;
    const details = {
      ruleId: rule.id,
      runId: run.id,
      botId: rule.botId,
      status,
      ...stats,
      errors: errors.length,
    };
    await finalizeRun(deps, {
      run,
      ruleId: rule.id,
      status,
      stats,
      error: errors.length > 0 ? errors.join('; ') : null,
      scheduledAt,
      details,
      eventMessage: `Execução finalizada: ${status}`,
    });
    await emit(deps, 'rule.finished', details, false);

    return { status, runId: run.id, stats };
  } catch (error) {
    if (run && !finalized) {
      finalized = true;
      const details = {
        ruleId: run.ruleId ?? input.ruleId,
        runId: run.id,
        ...(run.botId ? { botId: run.botId } : {}),
        error: errorMessage(error),
        phase: 'engine',
      };
      await finalizeRun(deps, {
        run,
        ruleId: run.ruleId ?? input.ruleId,
        status: 'FAILED',
        stats,
        error: errorMessage(error),
        scheduledAt,
        details,
        eventKind: 'rule.failed',
        eventMessage: `Falha: ${errorMessage(error)}`,
      });
      if (!failureReported) await emit(deps, 'rule.failed', details, false);
    }
    if (!failureReported && !run) {
      await emit(deps, 'rule.failed', {
        ruleId: input.ruleId,
        error: errorMessage(error),
        phase: 'engine',
      });
    }
    if (isRetryable(error)) throw error;
    return { status: 'FAILED', runId: run?.id, stats };
  } finally {
    if (renewalTimer !== null) clearInterval(renewalTimer as NodeJS.Timeout);
    await deps.locks.release(lock);
  }
}
