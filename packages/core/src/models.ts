import type {
  ProviderId,
  RuleTrigger,
  RunEventTone,
  RunStatus,
  RunStats,
  TargetKind,
  TriggerType,
} from '@bothub/shared';

export interface UserRecord {
  id: string;
  email: string;
  name: string | null;
  createdAt: Date;
}

export interface BotRecord {
  id: string;
  userId: string;
  name: string;
  description: string | null;
  enabled: boolean;
  timezone: string;
  createdAt: Date;
  updatedAt: Date;
}

export type BotPatch = Partial<Pick<BotRecord, 'name' | 'description' | 'enabled' | 'timezone'>>;

export interface NewBot {
  userId: string;
  name: string;
  description?: string | null;
  timezone?: string;
  enabled?: boolean;
  id?: string;
}

export interface RuleRecord {
  id: string;
  botId: string;
  type: string;
  config: Record<string, unknown>;
  trigger: RuleTrigger;
  enabled: boolean;
  lastRunAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface NewRule {
  botId: string;
  type: string;
  config: Record<string, unknown>;
  trigger: RuleTrigger;
  enabled?: boolean;
  id?: string;
}

export type RulePatch = Partial<Pick<RuleRecord, 'type' | 'config' | 'trigger' | 'enabled'>>;

export interface TargetRecord {
  id: string;
  botId: string;
  kind: TargetKind;
  name: string;
  config: Record<string, unknown>;
  accountId: string | null;
  createdAt: Date;
}

export interface NewTarget {
  botId: string;
  kind: TargetKind;
  name: string;
  config: Record<string, unknown>;
  accountId?: string | null;
  id?: string;
}

export type TargetPatch = Partial<Pick<TargetRecord, 'name' | 'kind' | 'config' | 'accountId'>>;

export interface RunRecord {
  id: string;
  botId: string;
  ruleId: string | null;
  status: RunStatus;
  trigger: TriggerType;
  startedAt: Date;
  finishedAt: Date | null;
  stats: RunStats;
  error: string | null;
}

export interface NewRun {
  botId: string;
  ruleId?: string | null;
  trigger?: TriggerType;
}

/** Linha da timeline: um evento já traduzido para linguagem humana. */
export interface RunEventRecord {
  id: string;
  botId: string;
  runId: string | null;
  ruleId: string | null;
  /** Nome do evento do motor (`rule.finished`, etc.). Aberto para o futuro. */
  kind: string;
  tone: RunEventTone;
  message: string;
  details: Record<string, unknown>;
  createdAt: Date;
}

export interface NewRunEvent {
  botId: string;
  runId?: string | null;
  ruleId?: string | null;
  kind: string;
  tone?: RunEventTone;
  message: string;
  details?: Record<string, unknown>;
}

export interface ItemRecord {
  id: string;
  fingerprint: string;
  provider: ProviderId;
  externalId: string | null;
  type: string;
  title: string;
  url: string;
  durationSec: number | null;
  publishedAt: Date | null;
  payload: Record<string, unknown>;
  createdAt: Date;
}

export interface NewItem {
  fingerprint?: string;
  provider: ProviderId;
  externalId?: string | null;
  type: string;
  title: string;
  url: string;
  durationSec?: number | null;
  publishedAt?: Date | null;
  payload?: Record<string, unknown>;
}

export interface SubscriptionRecord {
  id: string;
  botId: string;
  token: string;
  format: TargetKind;
  revoked: boolean;
  createdAt: Date;
}

export interface NewSubscription {
  botId: string;
  token: string;
  format: TargetKind;
  id?: string;
  revoked?: boolean;
}

export interface OccurrenceRecord {
  id: string;
  itemId: string;
  targetId: string;
  status: 'ADDED' | 'SKIPPED' | 'FAILED';
  externalId: string | null;
  message: string | null;
  createdAt: Date;
}

export interface NewOccurrence {
  itemId: string;
  targetId: string;
  status: 'ADDED' | 'SKIPPED' | 'FAILED';
  externalId?: string | null;
  message?: string | null;
}
