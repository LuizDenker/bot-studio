import { PERSONALITIES, type SpherePersonality, type TargetKind } from '@bothub/shared';
import type { BotPreset } from './services';

export type PresetCategory = 'YOUTUBE' | 'PODCAST' | 'RSS';

export interface PresetRule {
  id: string;
  input: unknown;
}

export interface PresetTarget {
  id: string;
  kind: TargetKind;
  name: string;
  config: Record<string, unknown>;
}

export interface PresetDefinition extends BotPreset {
  id: string;
  slug: string;
  category: PresetCategory;
  /** Escolha autoral de elenco: viaja no catálogo e chega ao avatar sem adivinhação. */
  personality: SpherePersonality;
  rules: PresetRule[];
  targets: PresetTarget[];
  subscription: { id: string; token: string; format: TargetKind };
}

/** Catálogo público de presets. Também é a fonte do seed idempotente. */
export const presets: PresetDefinition[] = [
  {
    id: 'preset_synthwave_semanal',
    slug: 'synthwave-semanal',
    name: 'Synthwave Semanal',
    description: 'Lançamentos de synthwave toda sexta-feira',
    category: 'YOUTUBE',
    timezone: 'America/Sao_Paulo',
    personality: PERSONALITIES.scout,
    rules: [
      {
        id: 'rule_synthwave_weekly',
        input: {
          type: 'youtube.search',
          trigger: { type: 'CRON', cron: '0 9 * * 5', tz: 'America/Sao_Paulo' },
          params: {
            query: 'synthwave new release',
            publishedAfter: 'P7D',
            regionCode: 'BR',
            order: 'date',
            maxResults: 25,
            filters: { minDurationSec: 120, excludeTerms: ['cover', 'react'], allowShorts: false },
          },
        },
      },
    ],
    targets: [
      {
        id: 'target_synthwave_yt',
        kind: 'YOUTUBE_PLAYLIST',
        name: 'Playlist do YouTube',
        config: { title: 'Synthwave Semanal', privacyStatus: 'private' },
      },
      {
        id: 'target_synthwave_m3u8',
        kind: 'M3U8',
        name: 'Arquivo M3U8',
        config: { fileName: 'synthwave.m3u8' },
      },
    ],
    subscription: {
      id: 'sub_synthwave',
      token: 'demo-synthwave-token',
      format: 'RSS_FEED',
    },
  },
  {
    id: 'preset_podcast_tech_diario',
    slug: 'podcast-tech-diario',
    name: 'Podcast Tech Diário',
    description: 'Novos episódios de podcasts de tecnologia',
    category: 'PODCAST',
    timezone: 'America/Sao_Paulo',
    personality: PERSONALITIES.listener,
    rules: [
      {
        id: 'rule_podcast_tech_watch',
        input: {
          type: 'podcast.watch',
          trigger: { type: 'CRON', cron: '0 */6 * * *', tz: 'UTC' },
          params: {
            feedUrl: 'https://example.com/feeds/tech.xml',
            since: 'lastRun',
            maxPerRun: 10,
            filters: { minDurationSec: 300, requireEnclosure: true },
          },
        },
      },
    ],
    targets: [
      {
        id: 'target_podcast_tech_rss',
        kind: 'RSS_FEED',
        name: 'Feed RSS gerado',
        config: { slug: 'podcast-tech' },
      },
      {
        id: 'target_podcast_tech_opml',
        kind: 'OPML',
        name: 'Assinaturas OPML',
        config: { fileName: 'podcasts.opml' },
      },
    ],
    subscription: {
      id: 'sub_podcast_tech',
      token: 'demo-podcast-tech-token',
      format: 'OPML',
    },
  },
  {
    id: 'preset_agregador_rss',
    slug: 'agregador-rss',
    name: 'Agregador RSS',
    description: 'Agrega episódios de vários feeds em uma única saída',
    category: 'RSS',
    timezone: 'UTC',
    personality: PERSONALITIES.archivist,
    rules: [
      {
        id: 'rule_rss_aggregate',
        input: {
          type: 'rss.aggregate',
          trigger: { type: 'CRON', cron: '*/30 * * * *', tz: 'UTC' },
          params: { feeds: ['https://example.com/feed.xml'], maxPerFeed: 10 },
        },
      },
    ],
    targets: [
      {
        id: 'target_rss_xspf',
        kind: 'XSPF',
        name: 'Playlist XSPF',
        config: { fileName: 'agregador.xspf' },
      },
      {
        id: 'target_rss_m3u',
        kind: 'M3U',
        name: 'Playlist M3U',
        config: { fileName: 'agregador.m3u' },
      },
    ],
    subscription: {
      id: 'sub_agregador_rss',
      token: 'demo-agregador-token',
      format: 'M3U8',
    },
  },
];

export interface PresetFilter {
  q?: string;
  type?: string;
  format?: string;
}

/** Busca por nome/descrição e filtros de categoria e formato de saída. */
export function listPresets(filter: PresetFilter = {}): PresetDefinition[] {
  const query = filter.q?.trim().toLowerCase();
  return presets.filter((preset) => {
    if (query) {
      const haystack = `${preset.name} ${preset.description ?? ''}`.toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    if (filter.type && preset.category !== filter.type) return false;
    if (
      filter.format &&
      !preset.targets.some((target) => target.kind === filter.format)
    ) {
      return false;
    }
    return true;
  });
}

export function findPreset(slug: string): PresetDefinition | undefined {
  return presets.find((preset) => preset.slug === slug);
}
