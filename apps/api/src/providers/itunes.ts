import type { CanonicalItem, DiscoveryContext, Provider } from '@bothub/core';
import { fingerprint } from '@bothub/core';
import { CACHE_TTL_SECONDS, type Cache, MemoryCache } from './cache';
import { ProviderError } from './errors';
import { fetchSafe } from './http';
import type { PodcastSearchParams } from './podcast-index';

interface ITunesPodcast {
  collectionId?: number;
  collectionName?: string;
  feedUrl?: string;
  artistName?: string;
  artworkUrl600?: string;
  description?: string;
  primaryGenreName?: string;
}

interface ITunesResponse {
  resultCount?: number;
  results?: ITunesPodcast[];
}

export interface ITunesConfig {
  country?: string;
  resolveHosts?: (hostname: string) => Promise<string[]>;
}

export function itunesPodcastToItem(podcast: ITunesPodcast): CanonicalItem | null {
  if (!podcast.feedUrl) return null;
  const externalId =
    podcast.collectionId !== undefined ? String(podcast.collectionId) : podcast.feedUrl;
  return {
    fingerprint: fingerprint('ITUNES', externalId, podcast.feedUrl),
    provider: 'ITUNES',
    externalId,
    type: 'EPISODE',
    title: podcast.collectionName ?? podcast.feedUrl,
    url: podcast.feedUrl,
    payload: {
      kind: 'PODCAST_FEED',
      feedUrl: podcast.feedUrl,
      author: podcast.artistName,
      artworkUrl: podcast.artworkUrl600,
      description: podcast.description,
      genre: podcast.primaryGenreName,
    },
  };
}

export class ITunesProvider implements Provider<PodcastSearchParams> {
  readonly id = 'ITUNES' as const;

  constructor(
    private readonly config: ITunesConfig = {},
    private readonly cache: Cache = new MemoryCache(),
  ) {}

  async discover(params: PodcastSearchParams, context?: DiscoveryContext): Promise<CanonicalItem[]> {
    const limit = Math.max(1, Math.min(params.maxResults ?? 25, context?.max ?? 100));
    const key = `itunes:${JSON.stringify({ ...params, limit, country: this.config.country })}`;
    const cached = await this.cache.get<CanonicalItem[]>(key);
    if (cached) return cached;

    const query = new URLSearchParams({
      term: params.term,
      media: 'podcast',
      entity: 'podcast',
      country: this.config.country ?? 'br',
      limit: String(limit),
    });
    const result = await fetchSafe(`https://itunes.apple.com/search?${query.toString()}`, {
      resolveHosts: this.config.resolveHosts,
    });

    let response: ITunesResponse;
    try {
      response = JSON.parse(result.body) as ITunesResponse;
    } catch {
      throw new ProviderError('Resposta inválida do iTunes Search', 'UPSTREAM_ERROR');
    }

    const items = (response.results ?? [])
      .slice(0, limit)
      .map(itunesPodcastToItem)
      .filter((item): item is CanonicalItem => item !== null);

    await this.cache.set(key, items, CACHE_TTL_SECONDS);
    return items;
  }
}
