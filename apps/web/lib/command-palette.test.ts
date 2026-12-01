import { describe, expect, it } from 'vitest';
import {
  COMMAND_PAGES,
  groupCommands,
  highlightParts,
  normalizeCommandText,
  rankCommands,
  toCommandEntries,
} from './command-palette';
import type { BotDTO, PresetDTO } from './types';

const bot = (overrides: Partial<BotDTO> = {}): BotDTO => ({
  id: 'bot-1',
  name: 'Synthwave Semanal',
  description: null,
  enabled: true,
  timezone: 'America/Sao_Paulo',
  createdAt: '2026-11-01T12:00:00.000Z',
  updatedAt: '2026-11-30T12:00:00.000Z',
  ...overrides,
});

const preset = (overrides: Partial<PresetDTO> = {}): PresetDTO => ({
  id: 'preset-1',
  slug: 'digest-de-podcasts',
  name: 'Digest de Podcasts',
  description: 'Episódios novos toda manhã.',
  category: 'PODCAST',
  timezone: 'America/Sao_Paulo',
  formats: ['M3U8', 'XSPF'],
  ruleTypes: ['rss.feed'],
  ruleCount: 1,
  targetCount: 2,
  ...overrides,
});

describe('paleta de comandos', () => {
  it('normaliza caixa, acentos e espaços', () => {
    expect(normalizeCommandText('  Café   À Noite ')).toBe('cafe a noite');
    expect(normalizeCommandText('Conexões')).toBe('conexoes');
    expect(normalizeCommandText('')).toBe('');
  });

  it('converte bots, modelos e páginas em destinos navegáveis', () => {
    const entries = toCommandEntries({ bots: [bot()], presets: [preset()] });
    expect(entries.slice(0, COMMAND_PAGES.length).every((entry) => entry.kind === 'page')).toBe(
      true,
    );

    const botEntry = entries.find((entry) => entry.kind === 'bot');
    expect(botEntry).toMatchObject({
      title: 'Synthwave Semanal',
      subtitle: 'Ativo · America/Sao_Paulo',
      href: '/bots/bot-1',
    });

    const presetEntry = entries.find((entry) => entry.kind === 'preset');
    expect(presetEntry).toMatchObject({
      subtitle: 'Podcast · M3U8 · XSPF',
      href: '/?q=Digest%20de%20Podcasts',
    });
  });

  it('ordena por relevância e ignora entradas sem casamento', () => {
    const entries = toCommandEntries({
      bots: [bot({ id: 'bot-2', name: 'Rádio Café', description: 'synthwave no nome' })],
      presets: [preset({ name: 'Synthwave Semanal' })],
    });
    const ranked = rankCommands(entries, 'synth');
    expect(ranked.map((entry) => entry.title)).toEqual(['Synthwave Semanal', 'Rádio Café']);
    expect(rankCommands(entries, 'inexistente')).toEqual([]);
  });

  it('busca por acentos e múltiplos termos', () => {
    const entries = toCommandEntries({ bots: [], presets: [preset()] });
    expect(rankCommands(entries, 'digest podcast')[0]?.title).toBe('Digest de Podcasts');
    expect(rankCommands(entries, 'episodios')[0]?.title).toBe('Digest de Podcasts');
  });

  it('devolve o início da lista quando a consulta está vazia', () => {
    const entries = toCommandEntries({ bots: [bot()], presets: [preset()] });
    expect(rankCommands(entries, '', 2)).toHaveLength(2);
    expect(rankCommands(entries, '   ', 2)).toHaveLength(2);
  });

  it('agrupa páginas, bots e modelos na ordem editorial', () => {
    const entries = toCommandEntries({ bots: [bot()], presets: [preset()] });
    const groups = groupCommands(entries);
    expect(groups.map((group) => group.kind)).toEqual(['page', 'bot', 'preset']);
    expect(groupCommands([])).toEqual([]);
  });

  it('destaca os trechos encontrados sem perder o texto original', () => {
    expect(highlightParts('Synthwave Semanal', 'syn')).toEqual([
      { text: 'Syn', match: true },
      { text: 'thwave Semanal', match: false },
    ]);
    expect(highlightParts('Café da Manhã', 'cafe')).toEqual([
      { text: 'Café', match: true },
      { text: ' da Manhã', match: false },
    ]);
    expect(highlightParts('Digest de Podcasts', 'digest podcast')).toEqual([
      { text: 'Digest', match: true },
      { text: ' de ', match: false },
      { text: 'Podcast', match: true },
      { text: 's', match: false },
    ]);
    expect(highlightParts('Sem consulta', '')).toEqual([{ text: 'Sem consulta', match: false }]);
  });
});
