import { describe, expect, it } from 'vitest';
import { PERSONALITIES } from './studio-tokens';
import {
  botSignature,
  countLabel,
  listLabel,
  showcaseVoice,
  stageSignature,
  tabKeyIndex,
} from './showcase';
import type { PresetDTO } from './types';

const preset = (overrides: Partial<PresetDTO> = {}): PresetDTO => ({
  id: 'preset-1',
  slug: 'synthwave-semanal',
  name: 'Synthwave Semanal',
  description: null,
  category: 'YOUTUBE',
  timezone: 'America/Sao_Paulo',
  formats: ['YOUTUBE_PLAYLIST', 'M3U8'],
  ruleTypes: ['youtube.search'],
  ruleCount: 1,
  targetCount: 2,
  ...overrides,
});

describe('helpers da vitrine', () => {
  it('navega por setas, Home/End e PageUp/PageDown dentro da faixa', () => {
    expect(tabKeyIndex('ArrowRight', 0, 3)).toBe(1);
    expect(tabKeyIndex('ArrowDown', 2, 3)).toBe(0);
    expect(tabKeyIndex('ArrowLeft', 0, 3)).toBe(2);
    expect(tabKeyIndex('ArrowUp', 1, 3)).toBe(0);
    expect(tabKeyIndex('Home', 2, 3)).toBe(0);
    expect(tabKeyIndex('End', 0, 3)).toBe(2);
    expect(tabKeyIndex('PageDown', 0, 6)).toBe(3);
    expect(tabKeyIndex('PageDown', 5, 6)).toBe(5);
    expect(tabKeyIndex('PageUp', 4, 6)).toBe(1);
  });

  it('ignora teclas alheias e posições fora da faixa', () => {
    expect(tabKeyIndex('Enter', 0, 3)).toBeNull();
    expect(tabKeyIndex('ArrowRight', 0, 0)).toBeNull();
    expect(tabKeyIndex('End', 9, 3)).toBeNull();
  });

  it('usa a voz assinada e mantém o fallback determinístico', () => {
    expect(showcaseVoice(preset({ personality: PERSONALITIES.listener }))).toBe(PERSONALITIES.listener.voice);
    expect(showcaseVoice(preset())).toBe(PERSONALITIES.scout.voice);
  });

  it('monta a assinatura origem → regra → saída com rótulos e fallback', () => {
    expect(stageSignature(preset())).toEqual({
      category: 'YouTube',
      rule: 'youtube.search',
      output: 'Playlist do YouTube · M3U8',
    });
    expect(stageSignature(preset({ ruleTypes: [], formats: [] }))).toEqual({
      category: 'YouTube',
      rule: '—',
      output: '—',
    });
  });

  it('resume regras e destinos da ficha com rótulos de formato', () => {
    expect(botSignature([{ type: 'youtube.search' }, { type: 'rss.aggregate' }], [{ kind: 'M3U8' }])).toEqual({
      rule: 'youtube.search, rss.aggregate',
      output: 'M3U8',
    });
    expect(botSignature([], [])).toEqual({ rule: '—', output: '—' });
  });

  it('pluraliza contagens e listas vazias', () => {
    expect(countLabel(0, 'regra', 'regras')).toBe('0 regras');
    expect(countLabel(1, 'regra', 'regras')).toBe('1 regra');
    expect(countLabel(2, 'destino', 'destinos')).toBe('2 destinos');
    expect(listLabel([])).toBe('—');
    expect(listLabel(['a', 'b'])).toBe('a, b');
  });
});
