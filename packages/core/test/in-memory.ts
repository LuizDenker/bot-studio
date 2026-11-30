import type { RunStatus } from '@bothub/shared';
import { itemFingerprint } from '../src/fingerprint';
import type {
  BotPatch,
  BotRecord,
  EventCursor,
  EventPage,
  ItemRecord,
  NewBot,
  NewItem,
  NewOccurrence,
  NewRule,
  NewRun,
  NewRunEvent,
  NewRunOutbox,
  NewSubscription,
  NewTarget,
  OccurrenceRecord,
  RulePatch,
  RuleRecord,
  RunEventRecord,
  RunOutboxRecord,
  RunPage,
  RunRecord,
  SubscriptionRecord,
  TargetPatch,
  TargetRecord,
  UserRecord,
} from '../src/models';
import type { RepositoryBundle } from '../src/repositories';

let sequence = 0;
const nextId = (prefix: string) => `${prefix}_${++sequence}`;
const now = () => new Date();

function encodeCursor(cursor: EventCursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString('base64url');
}

function decodeCursor(value?: string | null): EventCursor | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as Partial<EventCursor>;
    if (typeof parsed.createdAt !== 'string' || typeof parsed.id !== 'string') return null;
    const createdAt = new Date(parsed.createdAt);
    return Number.isNaN(createdAt.getTime()) ? null : { createdAt, id: parsed.id };
  } catch {
    return null;
  }
}

function before<T extends { createdAt: Date; id: string }>(rows: T[], cursor: EventCursor | null): T[] {
  if (!cursor) return rows;
  return rows.filter(
    (row) =>
      row.createdAt.getTime() < cursor.createdAt.getTime() ||
      (row.createdAt.getTime() === cursor.createdAt.getTime() && row.id < cursor.id),
  );
}

function page<T extends { createdAt: Date; id: string }>(
  rows: T[],
  limit: number,
  cursorValue?: string | null,
): { rows: T[]; nextCursor: string | null; hasMore: boolean } {
  const cursor = decodeCursor(cursorValue);
  const selected = before(rows, cursor).slice(0, limit + 1);
  const hasMore = selected.length > limit;
  const visible = hasMore ? selected.slice(0, limit) : selected;
  const last = visible[visible.length - 1];
  return {
    rows: visible,
    hasMore,
    nextCursor: hasMore && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null,
  };
}

export function createInMemoryRepositories(): RepositoryBundle {
  const users = new Map<string, UserRecord>();
  const bots = new Map<string, BotRecord>();
  const rules = new Map<string, RuleRecord>();
  const targets = new Map<string, TargetRecord>();
  const runs = new Map<string, RunRecord>();
  const events = new Map<string, RunEventRecord>();
  const items = new Map<string, ItemRecord>();
  const occurrences = new Map<string, OccurrenceRecord>();
  const subscriptions = new Map<string, SubscriptionRecord>();
  const outbox = new Map<string, RunOutboxRecord>();
  const snapshots = [
    users,
    bots,
    rules,
    targets,
    runs,
    events,
    items,
    occurrences,
    subscriptions,
    outbox,
  ] as unknown as Array<Map<string, unknown>>;

  const bundle: RepositoryBundle = {
    users: {
      async findOrCreate(email, name = null) {
        const existing = [...users.values()].find((user) => user.email === email);
        if (existing) return existing;
        const user: UserRecord = { id: nextId('usr'), email, name, createdAt: now() };
        users.set(user.id, user);
        return user;
      },
      async findById(id) {
        return users.get(id) ?? null;
      },
    },

    bots: {
      async create(input: NewBot) {
        const bot: BotRecord = {
          id: input.id ?? nextId('bot'),
          userId: input.userId,
          name: input.name,
          description: input.description ?? null,
          enabled: input.enabled ?? true,
          timezone: input.timezone ?? 'America/Sao_Paulo',
          createdAt: now(),
          updatedAt: now(),
        };
        bots.set(bot.id, bot);
        return bot;
      },
      async findById(id) {
        return bots.get(id) ?? null;
      },
      async listByUser(userId) {
        return [...bots.values()].filter((bot) => bot.userId === userId);
      },
      async update(id, patch: BotPatch) {
        const bot = bots.get(id);
        if (!bot) throw new Error('bot não encontrado');
        Object.assign(bot, patch, { updatedAt: now() });
        return bot;
      },
      async delete(id) {
        bots.delete(id);
      },
    },

    rules: {
      async create(input: NewRule) {
        const rule: RuleRecord = {
          id: input.id ?? nextId('rule'),
          botId: input.botId,
          type: input.type,
          config: input.config,
          trigger: input.trigger,
          enabled: input.enabled ?? true,
          lastRunAt: null,
          createdAt: now(),
          updatedAt: now(),
        };
        rules.set(rule.id, rule);
        return rule;
      },
      async findById(id) {
        return rules.get(id) ?? null;
      },
      async listByBot(botId) {
        return [...rules.values()].filter((rule) => rule.botId === botId);
      },
      async listAll() {
        return [...rules.values()];
      },
      async update(id, patch: RulePatch) {
        const rule = rules.get(id);
        if (!rule) throw new Error('regra não encontrada');
        Object.assign(rule, patch, { updatedAt: now() });
        return rule;
      },
      async updateLastRun(id, at) {
        const rule = rules.get(id);
        if (rule) {
          rule.lastRunAt = at;
          rule.updatedAt = at;
        }
      },
      async delete(id) {
        rules.delete(id);
      },
    },

    targets: {
      async create(input: NewTarget) {
        const ownerUserId = input.ownerUserId ?? bots.get(input.botId)?.userId;
        if (!ownerUserId) throw new Error('dono do destino não encontrado');
        const target: TargetRecord = {
          id: input.id ?? nextId('target'),
          botId: input.botId,
          ownerUserId,
          kind: input.kind,
          name: input.name,
          config: { ...input.config, ownerUserId },
          accountId: input.accountId ?? null,
          createdAt: now(),
        };
        targets.set(target.id, target);
        return target;
      },
      async listByBot(botId) {
        return [...targets.values()].filter((target) => target.botId === botId);
      },
      async findById(id) {
        return targets.get(id) ?? null;
      },
      async update(id, patch: TargetPatch) {
        const target = targets.get(id);
        if (!target) throw new Error('destino não encontrado');
        const config = patch.config ? { ...target.config, ...patch.config } : target.config;
        Object.assign(target, {
          ...patch,
          config: { ...config, ownerUserId: target.ownerUserId },
        });
        return target;
      },
      async delete(id) {
        targets.delete(id);
      },
    },

    runs: {
      async create(input: NewRun) {
        const stats = { found: 0, added: 0, skipped: 0, failed: 0, quotaUsed: 0 };
        const run: RunRecord = {
          id: input.id ?? nextId('run'),
          botId: input.botId,
          ruleId: input.ruleId ?? null,
          status: 'QUEUED',
          trigger: input.trigger ?? 'MANUAL',
          queuedAt: now(),
          startedAt: null,
          finishedAt: null,
          stats,
          error: null,
        };
        runs.set(run.id, run);
        return run;
      },
      async start(id) {
        const run = runs.get(id);
        if (!run) throw new Error('run não encontrado');
        const allowed: RunStatus[] = [
          'QUEUED',
          'FAILED',
          'PARTIAL',
          'LOCKED',
          'DISABLED',
          'QUOTA_PAUSED',
        ];
        if (!allowed.includes(run.status)) throw new Error(`transição inválida: ${run.status} → RUNNING`);
        run.status = 'RUNNING';
        run.startedAt = now();
        run.finishedAt = null;
        run.error = null;
        run.stats = { found: 0, added: 0, skipped: 0, failed: 0, quotaUsed: 0 };
        return run;
      },
      async finish(id, status, stats, error = null) {
        const run = runs.get(id);
        if (!run) throw new Error('run não encontrado');
        if (run.status !== 'RUNNING') throw new Error(`transição inválida: ${run.status} → ${status}`);
        run.status = status;
        run.stats = stats;
        run.error = error;
        run.finishedAt = now();
        return run;
      },
      async skip(id, status, error) {
        const run = runs.get(id);
        if (!run) throw new Error('run não encontrado');
        if (run.status !== 'QUEUED' && run.status !== 'RUNNING') {
          throw new Error(`transição inválida: ${run.status} → ${status}`);
        }
        run.status = status;
        run.error = error ?? null;
        run.finishedAt = now();
        return run;
      },
      async listByBot(botId, limit = 50) {
        return [...runs.values()]
          .filter((run) => run.botId === botId)
          .sort((a, b) => b.queuedAt.getTime() - a.queuedAt.getTime())
          .slice(0, limit);
      },
      async listByBotPage(botId, { limit, cursor: cursorValue }) {
        const rows = [...runs.values()]
          .filter((run) => run.botId === botId)
          .sort((a, b) =>
            b.queuedAt.getTime() - a.queuedAt.getTime() || b.id.localeCompare(a.id),
          )
          .map((run) => ({ ...run, createdAt: run.queuedAt }));
        const result = page(rows, limit, cursorValue);
        return {
          runs: result.rows.map(({ createdAt: _createdAt, ...run }) => run),
          nextCursor: result.nextCursor,
          hasMore: result.hasMore,
        } satisfies RunPage;
      },
    },

    events: {
      async create(input: NewRunEvent) {
        const event: RunEventRecord = {
          id: nextId('event'),
          botId: input.botId,
          runId: input.runId ?? null,
          ruleId: input.ruleId ?? null,
          kind: input.kind,
          tone: input.tone ?? 'info',
          message: input.message,
          details: input.details ?? {},
          createdAt: now(),
        };
        events.set(event.id, event);
        return event;
      },
      async listByBot(botId, limit = 200) {
        return [...events.values()]
          .filter((event) => event.botId === botId)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id))
          .slice(0, limit);
      },
      async listByRun(runId, limit = 200) {
        return [...events.values()]
          .filter((event) => event.runId === runId)
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))
          .slice(0, limit);
      },
      async listByBotPage(botId, { limit, cursor: cursorValue }) {
        const rows = [...events.values()]
          .filter((event) => event.botId === botId)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id));
        const result = page(rows, limit, cursorValue);
        return {
          events: result.rows,
          nextCursor: result.nextCursor,
          hasMore: result.hasMore,
        } satisfies EventPage;
      },
    },

    items: {
      async upsert(input: NewItem) {
        const fingerprint =
          input.fingerprint ??
          itemFingerprint({
            provider: input.provider,
            externalId: input.externalId ?? undefined,
            url: input.url,
          });
        const scopeKey = input.scopeKey ?? fingerprint;
        const existing = [...items.values()].find((item) => item.scopeKey === scopeKey);
        const item: ItemRecord = {
          id: existing?.id ?? nextId('item'),
          scopeKey,
          fingerprint,
          provider: input.provider,
          externalId: input.externalId ?? null,
          type: input.type,
          title: input.title,
          url: input.url,
          durationSec: input.durationSec ?? null,
          publishedAt: input.publishedAt ?? null,
          payload: input.payload ?? {},
          createdAt: existing?.createdAt ?? now(),
        };
        items.set(item.id, item);
        return item;
      },
      async findByFingerprint(fingerprint) {
        return [...items.values()].find((item) => item.fingerprint === fingerprint) ?? null;
      },
      async findById(id) {
        return items.get(id) ?? null;
      },
      async findByScope(scopeKey) {
        return [...items.values()].find((item) => item.scopeKey === scopeKey) ?? null;
      },
      async listByBot(botId, limit = 50) {
        const targetIds = new Set(
          [...targets.values()].filter((target) => target.botId === botId).map((target) => target.id),
        );
        const itemIds = new Set(
          [...occurrences.values()]
            .filter((occurrence) => targetIds.has(occurrence.targetId))
            .map((occurrence) => occurrence.itemId),
        );
        return [...items.values()]
          .filter((item) => itemIds.has(item.id))
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id))
          .slice(0, limit);
      },
    },

    occurrences: {
      async exists(itemId, targetId) {
        return [...occurrences.values()].some(
          (occurrence) => occurrence.itemId === itemId && occurrence.targetId === targetId,
        );
      },
      async reserve(itemId, targetId) {
        const existing = [...occurrences.values()].find(
          (occurrence) => occurrence.itemId === itemId && occurrence.targetId === targetId,
        );
        if (existing) return { record: existing, acquired: false };
        const record: OccurrenceRecord = {
          id: nextId('occ'),
          itemId,
          targetId,
          status: 'PENDING',
          externalId: null,
          message: 'Reservada; aguardando efeito externo',
          createdAt: now(),
        };
        occurrences.set(record.id, record);
        return { record, acquired: true };
      },
      async record(input: NewOccurrence) {
        const existing = [...occurrences.values()].find(
          (occurrence) => occurrence.itemId === input.itemId && occurrence.targetId === input.targetId,
        );
        if (existing) {
          Object.assign(existing, {
            status: input.status,
            externalId: input.externalId ?? null,
            message: input.message ?? null,
          });
          return existing;
        }
        const occurrence: OccurrenceRecord = {
          id: nextId('occ'),
          itemId: input.itemId,
          targetId: input.targetId,
          status: input.status,
          externalId: input.externalId ?? null,
          message: input.message ?? null,
          createdAt: now(),
        };
        occurrences.set(occurrence.id, occurrence);
        return occurrence;
      },
      async complete(input: NewOccurrence) {
        return bundle.occurrences.record(input);
      },
      async listPending(limit = 100) {
        return [...occurrences.values()]
          .filter((occurrence) => occurrence.status === 'PENDING')
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
          .slice(0, limit);
      },
    },

    subscriptions: {
      async create(input: NewSubscription) {
        const subscription: SubscriptionRecord = {
          id: input.id ?? nextId('sub'),
          botId: input.botId,
          token: input.token,
          format: input.format,
          revoked: input.revoked ?? false,
          createdAt: now(),
        };
        subscriptions.set(subscription.id, subscription);
        return subscription;
      },
      async findById(id) {
        return subscriptions.get(id) ?? null;
      },
      async findByToken(token) {
        return [...subscriptions.values()].find((subscription) => subscription.token === token) ?? null;
      },
      async listByUser(userId) {
        const botIds = new Set(
          [...bots.values()].filter((bot) => bot.userId === userId).map((bot) => bot.id),
        );
        return [...subscriptions.values()]
          .filter((subscription) => botIds.has(subscription.botId))
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      },
      async listByBot(botId, limit) {
        const rows = [...subscriptions.values()]
          .filter((subscription) => subscription.botId === botId)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        return limit === undefined ? rows : rows.slice(0, limit);
      },
      async revoke(id) {
        const subscription = subscriptions.get(id);
        if (!subscription) throw new Error('assinatura não encontrada');
        subscription.revoked = true;
        return subscription;
      },
    },

    outbox: {
      async createPending(input: NewRunOutbox) {
        const record: RunOutboxRecord = {
          id: input.id ?? nextId('outbox'),
          runId: input.runId,
          ruleId: input.ruleId,
          trigger: input.trigger,
          status: 'PENDING',
          attempts: 0,
          lastError: null,
          createdAt: now(),
          publishedAt: null,
        };
        outbox.set(record.id, record);
        return record;
      },
      async listPending(limit = 100) {
        return [...outbox.values()]
          .filter((entry) => entry.status === 'PENDING' || entry.status === 'PROCESSING')
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
          .slice(0, limit);
      },
      async claim(id) {
        const record = outbox.get(id);
        if (!record || record.status !== 'PENDING') return false;
        record.status = 'PROCESSING';
        record.attempts += 1;
        return true;
      },
      async markPublished(id) {
        const record = outbox.get(id);
        if (record) {
          record.status = 'PUBLISHED';
          record.publishedAt = now();
          record.lastError = null;
        }
      },
      async markFailed(id, error) {
        const record = outbox.get(id);
        if (!record) return;
        record.lastError = error;
        record.status = record.attempts >= 3 ? 'FAILED' : 'PENDING';
      },
    },

    async transaction<T>(fn: (repositories: RepositoryBundle) => Promise<T>): Promise<T> {
      const copies = snapshots.map((map) => new Map(map));
      try {
        return await fn(bundle);
      } catch (error) {
        for (let index = 0; index < snapshots.length; index += 1) {
          const map = snapshots[index]!;
          map.clear();
          for (const [key, value] of copies[index]!) map.set(key, value);
        }
        throw error;
      }
    },
  };

  return bundle;
}
