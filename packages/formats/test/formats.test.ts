import type { CanonicalItem } from '@bothub/shared';
import { XMLParser } from 'fast-xml-parser';
import { describe, expect, it } from 'vitest';
import {
  escapeXml,
  formatDuration,
  toM3U,
  toM3U8,
  toOPML,
  toRSS,
  toXSPF,
} from '../src';

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_' });

const items: CanonicalItem[] = [
  {
    fingerprint: 'fp-1',
    provider: 'YOUTUBE',
    externalId: 'abc123',
    type: 'VIDEO',
    title: 'Synthwave & Chill <mixed>',
    url: 'https://www.youtube.com/watch?v=abc123',
    durationSec: 3725,
    publishedAt: new Date('2026-11-25T10:00:00Z'),
    payload: {
      artist: 'Composer "A"',
      description: 'Um & outro <episódio>',
      mimeType: 'video/mp4',
      length: 12345,
    },
  },
  {
    fingerprint: 'fp-2',
    provider: 'RSS',
    type: 'EPISODE',
    title: 'Episódio 12',
    url: 'https://example.com/audio/12.mp3',
    durationSec: 95,
    publishedAt: new Date('2026-11-26T10:00:00Z'),
  },
];

const meta = {
  title: 'Synthwave Semanal',
  description: 'Novidades & clássicos',
  link: 'https://example.com/bots/1',
  feedUrl: 'https://example.com/feeds/token/rss.xml',
  language: 'pt-br',
  author: 'Bothub',
};

describe('M3U / M3U8', () => {
  it('gera Extended M3U com EXTINF em segundos e a URL na linha seguinte', () => {
    const output = toM3U(items, meta);
    const lines = output.trim().split('\n');

    expect(lines[0]).toBe('#EXTM3U');
    expect(lines[1]).toBe('#PLAYLIST:Synthwave Semanal');
    expect(lines[2]).toBe('#EXTINF:3725,Composer "A" - Synthwave & Chill <mixed>');
    expect(lines[3]).toBe('https://www.youtube.com/watch?v=abc123');
    expect(lines[4]).toContain('#EXTINF:95,Episódio 12');
    expect(lines[5]).toBe('https://example.com/audio/12.mp3');
  });

  it('M3U8 usa a mesma serialização UTF-8', () => {
    expect(toM3U8(items, meta)).toBe(toM3U(items, meta));
  });
});

describe('XSPF', () => {
  it('gera XML válido no namespace xspf:0 com duração em milissegundos', () => {
    const parsed = parser.parse(toXSPF(items, meta));
    const playlist = parsed.playlist;

    expect(playlist['@_version']).toBe('1');
    expect(playlist['@_xmlns']).toBe('http://xspf.org/ns/0/');
    expect(playlist.title).toBe('Synthwave Semanal');
    expect(playlist.trackList.track).toHaveLength(2);
    expect(playlist.trackList.track[0]).toMatchObject({
      location: 'https://www.youtube.com/watch?v=abc123',
      title: 'Synthwave & Chill <mixed>',
      creator: 'Composer "A"',
      identifier: 'fp-1',
      duration: 3_725_000,
    });
  });

  it('aceita um único item sem quebrar o parser', () => {
    const parsed = parser.parse(toXSPF([items[1]!]));
    expect(parsed.playlist.trackList.track.title).toBe('Episódio 12');
  });
});

describe('RSS 2.0', () => {
  it('gera feed com namespaces itunes/podcast, enclosure e duração formatada', () => {
    const parsed = parser.parse(toRSS(items, meta));
    const channel = parsed.rss.channel;

    expect(parsed.rss['@_version']).toBe('2.0');
    expect(parsed.rss['@_xmlns:itunes']).toBe('http://www.itunes.com/dtds/podcast-1.0.dtd');
    expect(parsed.rss['@_xmlns:podcast']).toBe('https://podcastindex.org/namespace/1.0');
    expect(channel.title).toBe('Synthwave Semanal');
    expect(channel.description).toBe('Novidades & clássicos');
    expect(channel['atom:link']['@_rel']).toBe('self');
    expect(channel.item).toHaveLength(2);

    const first = channel.item[0];
    expect(first.guid['@_isPermaLink']).toBe('false');
    expect(first.guid['#text']).toBe('fp-1');
    expect(first['itunes:duration']).toBe('01:02:05');
    expect(first['podcast:guid']).toBe('fp-1');
    expect(first.enclosure['@_url']).toBe('https://www.youtube.com/watch?v=abc123');
    expect(first.enclosure['@_type']).toBe('video/mp4');
    expect(first.enclosure['@_length']).toBe('12345');
    expect(first.pubDate).toBe('Wed, 25 Nov 2026 10:00:00 GMT');
    expect(channel.item[1]['itunes:duration']).toBe('01:35');
    expect(channel.item[1].enclosure['@_type']).toBe('audio/mpeg');
  });

  it('escapa caracteres especiais e não gera XML inválido', () => {
    const xml = toRSS(items, meta);
    expect(xml).toContain('Synthwave &amp; Chill &lt;mixed&gt;');
    expect(xml).toContain('Composer &quot;A&quot;');
    const parsed = parser.parse(xml);
    expect(parsed.rss.channel.item[0].title).toBe('Synthwave & Chill <mixed>');
  });
});

describe('OPML', () => {
  it('gera OPML 2.0 com um outline por assinatura', () => {
    const parsed = parser.parse(
      toOPML(
        [
          { title: 'Synthwave Semanal', xmlUrl: 'https://example.com/feeds/a/rss.xml' },
          {
            title: 'Podcast Tech',
            xmlUrl: 'https://example.com/feeds/b/rss.xml',
            htmlUrl: 'https://example.com/bots/2',
          },
        ],
        { title: 'Minhas assinaturas', date: new Date('2026-11-27T00:00:00Z') },
      ),
    );

    expect(parsed.opml['@_version']).toBe('2.0');
    expect(parsed.opml.head.title).toBe('Minhas assinaturas');
    expect(parsed.opml.head.date).toBe('Fri, 27 Nov 2026 00:00:00 GMT');
    expect(parsed.opml.body.outline).toHaveLength(2);
    expect(parsed.opml.body.outline[0]).toMatchObject({
      '@_text': 'Synthwave Semanal',
      '@_type': 'rss',
      '@_xmlUrl': 'https://example.com/feeds/a/rss.xml',
    });
    expect(parsed.opml.body.outline[1]['@_htmlUrl']).toBe('https://example.com/bots/2');
  });
});

describe('helpers', () => {
  it('formata durações', () => {
    expect(formatDuration(undefined)).toBe('00:00');
    expect(formatDuration(0)).toBe('00:00');
    expect(formatDuration(95)).toBe('01:35');
    expect(formatDuration(3725)).toBe('01:02:05');
  });

  it('escapa XML', () => {
    expect(escapeXml(`<a href="x">&'</a>`)).toBe(
      '&lt;a href=&quot;x&quot;&gt;&amp;&apos;&lt;/a&gt;',
    );
  });
});
