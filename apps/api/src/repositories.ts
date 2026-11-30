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
  RepositoryBundle,
  RulePatch,
  RuleRecord,
  RunEventRecord,
  RunRecord,
  SubscriptionRecord,
  TargetPatch,
  TargetRecord,
  UserRecord,
} from '@bothub/core';
import { emptyStats, itemFingerprint } from '@bothub/core';
import type { RuleTrigger, RunEventTone, RunStats } from '@bothub/shared';
import {
  Prisma,
  PrismaClient,
  Provider as ProviderEnum,
  RunEventTone as RunEventToneEnum,
  TargetKind as TargetKindEnum,
} from '@prisma/client';
import { prisma as defaultPrisma } from './db';

type BotRow = Prisma.BotGetPayload<object>;
type RuleRow = Prisma.RuleGetPayload<object>;
type TargetRow = Prisma.TargetGetPayload<object>;
type ItemRow = Prisma.ItemGetPayload<object>;
type RunRow = Prisma.RunGetPayload<object>;
type RunEventRow = Prisma.RunEventGetPayload<object>;
type OccurrenceRow = Prisma.ItemOccurrenceGetPayload<object>;
type SubscriptionRow = Prisma.SubscriptionGetPayload<object>;
type UserRow = Prisma.UserGetPayload<object>;

function asRecord(value: Prisma.JsonValue): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function json(value: object): Prisma.InputJsonValue {
  return value as unknown as Prisma.InputJsonValue;
}

function toUser(row: UserRow): UserRecord {
  return { id: row.id, email: row.email, name: row.name, createdAt: row.createdAt };
}

function toBot(row: BotRow): BotRecord {
  return {
    id: row.id,
    userId: row.userId,
    name: row.name,
    description: row.description,
    enabled: row.enabled,
    timezone: row.timezone,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toRule(row: RuleRow): RuleRecord {
  return {
    id: row.id,
    botId: row.botId,
    type: row.type,
    config: asRecord(row.config),
    trigger: asRecord(row.trigger) as unknown as RuleTrigger,
    enabled: row.enabled,
    lastRunAt: row.lastRunAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toTarget(row: TargetRow): TargetRecord {
  return {
    id: row.id,
    botId: row.botId,
    kind: row.kind,
    name: row.name,
    config: asRecord(row.config),
    accountId: row.accountId,
    createdAt: row.createdAt,
  };
}

function toRun(row: RunRow): RunRecord {
  return {
    id: row.id,
    botId: row.botId,
    ruleId: row.ruleId,
    status: row.status,
    trigger: row.trigger,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
    stats: asRecord(row.stats) as unknown as RunStats,
    error: row.error,
  };
}

const TONES: Record<string, RunEventToneEnum> = {
  info: 'INFO',
  success: 'SUCCESS',
  warning: 'WARNING',
  error: 'ERROR',
};

function toRunEvent(row: RunEventRow): RunEventRecord {
  return {
    id: row.id,
    botId: row.botId,
    runId: row.runId,
    ruleId: row.ruleId,
    kind: row.kind,
    tone: row.tone.toLowerCase() as RunEventTone,
    message: row.message,
    details: asRecord(row.details),
    createdAt: row.createdAt,
  };
}

function toItem(row: ItemRow): ItemRecord {
  return {
    id: row.id,
    fingerprint: row.fingerprint,
    provider: row.provider,
    externalId: row.externalId,
    type: row.type,
    title: row.title,
    url: row.url,
    durationSec: row.durationSec,
    publishedAt: row.publishedAt,
    payload: asRecord(row.payload),
    createdAt: row.createdAt,
  };
}

function toOccurrence(row: OccurrenceRow): OccurrenceRecord {
  return {
    id: row.id,
    itemId: row.itemId,
    targetId: row.targetId,
    status: row.status as OccurrenceRecord['status'],
    externalId: row.externalId,
    message: row.message,
    createdAt: row.createdAt,
  };
}

function toSubscription(row: SubscriptionRow): SubscriptionRecord {
  return {
    id: row.id,
    botId: row.botId,
    token: row.token,
    format: row.format,
    revoked: row.revoked,
    createdAt: row.createdAt,
  };
}

export function createRepositories(db: PrismaClient = defaultPrisma): RepositoryBundle {
  return {
    users: {
      async findOrCreate(email, name = null) {
        const row = await db.user.upsert({
          where: { email },
          update: name ? { name } : {},
          create: { email, name },
        });
        return toUser(row);
      },
      async findById(id) {
        const row = await db.user.findUnique({ where: { id } });
        return row ? toUser(row) : null;
      },
    },

    bots: {
      async create(input: NewBot) {
        const row = await db.bot.create({
          data: {
            id: input.id,
            userId: input.userId,
            name: input.name,
            description: input.description ?? null,
            timezone: input.timezone ?? 'America/Sao_Paulo',
            enabled: input.enabled ?? true,
          },
        });
        return toBot(row);
      },
      async findById(id) {
        const row = await db.bot.findUnique({ where: { id } });
        return row ? toBot(row) : null;
      },
      async listByUser(userId) {
        const rows = await db.bot.findMany({ where: { userId }, orderBy: { createdAt: 'desc' } });
        return rows.map(toBot);
      },
      async update(id, patch: BotPatch) {
        const data: Prisma.BotUpdateInput = {};
        if (patch.name !== undefined) data.name = patch.name;
        if (patch.description !== undefined) data.description = patch.description;
        if (patch.enabled !== undefined) data.enabled = patch.enabled;
        if (patch.timezone !== undefined) data.timezone = patch.timezone;
        return toBot(await db.bot.update({ where: { id }, data }));
      },
      async delete(id) {
        await db.bot.delete({ where: { id } });
      },
    },

    rules: {
      async create(input: NewRule) {
        const row = await db.rule.create({
          data: {
            id: input.id,
            botId: input.botId,
            type: input.type,
            config: json(input.config),
            trigger: json(input.trigger as unknown as Record<string, unknown>),
            enabled: input.enabled ?? true,
          },
        });
        return toRule(row);
      },
      async findById(id) {
        const row = await db.rule.findUnique({ where: { id } });
        return row ? toRule(row) : null;
      },
      async listByBot(botId) {
        const rows = await db.rule.findMany({ where: { botId }, orderBy: { createdAt: 'asc' } });
        return rows.map(toRule);
      },
      async listAll() {
        const rows = await db.rule.findMany({ orderBy: { createdAt: 'asc' } });
        return rows.map(toRule);
      },
      async update(id, patch: RulePatch) {
        const data: Prisma.RuleUpdateInput = {};
        if (patch.type !== undefined) data.type = patch.type;
        if (patch.config !== undefined) data.config = json(patch.config);
        if (patch.trigger !== undefined) {
          data.trigger = json(patch.trigger as unknown as Record<string, unknown>);
        }
        if (patch.enabled !== undefined) data.enabled = patch.enabled;
        return toRule(await db.rule.update({ where: { id }, data }));
      },
      async updateLastRun(id, at) {
        await db.rule.update({ where: { id }, data: { lastRunAt: at } });
      },
      async delete(id) {
        await db.rule.delete({ where: { id } });
      },
    },

    targets: {
      async create(input: NewTarget) {
        const row = await db.target.create({
          data: {
            id: input.id,
            botId: input.botId,
            kind: input.kind,
            name: input.name,
            config: json(input.config),
            accountId: input.accountId ?? null,
          },
        });
        return toTarget(row);
      },
      async listByBot(botId) {
        const rows = await db.target.findMany({ where: { botId }, orderBy: { createdAt: 'asc' } });
        return rows.map(toTarget);
      },
      async findById(id) {
        const row = await db.target.findUnique({ where: { id } });
        return row ? toTarget(row) : null;
      },
      async update(id, patch: TargetPatch) {
        const data: Prisma.TargetUpdateInput = {};
        if (patch.name !== undefined) data.name = patch.name;
        if (patch.kind !== undefined) data.kind = patch.kind as TargetKindEnum;
        if (patch.config !== undefined) data.config = json(patch.config);
        if (patch.accountId !== undefined) data.accountId = patch.accountId;
        return toTarget(await db.target.update({ where: { id }, data }));
      },
      async delete(id) {
        await db.target.delete({ where: { id } });
      },
    },

    runs: {
      async create(input: NewRun) {
        const row = await db.run.create({
          data: {
            botId: input.botId,
            ruleId: input.ruleId ?? null,
            status: 'QUEUED',
            trigger: input.trigger ?? 'MANUAL',
            stats: json(emptyStats()),
          },
        });
        return toRun(row);
      },
      async start(id) {
        const row = await db.run.update({
          where: { id },
          data: { status: 'RUNNING' },
        });
        return toRun(row);
      },
      async finish(id, status, stats, error = null) {
        const row = await db.run.update({
          where: { id },
          data: { status, stats: json(stats), error, finishedAt: new Date() },
        });
        return toRun(row);
      },
      async listByBot(botId, limit = 50) {
        const rows = await db.run.findMany({
          where: { botId },
          orderBy: { startedAt: 'desc' },
          take: limit,
        });
        return rows.map(toRun);
      },
    },

    events: {
      async create(input: NewRunEvent) {
        const row = await db.runEvent.create({
          data: {
            botId: input.botId,
            runId: input.runId ?? null,
            ruleId: input.ruleId ?? null,
            kind: input.kind,
            tone: TONES[input.tone ?? 'info'] ?? 'INFO',
            message: input.message,
            details: json(input.details ?? {}),
          },
        });
        return toRunEvent(row);
      },
      async listByBot(botId, limit = 200) {
        const rows = await db.runEvent.findMany({
          where: { botId },
          orderBy: { createdAt: 'desc' },
          take: limit,
        });
        return rows.map(toRunEvent);
      },
      async listByRun(runId, limit = 200) {
        const rows = await db.runEvent.findMany({
          where: { runId },
          orderBy: { createdAt: 'asc' },
          take: limit,
        });
        return rows.map(toRunEvent);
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
        const data = {
          provider: input.provider as ProviderEnum,
          externalId: input.externalId ?? null,
          type: input.type,
          title: input.title,
          url: input.url,
          durationSec: input.durationSec ?? null,
          publishedAt: input.publishedAt ?? null,
          payload: json(input.payload ?? {}),
        };
        const row = await db.item.upsert({
          where: { fingerprint },
          create: { fingerprint, ...data },
          update: data,
        });
        return toItem(row);
      },
      async findByFingerprint(fingerprint) {
        const row = await db.item.findUnique({ where: { fingerprint } });
        return row ? toItem(row) : null;
      },
      async listByBot(botId, limit = 50) {
        const rows = await db.item.findMany({
          where: { occurrences: { some: { target: { botId } } } },
          orderBy: { createdAt: 'desc' },
          take: limit,
        });
        return rows.map(toItem);
      },
    },

    occurrences: {
      async exists(itemId, targetId) {
        const row = await db.itemOccurrence.findUnique({
          where: { itemId_targetId: { itemId, targetId } },
        });
        return row !== null;
      },
      async record(input: NewOccurrence) {
        const key = { itemId_targetId: { itemId: input.itemId, targetId: input.targetId } };
        const row = await db.itemOccurrence.upsert({
          where: key,
          create: {
            itemId: input.itemId,
            targetId: input.targetId,
            status: input.status,
            externalId: input.externalId ?? null,
            message: input.message ?? null,
          },
          update: {
            status: input.status,
            externalId: input.externalId ?? null,
            message: input.message ?? null,
          },
        });
        return toOccurrence(row);
      },
    },

    subscriptions: {
      async create(input: NewSubscription) {
        const row = await db.subscription.create({
          data: {
            ...(input.id ? { id: input.id } : {}),
            botId: input.botId,
            token: input.token,
            format: input.format as TargetKindEnum,
            revoked: input.revoked ?? false,
          },
        });
        return toSubscription(row);
      },
      async findById(id) {
        const row = await db.subscription.findUnique({ where: { id } });
        return row ? toSubscription(row) : null;
      },
      async findByToken(token) {
        const row = await db.subscription.findUnique({ where: { token } });
        return row ? toSubscription(row) : null;
      },
      async listByUser(userId) {
        const rows = await db.subscription.findMany({
          where: { bot: { userId } },
          orderBy: { createdAt: 'desc' },
        });
        return rows.map(toSubscription);
      },
      async listByBot(botId) {
        const rows = await db.subscription.findMany({
          where: { botId },
          orderBy: { createdAt: 'desc' },
        });
        return rows.map(toSubscription);
      },
      async revoke(id) {
        const row = await db.subscription.update({ where: { id }, data: { revoked: true } });
        return toSubscription(row);
      },
    },
  };
}
