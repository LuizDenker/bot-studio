import type { CanonicalItem, DiscoveryContext, Provider } from '@bothub/core';
import { CACHE_TTL_SECONDS, type Cache, MemoryCache } from './cache';
import { readFeed } from './rss';

export interface PodcastWatchParams {
  feedUrl: string;
  since?: 'lastRun' | 'all';
  maxPerRun?: number;
  filters?: {
    minDurationSec?: number;
    requireEnclosure?: boolean;
  };
}

export interface RssProviderConfig {
  resolveHosts?: (hostname: string) => Promise<string[]>;
}

export class PodcastWatchProvider implements Provider<PodcastWatchParams> {
  readonly id = 'RSS' as const;

  constructor(
    private readonly config: RssProviderConfig = {},
    private readonly cache: Cache = new MemoryCache(),
  ) {}

  async discover(params: PodcastWatchParams, context?: DiscoveryContext): Promise<CanonicalItem[]> {
    const max = Math.max(1, Math.min(params.maxPerRun ?? 10, context?.max ?? 100));
    const since = params.since === 'all' ? undefined : context?.since;
    const key = `podcast-watch:${JSON.stringify({ ...params, max, since: since?.toISOString() })}`;

    const cached = await this.cache.get<CanonicalItem[]>(key);
    if (cached) return cached;

    let items = await readFeed(params.feedUrl, {
      maxItems: Math.max(max * 3, 50),
      resolveHosts: this.config.resolveHosts,
    });

    if (since) {
      items = items.filter((item) => item.publishedAt !== undefined && item.publishedAt >= since);
    }
    if (params.filters?.requireEnclosure === true) {
      items = items.filter((item) => Boolean(item.payload?.enclosureUrl));
    }
    if (params.filters?.minDurationSec !== undefined) {
      const minimum = params.filters.minDurationSec;
      items = items.filter(
        (item) => item.durationSec !== undefined && item.durationSec >= minimum,
      );
    }

    items = items.slice(0, max);
    await this.cache.set(key, items, CACHE_TTL_SECONDS);
    return items;
  }
}
