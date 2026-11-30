import type { CatalogFormat } from '@bothub/shared';
import { CATALOG_FORMAT_FILTERS } from './types';

export type CategoryFilter = '' | 'YOUTUBE' | 'PODCAST' | 'RSS';
export type FormatFilter = '' | CatalogFormat;

export interface CatalogFilters {
  q: string;
  type: CategoryFilter;
  format: FormatFilter;
}

export const MAX_CATALOG_QUERY_LENGTH = 120;

const CATEGORIES = new Set<CategoryFilter>(['YOUTUBE', 'PODCAST', 'RSS']);
const FORMATS = new Set<string>(CATALOG_FORMAT_FILTERS);

/** A URL é a fonte da verdade; valores de busca são normalizados antes da API. */
export function normalizeCatalogQuery(value: string): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, MAX_CATALOG_QUERY_LENGTH);
}

export function normalizeCategory(value: string): CategoryFilter {
  return CATEGORIES.has(value as CategoryFilter) ? (value as CategoryFilter) : '';
}

export function normalizeFormat(value: string): FormatFilter {
  return FORMATS.has(value) ? (value as FormatFilter) : '';
}

interface QueryParams {
  get(name: string): string | null;
}

export function parseCatalogFilters(params: QueryParams): CatalogFilters {
  return {
    q: normalizeCatalogQuery(params.get('q') ?? ''),
    type: normalizeCategory(params.get('type') ?? ''),
    format: normalizeFormat(params.get('format') ?? ''),
  };
}

/**
 * Aplica apenas as chaves enviadas, preservando parâmetros alheios ao catálogo.
 * Valores vazios removem a chave para manter a URL limpa e compartilhável.
 */
export function applyCatalogFilters(
  current: URLSearchParams,
  patch: Partial<CatalogFilters>,
): URLSearchParams {
  const next = new URLSearchParams(current.toString());

  if ('q' in patch) {
    const q = normalizeCatalogQuery(patch.q ?? '');
    if (q) next.set('q', q);
    else next.delete('q');
  }
  if ('type' in patch) {
    const type = normalizeCategory(patch.type ?? '');
    if (type) next.set('type', type);
    else next.delete('type');
  }
  if ('format' in patch) {
    const format = normalizeFormat(patch.format ?? '');
    if (format) next.set('format', format);
    else next.delete('format');
  }

  return next;
}
