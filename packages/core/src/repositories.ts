import type { RunStats } from '@bothub/shared';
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
} from './models';
import type { RunStatus } from '@bothub/shared';

export interface UserRepository {
  findOrCreate(email: string, name?: string | null): Promise<UserRecord>;
  findById(id: string): Promise<UserRecord | null>;
}

export interface BotRepository {
  create(input: NewBot): Promise<BotRecord>;
  findById(id: string): Promise<BotRecord | null>;
  listByUser(userId: string): Promise<BotRecord[]>;
  update(id: string, patch: BotPatch): Promise<BotRecord>;
  delete(id: string): Promise<void>;
}

export interface RuleRepository {
  create(input: NewRule): Promise<RuleRecord>;
  findById(id: string): Promise<RuleRecord | null>;
  listByBot(botId: string): Promise<RuleRecord[]>;
  listAll(): Promise<RuleRecord[]>;
  update(id: string, patch: RulePatch): Promise<RuleRecord>;
  updateLastRun(id: string, at: Date): Promise<void>;
  delete(id: string): Promise<void>;
}

export interface TargetRepository {
  create(input: NewTarget): Promise<TargetRecord>;
  listByBot(botId: string): Promise<TargetRecord[]>;
  findById(id: string): Promise<TargetRecord | null>;
  update(id: string, patch: TargetPatch): Promise<TargetRecord>;
  delete(id: string): Promise<void>;
}

export interface RunRepository {
  create(input: NewRun): Promise<RunRecord>;
  start(id: string): Promise<RunRecord>;
  finish(
    id: string,
    status: RunStatus,
    stats: RunStats,
    error?: string | null,
  ): Promise<RunRecord>;
  listByBot(botId: string, limit?: number): Promise<RunRecord[]>;
}

/** Timeline de execução. Escrita pelo worker, leitura autenticada pela API. */
export interface RunEventRepository {
  create(input: NewRunEvent): Promise<RunEventRecord>;
  listByBot(botId: string, limit?: number): Promise<RunEventRecord[]>;
  listByRun(runId: string, limit?: number): Promise<RunEventRecord[]>;
}

export interface ItemRepository {
  upsert(input: NewItem): Promise<ItemRecord>;
  findByFingerprint(fingerprint: string): Promise<ItemRecord | null>;
  /** Itens com occurrence em algum target do bot, mais recentes primeiro. */
  listByBot(botId: string, limit?: number): Promise<ItemRecord[]>;
}

export interface OccurrenceRepository {
  exists(itemId: string, targetId: string): Promise<boolean>;
  record(input: NewOccurrence): Promise<OccurrenceRecord>;
}

export interface SubscriptionRepository {
  create(input: NewSubscription): Promise<SubscriptionRecord>;
  findById(id: string): Promise<SubscriptionRecord | null>;
  findByToken(token: string): Promise<SubscriptionRecord | null>;
  listByUser(userId: string): Promise<SubscriptionRecord[]>;
  listByBot(botId: string): Promise<SubscriptionRecord[]>;
  revoke(id: string): Promise<SubscriptionRecord>;
}

export interface RepositoryBundle {
  users: UserRepository;
  bots: BotRepository;
  rules: RuleRepository;
  targets: TargetRepository;
  runs: RunRepository;
  events: RunEventRepository;
  items: ItemRepository;
  occurrences: OccurrenceRepository;
  subscriptions: SubscriptionRepository;
}
