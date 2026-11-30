import type { RunStats } from '@bothub/shared';
import { itemFingerprint } from '../src/fingerprint';
import type {
  BotPatch,
  BotRecord,
  ItemRecord,
  NewBot,
  NewItem,
  NewOccurrence,
  NewRule,
  NewRun,
  NewRunEvent,
  NewSubscription,
  NewTarget,
  OccurrenceRecord,
  RulePatch,
  RuleRecord,
  RunEventRecord,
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

  return {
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
        const target: TargetRecord = {
          id: input.id ?? nextId('target'),
          botId: input.botId,
          kind: input.kind,
          name: input.name,
          config: input.config,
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
        Object.assign(target, patch);
        return target;
      },
      async delete(id) {
        targets.delete(id);
      },
    },

    runs: {
      async create(input: NewRun) {
        const stats: RunStats = { found: 0, added: 0, skipped: 0, failed: 0, quotaUsed: 0 };
        const run: RunRecord = {
          id: nextId('run'),
          botId: input.botId,
          ruleId: input.ruleId ?? null,
          status: 'QUEUED',
          trigger: input.trigger ?? 'MANUAL',
          startedAt: now(),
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
        run.status = 'RUNNING';
        return run;
      },
      async finish(id, status, stats, error = null) {
        const run = runs.get(id);
        if (!run) throw new Error('run não encontrado');
        Object.assign(run, { status, stats, error, finishedAt: now() });
        return run;
      },
      async listByBot(botId, limit = 50) {
        return [...runs.values()].filter((run) => run.botId === botId).slice(0, limit);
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
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .slice(0, limit);
      },
      async listByRun(runId, limit = 200) {
        return [...events.values()]
          .filter((event) => event.runId === runId)
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
          .slice(0, limit);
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
        const existing = [...items.values()].find((item) => item.fingerprint === fingerprint);
        const item: ItemRecord = {
          id: existing?.id ?? nextId('item'),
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
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .slice(0, limit);
      },
    },

    occurrences: {
      async exists(itemId, targetId) {
        return [...occurrences.values()].some(
          (occurrence) => occurrence.itemId === itemId && occurrence.targetId === targetId,
        );
      },
      async record(input: NewOccurrence) {
        const existing = [...occurrences.values()].find(
          (occurrence) =>
            occurrence.itemId === input.itemId && occurrence.targetId === input.targetId,
        );
        if (existing) return existing;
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
        return [...subscriptions.values()].filter((subscription) => botIds.has(subscription.botId));
      },
      async listByBot(botId) {
        return [...subscriptions.values()].filter((subscription) => subscription.botId === botId);
      },
      async revoke(id) {
        const subscription = subscriptions.get(id);
        if (!subscription) throw new Error('assinatura não encontrada');
        subscription.revoked = true;
        return subscription;
      },
    },
  };
}
