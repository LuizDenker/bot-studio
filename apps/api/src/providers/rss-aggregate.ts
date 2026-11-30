import type { CanonicalItem, DiscoveryContext, Provider } from '@bothub/core';
import { CACHE_TTL_SECONDS, type Cache, MemoryCache } from './cache';
import { ProviderError } from './errors';
import { readFeed } from './rss';
import type { RssProviderConfig } from './podcast-watch';

export interface RssAggregateParams {
  feeds: string[];
  maxPerFeed?: number;
}

export class RssAggregateProvider implements Provider<RssAggregateParams> {
  readonly id = 'RSS' as const;

  constructor(
    private readonly config: RssProviderConfig = {},
    private readonly cache: Cache = new MemoryCache(),
  ) {}

  async discover(params: RssAggregateParams, context?: DiscoveryContext): Promise<CanonicalItem[]> {
    const maxPerFeed = Math.max(1, Math.min(params.maxPerFeed ?? 10, context?.max ?? 100));
    const key = `rss-aggregate:${JSON.stringify({ feeds: params.feeds, maxPerFeed })}`;
    const cached = await this.cache.get<CanonicalItem[]>(key);
    if (cached) return cached;

    const items: CanonicalItem[] = [];
    const seen = new Set<string>();
    let successes = 0;

    for (const feedUrl of params.feeds) {
      try {
        const found = await readFeed(feedUrl, {
          maxItems: maxPerFeed,
          resolveHosts: this.config.resolveHosts,
        });
        successes += 1;
        for (const item of found) {
          if (seen.has(item.fingerprint)) continue;
          seen.add(item.fingerprint);
          items.push(item);
        }
      } catch (error) {
        context?.onError?.(error, feedUrl);
      }
    }

    if (successes === 0 && params.feeds.length > 0) {
      throw new ProviderError('Nenhum feed RSS pôde ser lido', 'INVALID_FEED');
    }

    await this.cache.set(key, items, CACHE_TTL_SECONDS);
    return items;
  }
}
