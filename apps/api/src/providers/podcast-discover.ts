import type { CanonicalItem, DiscoveryContext, Provider } from '@bothub/core';
import type { PodcastSearchParams } from './podcast-index';
import { ITunesProvider } from './itunes';
import { PodcastIndexProvider } from './podcast-index';

export interface PodcastDiscoverParams extends PodcastSearchParams {
  source: 'podcast_index' | 'itunes' | 'both';
}

/** Combina Podcast Index e iTunes Search, removendo feeds repetidos. */
export class PodcastDiscoverProvider implements Provider<PodcastDiscoverParams> {
  readonly id = 'PODCAST_INDEX' as const;

  constructor(
    private readonly podcastIndex: PodcastIndexProvider,
    private readonly itunes: ITunesProvider,
  ) {}

  async discover(params: PodcastDiscoverParams, context?: DiscoveryContext): Promise<CanonicalItem[]> {
    const max = Math.max(1, Math.min(params.maxResults ?? 25, context?.max ?? 100));
    const requests: Array<Promise<CanonicalItem[]>> = [];
    if (params.source !== 'itunes') {
      requests.push(this.podcastIndex.discover({ term: params.term, maxResults: max }, context));
    }
    if (params.source !== 'podcast_index') {
      requests.push(this.itunes.discover({ term: params.term, maxResults: max }, context));
    }

    const settled = await Promise.allSettled(requests);
    const fulfilled = settled.filter(
      (entry): entry is PromiseFulfilledResult<CanonicalItem[]> => entry.status === 'fulfilled',
    );
    if (fulfilled.length === 0) {
      const rejected = settled.find((entry) => entry.status === 'rejected');
      throw rejected && rejected.status === 'rejected' ? rejected.reason : new Error('Falha na descoberta');
    }
    for (const entry of settled) {
      if (entry.status === 'rejected') context?.onError?.(entry.reason, 'podcast.discover');
    }

    const seenFeeds = new Set<string>();
    const items: CanonicalItem[] = [];
    for (const batch of fulfilled) {
      for (const item of batch.value) {
        const feedUrl = String(item.payload?.feedUrl ?? item.url);
        if (seenFeeds.has(feedUrl)) continue;
        seenFeeds.add(feedUrl);
        items.push(item);
        if (items.length >= max) break;
      }
      if (items.length >= max) break;
    }
    return items;
  }
}
