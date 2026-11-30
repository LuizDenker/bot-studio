import { SUBSCRIPTION_FORMATS } from '@bothub/formats';
import { RULE_TYPES, ruleInputSchema } from '@bothub/shared';
import { describe, expect, it } from 'vitest';
import {
  applyPresetValues,
  BOT_PRESETS,
  buildPresetRule,
  findBotPreset,
  missingPresetFields,
} from './bot-presets';

const SAMPLE_VALUES: Record<string, string> = {
  query: 'synthwave new release',
  feedUrl: 'https://exemplo.com/feed.xml',
  channelId: 'UCexample12345',
};

describe('BOT_PRESETS', () => {
  it('oferece os três modelos pedidos com ids únicos', () => {
    expect(BOT_PRESETS.map((preset) => preset.id)).toEqual([
      'radar-lancamentos',
      'digest-podcasts',
      'espelho-playlist',
    ]);
    expect(new Set(BOT_PRESETS.map((preset) => preset.id)).size).toBe(BOT_PRESETS.length);
    expect(BOT_PRESETS.map((preset) => preset.title)).toEqual([
      'Radar de Lançamentos',
      'Digest de Podcasts',
      'Espelho para Playlist',
    ]);
  });

  it('usa exclusivamente tipos de regra e formatos suportados pela API', () => {
    for (const preset of BOT_PRESETS) {
      expect(RULE_TYPES).toContain(preset.rule.type);
      expect(preset.description.length).toBeGreaterThan(0);
      for (const format of preset.formats) {
        expect(SUBSCRIPTION_FORMATS).toContain(format);
      }
      expect(preset.requiredFields.length).toBeGreaterThan(0);
    }
  });

  it('encontra um modelo pelo id', () => {
    expect(findBotPreset('digest-podcasts')?.rule.type).toBe('podcast.watch');
    expect(findBotPreset('inexistente')).toBeUndefined();
    expect(findBotPreset(null)).toBeUndefined();
  });

  it('começa com os campos obrigatórios pendentes', () => {
    for (const preset of BOT_PRESETS) {
      expect(missingPresetFields(preset, preset.rule)).toEqual(preset.requiredFields);
      expect(ruleInputSchema.safeParse(preset.rule).success).toBe(false);
    }
  });

  it('aplica os valores no JSON da regra exatamente como o rule-editor serializa', () => {
    for (const preset of BOT_PRESETS) {
      const editorText = JSON.stringify(applyPresetValues(preset, SAMPLE_VALUES), null, 2);
      const parsed = ruleInputSchema.safeParse(JSON.parse(editorText));

      expect(parsed.success, `${preset.id}: ${JSON.stringify(parsed.error?.issues)}`).toBe(true);
      if (parsed.success) {
        expect(parsed.data.trigger).toEqual(preset.rule.trigger);
        expect(missingPresetFields(preset, parsed.data)).toEqual([]);
      }
    }
  });

  it('gera uma regra válida para criação do bot via buildPresetRule', () => {
    const radar = buildPresetRule(BOT_PRESETS[0]!, SAMPLE_VALUES);
    expect(radar).toMatchObject({
      type: 'youtube.search',
      params: { query: SAMPLE_VALUES.query, publishedAfter: 'P7D', maxResults: 25 },
    });

    const digest = buildPresetRule(BOT_PRESETS[1]!, SAMPLE_VALUES);
    expect(digest).toMatchObject({
      type: 'podcast.watch',
      params: { feedUrl: SAMPLE_VALUES.feedUrl, maxPerRun: 10 },
    });

    const espelho = buildPresetRule(BOT_PRESETS[2]!, SAMPLE_VALUES);
    expect(espelho).toMatchObject({
      type: 'youtube.channel',
      params: { channelId: SAMPLE_VALUES.channelId, source: 'feed' },
    });
  });

  it('recusa a criação enquanto um campo obrigatório estiver vazio', () => {
    for (const preset of BOT_PRESETS) {
      expect(() => buildPresetRule(preset, {})).toThrow(/Regra do modelo inválida/);
    }
  });

  it('reporta somente os campos ainda não preenchidos', () => {
    const preset = BOT_PRESETS[2]!;
    const filled = applyPresetValues(preset, { channelId: SAMPLE_VALUES.channelId ?? '' });
    expect(missingPresetFields(preset, filled)).toEqual([]);

    const halfFilled = applyPresetValues(preset, { channelId: '   ' });
    expect(missingPresetFields(preset, halfFilled)).toEqual(preset.requiredFields);
  });
});
