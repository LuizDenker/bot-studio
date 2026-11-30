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
  RepositoryBundle,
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
} from '@bothub/core';
import { emptyStats, itemFingerprint } from '@bothub/core';
import type { RuleTrigger, RunEventTone, RunStats } from '@bothub/shared';
import {
  Prisma,
  PrismaClient,
  Provider as ProviderEnum,
  RunEventTone as RunEventToneEnum,
  RunStatus as RunStatusEnum,
  TargetKind as TargetKindEnum,
} from '@prisma/client';
import { prisma as defaultPrisma } from './db';

type DatabaseClient = PrismaClient | Prisma.TransactionClient;

type BotRow = Prisma.BotGetPayload<object>;
type RuleRow = Prisma.RuleGetPayload<object>;
type TargetRow = Prisma.TargetGetPayload<object>;
type ItemRow = Prisma.ItemGetPayload<object>;
type RunRow = Prisma.RunGetPayload<object>;
type RunEventRow = Prisma.RunEventGetPayload<object>;
type OccurrenceRow = Prisma.ItemOccurrenceGetPayload<object>;
type SubscriptionRow = Prisma.SubscriptionGetPayload<object>;
type RunOutboxRow = Prisma.RunOutboxGetPayload<object>;
type UserRow = Prisma.UserGetPayload<object>;

function asRecord(value: Prisma.JsonValue): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function json(value: object): Prisma.InputJsonValue {
  return value as unknown as Prisma.InputJsonValue;
}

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
    ownerUserId: row.ownerUserId,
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
    queuedAt: row.queuedAt,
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
    scopeKey: row.scopeKey,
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

function toOutbox(row: RunOutboxRow): RunOutboxRecord {
  return {
    id: row.id,
    runId: row.runId,
    ruleId: row.ruleId,
    trigger: row.trigger,
    status: row.status as RunOutboxRecord['status'],
    attempts: row.attempts,
    lastError: row.lastError,
    createdAt: row.createdAt,
    publishedAt: row.publishedAt,
  };
}

function buildRepositories(client: DatabaseClient): RepositoryBundle {
  const recordOccurrence = async (input: NewOccurrence): Promise<OccurrenceRecord> => {
    const key = { itemId_targetId: { itemId: input.itemId, targetId: input.targetId } };
    const row = await client.itemOccurrence.upsert({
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
  };

  return {
    users: {
      async findOrCreate(email, name = null) {
        const row = await client.user.upsert({
          where: { email },
          update: name ? { name } : {},
          create: { email, name },
        });
        return toUser(row);
      },
      async findById(id) {
        const row = await client.user.findUnique({ where: { id } });
        return row ? toUser(row) : null;
      },
    },

    bots: {
      async create(input: NewBot) {
        const row = await client.bot.create({
          data: {
            ...(input.id ? { id: input.id } : {}),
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
        const row = await client.bot.findUnique({ where: { id } });
        return row ? toBot(row) : null;
      },
      async listByUser(userId) {
        const rows = await client.bot.findMany({
          where: { userId },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        });
        return rows.map(toBot);
      },
      async update(id, patch: BotPatch) {
        const data: Prisma.BotUpdateInput = {};
        if (patch.name !== undefined) data.name = patch.name;
        if (patch.description !== undefined) data.description = patch.description;
        if (patch.enabled !== undefined) data.enabled = patch.enabled;
        if (patch.timezone !== undefined) data.timezone = patch.timezone;
        return toBot(await client.bot.update({ where: { id }, data }));
      },
      async delete(id) {
        await client.bot.delete({ where: { id } });
      },
    },

    rules: {
      async create(input: NewRule) {
        const row = await client.rule.create({
          data: {
            ...(input.id ? { id: input.id } : {}),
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
        const row = await client.rule.findUnique({ where: { id } });
        return row ? toRule(row) : null;
      },
      async listByBot(botId) {
        const rows = await client.rule.findMany({
          where: { botId },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        });
        return rows.map(toRule);
      },
      async listAll() {
        const rows = await client.rule.findMany({
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        });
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
        return toRule(await client.rule.update({ where: { id }, data }));
      },
      async updateLastRun(id, at) {
        await client.rule.update({ where: { id }, data: { lastRunAt: at } });
      },
      async delete(id) {
        await client.rule.delete({ where: { id } });
      },
    },

    targets: {
      async create(input: NewTarget) {
        const ownerUserId =
          input.ownerUserId ??
          (await client.bot.findUnique({ where: { id: input.botId }, select: { userId: true } }))?.userId;
        if (!ownerUserId) throw new Error('Dono do destino não encontrado');
        const row = await client.target.create({
          data: {
            ...(input.id ? { id: input.id } : {}),
            botId: input.botId,
            ownerUserId,
            kind: input.kind as TargetKindEnum,
            name: input.name,
            config: json({ ...input.config, ownerUserId }),
            accountId: input.accountId ?? null,
          },
        });
        return toTarget(row);
      },
      async listByBot(botId) {
        const rows = await client.target.findMany({
          where: { botId },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        });
        return rows.map(toTarget);
      },
      async findById(id) {
        const row = await client.target.findUnique({ where: { id } });
        return row ? toTarget(row) : null;
      },
      async update(id, patch: TargetPatch) {
        const existing = await client.target.findUnique({ where: { id } });
        if (!existing) throw new Error('Destino não encontrado');
        const data: Prisma.TargetUpdateInput = {};
        if (patch.name !== undefined) data.name = patch.name;
        if (patch.kind !== undefined) data.kind = patch.kind as TargetKindEnum;
        if (patch.config !== undefined) {
          data.config = json({
            ...asRecord(existing.config),
            ...patch.config,
            ownerUserId: existing.ownerUserId,
          });
        }
        if (patch.accountId !== undefined) data.accountId = patch.accountId;
        return toTarget(await client.target.update({ where: { id }, data }));
      },
      async delete(id) {
        await client.target.delete({ where: { id } });
      },
    },

    runs: {
      async create(input: NewRun) {
        const row = await client.run.create({
          data: {
            ...(input.id ? { id: input.id } : {}),
            botId: input.botId,
            ruleId: input.ruleId ?? null,
            status: RunStatusEnum.QUEUED,
            trigger: input.trigger ?? 'MANUAL',
            stats: json(emptyStats()),
          },
        });
        return toRun(row);
      },
      async start(id) {
        const transition = await client.run.updateMany({
          where: {
            id,
            status: {
              in: [
                RunStatusEnum.QUEUED,
                RunStatusEnum.FAILED,
                RunStatusEnum.PARTIAL,
                RunStatusEnum.LOCKED,
                RunStatusEnum.DISABLED,
                RunStatusEnum.QUOTA_PAUSED,
              ],
            },
          },
          data: {
            status: RunStatusEnum.RUNNING,
            startedAt: new Date(),
            finishedAt: null,
            error: null,
            stats: json(emptyStats()),
          },
        });
        if (transition.count !== 1) throw new Error(`Transição de run inválida: ${id}`);
        return toRun(await client.run.findUniqueOrThrow({ where: { id } }));
      },
      async finish(id, status, stats, error = null) {
        const transition = await client.run.updateMany({
          where: { id, status: RunStatusEnum.RUNNING },
          data: { status, stats: json(stats), error, finishedAt: new Date() },
        });
        if (transition.count === 0) {
          return toRun(await client.run.findUniqueOrThrow({ where: { id } }));
        }
        return toRun(await client.run.findUniqueOrThrow({ where: { id } }));
      },
      async skip(id, status, error) {
        const transition = await client.run.updateMany({
          where: { id, status: { in: [RunStatusEnum.QUEUED, RunStatusEnum.RUNNING] } },
          data: { status, error: error ?? null, finishedAt: new Date() },
        });
        if (transition.count === 0) {
          return toRun(await client.run.findUniqueOrThrow({ where: { id } }));
        }
        return toRun(await client.run.findUniqueOrThrow({ where: { id } }));
      },
      async listByBot(botId, limit = 50) {
        const rows = await client.run.findMany({
          where: { botId },
          orderBy: [{ queuedAt: 'desc' }, { id: 'desc' }],
          take: limit,
        });
        return rows.map(toRun);
      },
      async listByBotPage(botId, { limit, cursor: cursorValue }) {
        const cursor = decodeCursor(cursorValue);
        const rows = await client.run.findMany({
          where: {
            botId,
            ...(cursor
              ? {
                  OR: [
                    { queuedAt: { lt: cursor.createdAt } },
                    { queuedAt: cursor.createdAt, id: { lt: cursor.id } },
                  ],
                }
              : {}),
          },
          orderBy: [{ queuedAt: 'desc' }, { id: 'desc' }],
          take: limit + 1,
        });
        const hasMore = rows.length > limit;
        const visible = hasMore ? rows.slice(0, limit) : rows;
        const last = visible[visible.length - 1];
        return {
          runs: visible.map(toRun),
          hasMore,
          nextCursor: hasMore && last ? encodeCursor({ createdAt: last.queuedAt, id: last.id }) : null,
        } satisfies RunPage;
      },
    },

    events: {
      async create(input: NewRunEvent) {
        const row = await client.runEvent.create({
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
        const rows = await client.runEvent.findMany({
          where: { botId },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: limit,
        });
        return rows.map(toRunEvent);
      },
      async listByRun(runId, limit = 200) {
        const rows = await client.runEvent.findMany({
          where: { runId },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          take: limit,
        });
        return rows.map(toRunEvent);
      },
      async listByBotPage(botId, { limit, cursor: cursorValue }) {
        const cursor = decodeCursor(cursorValue);
        const rows = await client.runEvent.findMany({
          where: {
            botId,
            ...(cursor
              ? {
                  OR: [
                    { createdAt: { lt: cursor.createdAt } },
                    { createdAt: cursor.createdAt, id: { lt: cursor.id } },
                  ],
                }
              : {}),
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: limit + 1,
        });
        const hasMore = rows.length > limit;
        const visible = hasMore ? rows.slice(0, limit) : rows;
        const last = visible[visible.length - 1];
        return {
          events: visible.map(toRunEvent),
          hasMore,
          nextCursor: hasMore && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null,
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
        const data = {
          fingerprint,
          provider: input.provider as ProviderEnum,
          externalId: input.externalId ?? null,
          type: input.type,
          title: input.title,
          url: input.url,
          durationSec: input.durationSec ?? null,
          publishedAt: input.publishedAt ?? null,
          payload: json(input.payload ?? {}),
        };
        const row = await client.item.upsert({
          where: { scopeKey },
          create: { ...data, scopeKey },
          update: {
            provider: data.provider,
            externalId: data.externalId,
            type: data.type,
            title: data.title,
            url: data.url,
            durationSec: data.durationSec,
            publishedAt: data.publishedAt,
            payload: data.payload,
          },
        });
        return toItem(row);
      },
      async findByFingerprint(fingerprint) {
        const row = await client.item.findFirst({ where: { fingerprint } });
        return row ? toItem(row) : null;
      },
      async findById(id) {
        const row = await client.item.findUnique({ where: { id } });
        return row ? toItem(row) : null;
      },
      async findByScope(scopeKey) {
        const row = await client.item.findUnique({ where: { scopeKey } });
        return row ? toItem(row) : null;
      },
      async listByBot(botId, limit = 50) {
        const rows = await client.item.findMany({
          where: { occurrences: { some: { target: { botId } } } },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: limit,
        });
        return rows.map(toItem);
      },
    },

    occurrences: {
      async exists(itemId, targetId) {
        const row = await client.itemOccurrence.findUnique({
          where: { itemId_targetId: { itemId, targetId } },
        });
        return row !== null;
      },
      async reserve(itemId, targetId) {
        try {
          const row = await client.itemOccurrence.create({
            data: {
              itemId,
              targetId,
              status: 'PENDING',
              message: 'Reservada; aguardando efeito externo',
            },
          });
          return { record: toOccurrence(row), acquired: true };
        } catch (error) {
          if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
            const existing = await client.itemOccurrence.findUnique({
              where: { itemId_targetId: { itemId, targetId } },
            });
            if (existing) return { record: toOccurrence(existing), acquired: false };
          }
          throw error;
        }
      },
      async record(input: NewOccurrence) {
        return recordOccurrence(input);
      },
      async complete(input: NewOccurrence) {
        return recordOccurrence(input);
      },
      async listPending(limit = 100) {
        const rows = await client.itemOccurrence.findMany({
          where: { status: 'PENDING' },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          take: limit,
        });
        return rows.map(toOccurrence);
      },
    },

    subscriptions: {
      async create(input: NewSubscription) {
        const row = await client.subscription.create({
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
        const row = await client.subscription.findUnique({ where: { id } });
        return row ? toSubscription(row) : null;
      },
      async findByToken(token) {
        const row = await client.subscription.findUnique({ where: { token } });
        return row ? toSubscription(row) : null;
      },
      async listByUser(userId, limit) {
        const rows = await client.subscription.findMany({
          where: { bot: { userId } },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          ...(limit === undefined ? {} : { take: limit }),
        });
        return rows.map(toSubscription);
      },
      async listByBot(botId, limit) {
        const rows = await client.subscription.findMany({
          where: { botId },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          ...(limit === undefined ? {} : { take: limit }),
        });
        return rows.map(toSubscription);
      },
      async revoke(id) {
        const row = await client.subscription.update({ where: { id }, data: { revoked: true } });
        return toSubscription(row);
      },
    },

    outbox: {
      async createPending(input: NewRunOutbox) {
        const row = await client.runOutbox.create({
          data: {
            ...(input.id ? { id: input.id } : {}),
            runId: input.runId,
            ruleId: input.ruleId,
            trigger: input.trigger,
            status: 'PENDING',
          },
        });
        return toOutbox(row);
      },
      async listPending(limit = 100) {
        const rows = await client.runOutbox.findMany({
          where: { status: { in: ['PENDING', 'PROCESSING'] } },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          take: limit,
        });
        return rows.map(toOutbox);
      },
      async claim(id) {
        const result = await client.runOutbox.updateMany({
          where: { id, status: 'PENDING' },
          data: { status: 'PROCESSING', attempts: { increment: 1 } },
        });
        return result.count === 1;
      },
      async markPublished(id) {
        await client.runOutbox.update({
          where: { id },
          data: { status: 'PUBLISHED', publishedAt: new Date(), lastError: null },
        });
      },
      async markFailed(id, error) {
        const row = await client.runOutbox.findUnique({ where: { id }, select: { attempts: true } });
        await client.runOutbox.update({
          where: { id },
          data: {
            status: (row?.attempts ?? 0) >= 3 ? 'FAILED' : 'PENDING',
            lastError: error,
          },
        });
      },
    },
  };
}

export function createRepositories(db: PrismaClient = defaultPrisma): RepositoryBundle {
  const repositories = buildRepositories(db);
  repositories.transaction = <T>(fn: (transactionRepositories: RepositoryBundle) => Promise<T>) =>
    db.$transaction((tx) => fn(buildRepositories(tx)));
  return repositories;
}
