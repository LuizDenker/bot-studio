export type ProviderId =
  | 'YOUTUBE'
  | 'YOUTUBE_MUSIC'
  | 'ITUNES'
  | 'PODCAST_INDEX'
  | 'RSS'
  | 'SPOTIFY';

export type TargetKind =
  | 'YOUTUBE_PLAYLIST'
  | 'SPOTIFY_PLAYLIST'
  | 'M3U'
  | 'M3U8'
  | 'XSPF'
  | 'RSS_FEED'
  | 'OPML';

export type RunStatus =
  | 'QUEUED'
  | 'RUNNING'
  | 'SUCCEEDED'
  | 'PARTIAL'
  | 'FAILED'
  | 'LOCKED'
  | 'DISABLED'
  | 'QUOTA_PAUSED';

export { CATALOG_FORMATS } from './catalog';
export type { CatalogFormat } from './catalog';

export { RUN_EVENT_KINDS, RUN_EVENT_TONES } from './events';
export type { RunEventKind, RunEventTone } from './events';

export type TriggerType = 'CRON' | 'MANUAL' | 'WEBHOOK';

export interface CanonicalItem {
  fingerprint: string;
  provider: ProviderId;
  externalId?: string;
  type: 'TRACK' | 'VIDEO' | 'EPISODE';
  title: string;
  url: string;
  durationSec?: number;
  publishedAt?: Date;
  payload?: Record<string, unknown>;
}

export interface RuleTrigger {
  type: TriggerType;
  cron?: string;
  tz?: string;
}

export interface RuleDefinition<TParams = Record<string, unknown>> {
  type: string;
  trigger: RuleTrigger;
  params: TParams;
}

export interface RunStats {
  found: number;
  added: number;
  skipped: number;
  failed: number;
  quotaUsed: number;
}

export { ruleInputSchema, triggerSchema, RULE_TYPES } from './rules';
export type { RuleInput, RuleType } from './rules';

export {
  PERSONALITIES,
  SPHERE_PALETTE_IDS,
  SPHERE_PALETTE_LABELS,
  SPHERE_PALETTES,
  SPHERE_PERSONALITIES,
  resolveSpherePersonality,
} from './studio';
export type {
  SphereAccessory,
  SphereEyeStyle,
  SphereFace,
  SphereMouthStyle,
  SpherePalette,
  SpherePaletteId,
  SpherePersonality,
} from './studio';
