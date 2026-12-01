import type { BotDTO, PresetDTO } from './types';
import { CATEGORY_LABELS, FORMAT_LABELS } from './types';

export type CommandKind = 'page' | 'bot' | 'preset';

export interface CommandEntry {
  id: string;
  kind: CommandKind;
  title: string;
  subtitle: string;
  href: string;
  keywords: string;
}

export interface CommandGroup {
  kind: CommandKind;
  label: string;
  entries: CommandEntry[];
}

export interface HighlightPart {
  text: string;
  match: boolean;
}

/** Ordem editorial dos grupos na paleta. */
export const COMMAND_KIND_ORDER: readonly CommandKind[] = ['page', 'bot', 'preset'];

/** Grupos visíveis, na ordem em que a busca os empilha. */
export const COMMAND_KIND_LABELS: Readonly<Record<CommandKind, string>> = {
  page: 'Páginas',
  bot: 'Meus bots',
  preset: 'Modelos',
};

/** Atalhos estáticos que não dependem de sessão nem de dados remotos. */
export const COMMAND_PAGES: readonly CommandEntry[] = [
  {
    id: 'page-catalog',
    kind: 'page',
    title: 'Catálogo',
    subtitle: 'Modelos de curadoria e vitrine',
    href: '/',
    keywords: 'catálogo modelos presets vitrine início home',
  },
  {
    id: 'page-bots',
    kind: 'page',
    title: 'Meus bots',
    subtitle: 'Registros, regras e execuções',
    href: '/bots',
    keywords: 'bots registros estúdio studio execuções',
  },
  {
    id: 'page-connections',
    kind: 'page',
    title: 'Conexões',
    subtitle: 'Contas YouTube e Spotify',
    href: '/connections',
    keywords: 'contas oauth youtube spotify conexão',
  },
];

/** Minúsculas e sem acentos, preservando a contagem de caracteres do texto original. */
function fold(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/** Normaliza para busca: sem acentos, sem espaços duplicados e sem pontas. */
export function normalizeCommandText(value: string): string {
  return fold(value).replace(/\s+/g, ' ').trim();
}

/** Converte bots e presets da API em entradas navegáveis da paleta. */
export function toCommandEntries({
  bots,
  presets,
}: {
  bots: readonly BotDTO[];
  presets: readonly PresetDTO[];
}): CommandEntry[] {
  const botEntries = bots.map<CommandEntry>((bot) => ({
    id: `bot-${bot.id}`,
    kind: 'bot',
    title: bot.name,
    subtitle: `${bot.enabled ? 'Ativo' : 'Pausado'} · ${bot.timezone}`,
    href: `/bots/${bot.id}`,
    keywords: [bot.description ?? '', bot.timezone, bot.enabled ? 'ativo' : 'pausado'].join(' '),
  }));

  const presetEntries = presets.map<CommandEntry>((preset) => ({
    id: `preset-${preset.id}`,
    kind: 'preset',
    title: preset.name,
    subtitle: `${CATEGORY_LABELS[preset.category]} · ${
      preset.formats.map((format) => FORMAT_LABELS[format]).join(' · ') || 'sem saída'
    }`,
    href: `/?q=${encodeURIComponent(preset.name)}`,
    keywords: [
      preset.description ?? '',
      preset.category,
      ...preset.formats.map((format) => FORMAT_LABELS[format]),
      ...preset.ruleTypes,
    ].join(' '),
  }));

  return [...COMMAND_PAGES, ...botEntries, ...presetEntries];
}

function scoreEntry(entry: CommandEntry, query: string, tokens: readonly string[]): number | null {
  if (tokens.length === 0) return 0;

  const title = normalizeCommandText(entry.title);
  const subtitle = normalizeCommandText(entry.subtitle);
  const haystack = `${title} ${subtitle} ${normalizeCommandText(entry.keywords)}`;

  if (!tokens.every((token) => haystack.includes(token))) return null;

  let score = 0;
  if (title === query) score += 120;
  else if (title.startsWith(query)) score += 90;
  else if (title.includes(query)) score += 60;

  for (const token of tokens) {
    if (title.startsWith(token)) score += 30;
    else if (title.includes(token)) score += 22;
    else if (subtitle.includes(token)) score += 12;
    else score += 4;
  }

  return score + Math.max(0, 12 - title.length / 4);
}

/**
 * Ordena por relevância sem perder a ordem editorial em empates. Consulta vazia
 * devolve o início da lista (páginas → bots → modelos).
 */
export function rankCommands(
  entries: readonly CommandEntry[],
  query: string,
  limit = 14,
): CommandEntry[] {
  const normalized = normalizeCommandText(query);
  const tokens = normalized.split(' ').filter(Boolean);

  if (tokens.length === 0) return entries.slice(0, limit);

  return entries
    .map((entry, index) => ({ entry, index, score: scoreEntry(entry, normalized, tokens) }))
    .filter((item): item is { entry: CommandEntry; index: number; score: number } => item.score !== null)
    .sort((left, right) => right.score - left.score || left.index - right.index)
    .slice(0, limit)
    .map((item) => item.entry);
}

/** Agrupa mantendo a ordem relativa que a busca escolheu. */
export function groupCommands(entries: readonly CommandEntry[]): CommandGroup[] {
  return COMMAND_KIND_ORDER.map((kind) => ({
    kind,
    label: COMMAND_KIND_LABELS[kind],
    entries: entries.filter((entry) => entry.kind === kind),
  })).filter((group) => group.entries.length > 0);
}

/** Destaca os trechos do texto que casam com a consulta (sem acento/caixa). */
export function highlightParts(text: string, query: string): HighlightPart[] {
  const normalized = normalizeCommandText(query);
  const tokens = [...new Set(normalized.split(' ').filter((token) => token.length >= 2))];
  if (tokens.length === 0) return [{ text, match: false }];

  const folded = fold(text);
  // `fold` pode mudar o comprimento (ex.: ß → ss); nesse caso não recortamos.
  if (folded.length !== text.length) return [{ text, match: false }];

  const ranges: Array<[number, number]> = [];
  for (const token of tokens) {
    let from = 0;
    while (from < folded.length) {
      const at = folded.indexOf(token, from);
      if (at === -1) break;
      ranges.push([at, at + token.length]);
      from = at + token.length;
    }
  }
  if (ranges.length === 0) return [{ text, match: false }];

  ranges.sort((left, right) => left[0] - right[0]);
  const merged: Array<[number, number]> = [];
  for (const range of ranges) {
    const last = merged[merged.length - 1];
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
    else merged.push([range[0], range[1]]);
  }

  const parts: HighlightPart[] = [];
  let cursor = 0;
  for (const [start, end] of merged) {
    if (start > cursor) parts.push({ text: text.slice(cursor, start), match: false });
    parts.push({ text: text.slice(start, end), match: true });
    cursor = end;
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor), match: false });
  return parts;
}
