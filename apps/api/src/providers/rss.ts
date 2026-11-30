import type { CanonicalItem } from '@bothub/core';
import { fingerprint } from '@bothub/core';
import Parser from 'rss-parser';
import { ProviderError } from './errors';
import { fetchSafe } from './http';

interface RssItemLike {
  guid?: string;
  title?: string;
  link?: string;
  isoDate?: string;
  pubDate?: string;
  contentSnippet?: string;
  content?: string;
  enclosure?: { url?: string; type?: string; length?: string };
  itunesDuration?: string;
  itunesEpisode?: string;
  podcastGuid?: string;
}

interface RssFeedLike {
  title?: string;
  items?: RssItemLike[];
}

export interface RssReadOptions {
  maxItems?: number;
  resolveHosts?: (hostname: string) => Promise<string[]>;
  signal?: AbortSignal;
}

function parseRssDuration(value: string | undefined): number | undefined {
  if (!value) return undefined;
  if (/^\d+$/.test(value)) return Number(value);
  const parts = value.split(':').map((part) => Number(part));
  if (parts.some((part) => !Number.isFinite(part))) return undefined;
  if (parts.length === 3) {
    const [hours = 0, minutes = 0, seconds = 0] = parts;
    return hours * 3600 + minutes * 60 + seconds;
  }
  if (parts.length === 2) {
    const [minutes = 0, seconds = 0] = parts;
    return minutes * 60 + seconds;
  }
  return undefined;
}

function toItem(item: RssItemLike, feedUrl: string, feedTitle: string | undefined): CanonicalItem | null {
  const url = item.enclosure?.url ?? item.link ?? item.guid;
  if (!url) return null;

  let publishedAt: Date | undefined;
  const rawDate = item.isoDate ?? item.pubDate;
  if (rawDate) {
    const parsed = new Date(rawDate);
    if (!Number.isNaN(parsed.getTime())) publishedAt = parsed;
  }

  const durationSec = parseRssDuration(item.itunesDuration);
  const externalId = item.podcastGuid ?? item.guid ?? url;

  return {
    fingerprint: fingerprint('RSS', externalId, url),
    provider: 'RSS',
    externalId,
    type: 'EPISODE',
    title: item.title ?? url,
    url,
    ...(durationSec === undefined ? {} : { durationSec }),
    ...(publishedAt ? { publishedAt } : {}),
    payload: {
      kind: 'EPISODE',
      feedUrl,
      feedTitle: feedTitle ?? '',
      link: item.link ?? null,
      enclosureUrl: item.enclosure?.url ?? null,
      enclosureType: item.enclosure?.type ?? null,
      enclosureLength: item.enclosure?.length ?? null,
      itunesEpisode: item.itunesEpisode,
      podcastGuid: item.podcastGuid,
      description: item.contentSnippet ?? item.content ?? '',
    },
  };
}

const parser = new Parser({
  customFields: {
    item: [
      ['itunes:duration', 'itunesDuration'],
      ['itunes:episode', 'itunesEpisode'],
      ['podcast:guid', 'podcastGuid'],
    ],
  },
});

/** Lê um feed RSS 2.0 com suporte a itunes:* e podcast:* e o converte para itens canônicos. */
export async function readFeed(url: string, options: RssReadOptions = {}): Promise<CanonicalItem[]> {
  const result = await fetchSafe(url, {
    resolveHosts: options.resolveHosts,
    signal: options.signal,
  });

  let feed: RssFeedLike;
  try {
    feed = (await parser.parseString(result.body)) as unknown as RssFeedLike;
  } catch {
    throw new ProviderError(`Feed RSS inválido: ${url}`, 'INVALID_FEED');
  }
  if (!feed || !Array.isArray(feed.items)) {
    throw new ProviderError(`Feed RSS sem itens: ${url}`, 'INVALID_FEED');
  }

  const limit = options.maxItems ?? 100;
  return feed.items
    .slice(0, limit)
    .map((item) => toItem(item, url, feed.title))
    .filter((item): item is CanonicalItem => item !== null);
}
