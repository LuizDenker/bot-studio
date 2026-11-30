import type { SubscriptionFormat } from '@bothub/formats';
import {
  PERSONALITIES,
  ruleInputSchema,
  type RuleInput,
  type SpherePersonality,
} from '@bothub/shared';

/** Categorias visuais do catálogo da UI (independentes das categorias do catálogo da API). */
export type BotPresetCategory = 'MUSIC' | 'PODCAST' | 'SYNC';

export const BOT_PRESET_CATEGORY_LABELS: Record<BotPresetCategory, string> = {
  MUSIC: 'Música',
  PODCAST: 'Podcast',
  SYNC: 'Sincronização e exportação',
};

/** Campo que o usuário precisa preencher antes de salvar a regra gerada pelo modelo. */
export interface BotPresetField {
  key: string;
  label: string;
  /** Caminho no JSON da regra, no mesmo formato usado pelo rule-editor. */
  path: string[];
  placeholder?: string;
}

export interface BotPreset {
  id: string;
  title: string;
  category: BotPresetCategory;
  description: string;
  /** Escolha autoral de elenco, compartilhada com o catálogo da API. */
  personality: SpherePersonality;
  /** Configuração inicial já compatível com `ruleInputSchema` e com o rule-editor. */
  rule: RuleInput;
  requiredFields: BotPresetField[];
  /** Formatos de saída sugeridos; todos vêm de `SUBSCRIPTION_FORMATS`. */
  formats: SubscriptionFormat[];
}

/**
 * Modelos prontos para criação rápida. Só usam tipos de regra e formatos já
 * aceitos pela API/core; os campos obrigatórios começam vazios de propósito.
 */
export const BOT_PRESETS: BotPreset[] = [
  {
    id: 'radar-lancamentos',
    title: 'Radar de Lançamentos',
    category: 'MUSIC',
    description: 'Descobre vídeos novos por termo e monta uma seleção semanal.',
    personality: PERSONALITIES.scout,
    rule: {
      type: 'youtube.search',
      trigger: { type: 'CRON', cron: '0 9 * * 5', tz: 'America/Sao_Paulo' },
      params: {
        query: '',
        publishedAfter: 'P7D',
        regionCode: 'BR',
        order: 'date',
        maxResults: 25,
        filters: {
          minDurationSec: 120,
          excludeTerms: ['cover', 'react'],
          allowShorts: false,
        },
      },
    },
    requiredFields: [
      {
        key: 'query',
        label: 'Termo de busca',
        path: ['params', 'query'],
        placeholder: 'synthwave new release',
      },
    ],
    formats: ['M3U8', 'RSS_FEED'],
  },
  {
    id: 'digest-podcasts',
    title: 'Digest de Podcasts',
    category: 'PODCAST',
    description: 'Monitora um feed RSS e reúne os episódios novos em um digest.',
    personality: PERSONALITIES.listener,
    rule: {
      type: 'podcast.watch',
      trigger: { type: 'CRON', cron: '0 */6 * * *', tz: 'UTC' },
      params: {
        feedUrl: '',
        since: 'lastRun',
        maxPerRun: 10,
        filters: { minDurationSec: 300, requireEnclosure: true },
      },
    },
    requiredFields: [
      {
        key: 'feedUrl',
        label: 'URL do feed',
        path: ['params', 'feedUrl'],
        placeholder: 'https://exemplo.com/feed.xml',
      },
    ],
    formats: ['RSS_FEED', 'OPML'],
  },
  {
    id: 'espelho-playlist',
    title: 'Espelho para Playlist',
    category: 'SYNC',
    description: 'Acompanha um canal do YouTube e espelha os vídeos em playlist ou arquivo.',
    personality: PERSONALITIES.archivist,
    rule: {
      type: 'youtube.channel',
      trigger: { type: 'CRON', cron: '0 9 * * 1', tz: 'America/Sao_Paulo' },
      params: {
        channelId: '',
        source: 'feed',
        maxResults: 25,
        enrichDurations: false,
        filters: { minDurationSec: 120, excludeTerms: [], allowShorts: true },
      },
    },
    requiredFields: [
      {
        key: 'channelId',
        label: 'Channel ID do YouTube',
        path: ['params', 'channelId'],
        placeholder: 'UCexample12345',
      },
    ],
    formats: ['M3U8', 'XSPF'],
  },
];

export function findBotPreset(id: string | null | undefined): BotPreset | undefined {
  return BOT_PRESETS.find((preset) => preset.id === id);
}

function readPath(value: unknown, path: string[]): unknown {
  return path.reduce<unknown>(
    (current, key) =>
      current && typeof current === 'object' ? (current as Record<string, unknown>)[key] : undefined,
    value,
  );
}

function writePath(target: Record<string, unknown>, path: string[], value: string): void {
  let cursor = target;
  for (const key of path.slice(0, -1)) {
    const child = cursor[key];
    if (!child || typeof child !== 'object' || Array.isArray(child)) cursor[key] = {};
    cursor = cursor[key] as Record<string, unknown>;
  }
  cursor[path[path.length - 1]!] = value.trim();
}

/** Aplica os valores digitados nos campos obrigatórios sem perder o restante da regra. */
export function applyPresetValues(
  preset: BotPreset,
  values: Record<string, string>,
): RuleInput {
  const clone = JSON.parse(JSON.stringify(preset.rule)) as Record<string, unknown>;
  for (const field of preset.requiredFields) {
    const value = values[field.key];
    if (typeof value === 'string') writePath(clone, field.path, value);
  }
  return clone as unknown as RuleInput;
}

/** Campos ainda vazios — usado pelo editor para indicar o que falta preencher. */
export function missingPresetFields(
  preset: BotPreset,
  rule: RuleInput | Record<string, unknown>,
): BotPresetField[] {
  return preset.requiredFields.filter((field) => {
    const value = readPath(rule, field.path);
    return typeof value !== 'string' || value.trim().length === 0;
  });
}

/** Gera a regra final validada com o mesmo schema usado pela API e pelo rule-editor. */
export function buildPresetRule(preset: BotPreset, values: Record<string, string>): RuleInput {
  const result = ruleInputSchema.safeParse(applyPresetValues(preset, values));
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'raiz'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Regra do modelo inválida (${details})`);
  }
  return result.data;
}
