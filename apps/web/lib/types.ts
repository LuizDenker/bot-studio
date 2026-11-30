import { CATALOG_FORMATS } from '@bothub/shared';
import type {
  CatalogFormat,
  RunStats,
  RunStatus,
  RuleTrigger,
  RunEventTone,
  SpherePersonality,
  TargetKind,
  TriggerType,
} from '@bothub/shared';

export interface BotDTO {
  id: string;
  name: string;
  description: string | null;
  enabled: boolean;
  timezone: string;
  createdAt: string;
  updatedAt: string;
}

export interface RuleDTO {
  id: string;
  botId: string;
  type: string;
  config: Record<string, unknown>;
  trigger: RuleTrigger;
  enabled: boolean;
  lastRunAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TargetDTO {
  id: string;
  botId: string;
  kind: TargetKind;
  name: string;
  config: Record<string, unknown>;
  accountId: string | null;
  createdAt: string;
}

export interface RunDTO {
  id: string;
  botId: string;
  ruleId: string | null;
  status: RunStatus;
  trigger: TriggerType;
  startedAt: string;
  finishedAt: string | null;
  stats: RunStats;
  error: string | null;
}

export interface RunEventDTO {
  id: string;
  botId: string;
  runId: string | null;
  ruleId: string | null;
  kind: string;
  tone: RunEventTone;
  message: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface SubscriptionDTO {
  id: string;
  botId: string;
  token: string;
  format: TargetKind;
  revoked: boolean;
  createdAt: string;
}

export interface ConnectionDTO {
  provider: string;
  scopes: string[];
  connectedAt: string;
  expiresAt: string | null;
}

export interface PresetDTO {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  category: 'YOUTUBE' | 'PODCAST' | 'RSS';
  timezone: string;
  /** Elenco definido no domínio; ausente em APIs antigas, com fallback no avatar. */
  personality?: SpherePersonality;
  formats: TargetKind[];
  ruleTypes: string[];
  ruleCount: number;
  targetCount: number;
}

export const FORMAT_LABELS: Record<TargetKind, string> = {
  YOUTUBE_PLAYLIST: 'Playlist do YouTube',
  SPOTIFY_PLAYLIST: 'Playlist do Spotify',
  M3U: 'M3U',
  M3U8: 'M3U8',
  XSPF: 'XSPF',
  RSS_FEED: 'RSS',
  OPML: 'OPML',
};

/** Filtros de saída aceitos pela API; `FORMAT_LABELS` cobre todos os formatos de destino. */
export const CATALOG_FORMAT_FILTERS: readonly CatalogFormat[] = CATALOG_FORMATS;

export const CATEGORY_LABELS: Record<PresetDTO['category'], string> = {
  YOUTUBE: 'YouTube',
  PODCAST: 'Podcast',
  RSS: 'RSS',
};

export const STATUS_LABELS: Record<RunStatus, string> = {
  QUEUED: 'Na fila',
  RUNNING: 'Executando',
  SUCCEEDED: 'Concluído',
  PARTIAL: 'Parcial',
  FAILED: 'Falhou',
  LOCKED: 'Travado',
  DISABLED: 'Desativado',
  QUOTA_PAUSED: 'Cota pausada',
};
