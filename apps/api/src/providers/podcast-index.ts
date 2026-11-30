import { createHmac } from 'node:crypto';
import type { CanonicalItem, DiscoveryContext, Provider } from '@bothub/core';
import { fingerprint } from '@bothub/core';
import { CACHE_TTL_SECONDS, type Cache, MemoryCache } from './cache';
import { ProviderError } from './errors';
import { fetchSafe } from './http';

export interface PodcastSearchParams {
  term: string;
  maxResults?: number;
}

export interface PodcastIndexFeed {
  id?: number;
  title?: string;
  url?: string;
  originalUrl?: string;
  artworkUrl?: string;
  author?: string;
  description?: string;
  lastUpdateTime?: number;
  categories?: Record<string, string>;
}

interface PodcastIndexResponse {
  status?: string;
  feeds?: PodcastIndexFeed[];
}

export interface PodcastIndexConfig {
  apiKey?: string;
  apiSecret?: string;
  resolveHosts?: (hostname: string) => Promise<string[]>;
}

export function podcastIndexHeaders(
  url: string,
  apiKey: string,
  apiSecret: string,
  timestamp = Math.floor(Date.now() / 1000),
): Record<string, string> {
  const signature = createHmac('sha1', apiSecret)
    .update(`${url}${timestamp}`)
    .digest('base64');
  return {
    'X-API-Key': apiKey,
    'X-API-Timestamp': String(timestamp),
    'X-API-Signature': signature,
    accept: 'application/json',
  };
}

export function podcastIndexFeedToItem(feed: PodcastIndexFeed): CanonicalItem | null {
  const feedUrl = feed.url ?? feed.originalUrl;
  if (!feedUrl) return null;
  const externalId = feed.id !== undefined ? String(feed.id) : feedUrl;
  return {
    fingerprint: fingerprint('PODCAST_INDEX', externalId, feedUrl),
    provider: 'PODCAST_INDEX',
    externalId,
    type: 'EPISODE',
    title: feed.title ?? feedUrl,
    url: feedUrl,
    ...(feed.lastUpdateTime ? { publishedAt: new Date(feed.lastUpdateTime * 1000) } : {}),
    payload: {
      kind: 'PODCAST_FEED',
      feedUrl,
      artworkUrl: feed.artworkUrl,
      author: feed.author,
      description: feed.description,
      categories: feed.categories ?? {},
    },
  };
}

export class PodcastIndexProvider implements Provider<PodcastSearchParams> {
  readonly id = 'PODCAST_INDEX' as const;

  constructor(
    private readonly config: PodcastIndexConfig = {},
    private readonly cache: Cache = new MemoryCache(),
  ) {}

  async discover(params: PodcastSearchParams, context?: DiscoveryContext): Promise<CanonicalItem[]> {
    const max = Math.max(1, Math.min(params.maxResults ?? 25, context?.max ?? 100));
    const key = `podcast-index:${JSON.stringify({ ...params, max })}`;
    const cached = await this.cache.get<CanonicalItem[]>(key);
    if (cached) return cached;

    const apiKey = this.config.apiKey ?? process.env.PODCAST_INDEX_API_KEY ?? '';
    const apiSecret = this.config.apiSecret ?? process.env.PODCAST_INDEX_API_SECRET ?? '';
    if (!apiKey || !apiSecret) {
      throw new ProviderError('Podcast Index não configurado', 'UPSTREAM_ERROR');
    }

    const url = `https://api.podcastindex.org/api/2.0/search/byterm?q=${encodeURIComponent(params.term)}&max=${max}`;
    const timestamp = Math.floor(Date.now() / 1000);
    const result = await fetchSafe(url, {
      headers: podcastIndexHeaders(url, apiKey, apiSecret, timestamp),
      resolveHosts: this.config.resolveHosts,
    });
    let response: PodcastIndexResponse;
    try {
      response = JSON.parse(result.body) as PodcastIndexResponse;
    } catch {
      throw new ProviderError('Resposta inválida do Podcast Index', 'UPSTREAM_ERROR');
    }
    const feeds = response.feeds ?? [];
    const items = feeds
      .slice(0, max)
      .map(podcastIndexFeedToItem)
      .filter((item): item is CanonicalItem => item !== null);

    await this.cache.set(key, items, CACHE_TTL_SECONDS);
    return items;
  }
}
