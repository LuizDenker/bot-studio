import { describe, expect, it } from 'vitest';
import {
  MAX_CATALOG_QUERY_LENGTH,
  applyCatalogFilters,
  normalizeCatalogQuery,
  parseCatalogFilters,
} from './catalog-filters';

describe('filtros do catálogo na URL', () => {
  it('normaliza a busca e descarta valores inválidos', () => {
    const params = new URLSearchParams(
      'q=%20synth%20%20wave%20&type=NOPE&format=NOPE&keep=1',
    );

    expect(parseCatalogFilters(params)).toEqual({
      q: 'synth wave',
      type: '',
      format: '',
    });
  });

  it('rejeita formatos que a API de catálogo não aceita', () => {
    const params = new URLSearchParams('format=SPOTIFY_PLAYLIST');
    expect(parseCatalogFilters(params).format).toBe('');
  });

  it('aceita origem e saída válidas e limita o tamanho da busca', () => {
    const long = `  ${'a'.repeat(MAX_CATALOG_QUERY_LENGTH + 20)}  `;
    const params = new URLSearchParams();
    params.set('q', long);
    params.set('type', 'YOUTUBE');
    params.set('format', 'M3U8');

    expect(parseCatalogFilters(params)).toEqual({
      q: 'a'.repeat(MAX_CATALOG_QUERY_LENGTH),
      type: 'YOUTUBE',
      format: 'M3U8',
    });
    expect(normalizeCatalogQuery('   ')).toBe('');
  });

  it('aplica um patch preservando parâmetros de outras features', () => {
    const current = new URLSearchParams('keep=1&q=velho&type=YOUTUBE');

    const next = applyCatalogFilters(current, { q: 'nova busca', format: 'M3U8' });

    expect(Object.fromEntries(next)).toEqual({
      keep: '1',
      q: 'nova busca',
      type: 'YOUTUBE',
      format: 'M3U8',
    });
    expect(current.get('q')).toBe('velho');
  });

  it('remove as chaves quando os filtros são limpos', () => {
    const current = new URLSearchParams('q=velho&type=RSS&format=OPML&keep=1');

    const next = applyCatalogFilters(current, { q: '', type: '', format: '' });

    expect(next.toString()).toBe('keep=1');
  });
});
