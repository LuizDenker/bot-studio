import { describe, expect, it } from 'vitest';
import { parseRuleInput, ValidationError } from '../src';

const synthwaveRule = {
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
};

describe('parseRuleInput', () => {
  it('aceita a regra de synthwave com defaults aplicados', () => {
    const parsed = parseRuleInput(synthwaveRule);

    expect(parsed.type).toBe('youtube.search');
    expect(parsed.trigger.cron).toBe('0 9 * * 5');
    if (parsed.type === 'youtube.search') {
      expect(parsed.params.maxResults).toBe(25);
      expect(parsed.params.filters.excludeTerms).toEqual(['cover', 'react']);
      expect(parsed.params.filters.allowShorts).toBe(false);
    }
  });

  it('rejeita cron com número errado de campos', () => {
    expect(() =>
      parseRuleInput({ ...synthwaveRule, trigger: { type: 'CRON', cron: '0 9 * *' } }),
    ).toThrow(ValidationError);
  });

  it('exige cron quando o gatilho é CRON', () => {
    expect(() => parseRuleInput({ ...synthwaveRule, trigger: { type: 'CRON' } })).toThrow(
      /cron é obrigatório/,
    );
  });

  it('rejeita regra de podcast sem feedUrl', () => {
    expect(() =>
      parseRuleInput({ type: 'podcast.watch', trigger: { type: 'CRON', cron: '*/30 * * * *' }, params: {} }),
    ).toThrow(ValidationError);
  });

  it('aceita regra de agregação RSS', () => {
    const parsed = parseRuleInput({
      type: 'rss.aggregate',
      trigger: { type: 'CRON', cron: '*/30 * * * *' },
      params: { feeds: ['https://example.com/feed.xml'] },
    });

    expect(parsed.type).toBe('rss.aggregate');
    if (parsed.type === 'rss.aggregate') {
      expect(parsed.params.maxPerFeed).toBe(10);
    }
  });

  it('aceita regra youtube.channel com defaults aplicados', () => {
    const parsed = parseRuleInput({
      type: 'youtube.channel',
      trigger: { type: 'MANUAL' },
      params: { channelId: 'UC123' },
    });

    expect(parsed.type).toBe('youtube.channel');
    if (parsed.type === 'youtube.channel') {
      expect(parsed.params.source).toBe('feed');
      expect(parsed.params.maxResults).toBe(25);
      expect(parsed.params.enrichDurations).toBe(false);
      expect(parsed.params.filters.allowShorts).toBe(true);
    }
  });

  it('exige channelId ou channelIds na regra youtube.channel', () => {
    expect(() =>
      parseRuleInput({
        type: 'youtube.channel',
        trigger: { type: 'MANUAL' },
        params: {},
      }),
    ).toThrow(/channelId ou channelIds é obrigatório/);
  });

  it('aceita regra spotify.search com defaults aplicados', () => {
    const parsed = parseRuleInput({
      type: 'spotify.search',
      trigger: { type: 'MANUAL' },
      params: { query: 'synthwave' },
    });

    expect(parsed.type).toBe('spotify.search');
    if (parsed.type === 'spotify.search') {
      expect(parsed.params.type).toBe('BOTH');
      expect(parsed.params.market).toBe('BR');
      expect(parsed.params.maxResults).toBe(25);
      expect(parsed.params.filters.excludeTerms).toEqual([]);
    }
  });
});
