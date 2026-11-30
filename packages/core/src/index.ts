export { fingerprint, itemFingerprint, normalizeUrl } from './fingerprint';

export {
  DomainError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from './errors';

export { parseRuleInput, ruleInputSchema, splitRuleInput } from './rules';
export type { RuleInput } from './rules';

export { findPreset, listPresets, presets } from './presets';
export type {
  PresetCategory,
  PresetDefinition,
  PresetFilter,
  PresetRule,
  PresetTarget,
} from './presets';

export {
  asDiscoveryProvider,
  DEFAULT_LOCK_TTL_MS,
  MemoryLockStore,
  MemoryQuotaBudget,
  QuotaExceededError,
  runRule,
} from './engine';
export type {
  DiscoveryProvider,
  EngineDeps,
  EngineRepositories,
  LockHandle,
  LockStore,
  QuotaBudget,
  QuotaDecision,
  RunRuleInput,
  RunRuleResult,
} from './engine';

export {
  DEFAULT_PENDING_STALE_MS,
  reconcilePendingOccurrences,
} from './reconciliation';
export type {
  ReconciliationDeps,
  ReconciliationResult,
} from './reconciliation';

export {
  BotService,
  RunService,
  SubscriptionService,
  emptyStats,
} from './services';
export type {
  BotPreset,
  BotServiceDeps,
  RunServiceDeps,
  SubscriptionServiceDeps,
} from './services';

export type { AddResult, TargetAdapter } from './adapters';
export type { DiscoveryContext, Provider } from './providers';
export type {
  BotPatch,
  BotRecord,
  ItemRecord,
  NewBot,
  NewItem,
  NewOccurrence,
  NewRule,
  NewRun,
  NewRunEvent,
  NewRunOutbox,
  NewTarget,
  OccurrenceRecord,
  OccurrenceStatus,
  EventCursor,
  EventPage,
  RunOutboxRecord,
  RunPage,
  RuleRecord,
  RunEventRecord,
  RunRecord,
  NewSubscription,
  SubscriptionRecord,
  TargetPatch,
  TargetRecord,
  RulePatch,
  UserRecord,
} from './models';
export type {
  BotRepository,
  ItemRepository,
  OccurrenceRepository,
  RepositoryBundle,
  RunEventRepository,
  RunOutboxRepository,
  RunRepository,
  RuleRepository,
  SubscriptionRepository,
  TargetRepository,
  UserRepository,
} from './repositories';
export type {
  CanonicalItem,
  ProviderId,
  RuleDefinition,
  RuleTrigger,
  RunEventKind,
  RunEventTone,
  RunStats,
  RunStatus,
  TargetKind,
  TriggerType,
} from '@bothub/shared';
