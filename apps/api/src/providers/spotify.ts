import { fingerprint, type CanonicalItem, type DiscoveryContext, type Provider } from '@bothub/core';
import { createSpotifyOAuthClient, type OAuthTokens } from '../auth/oauth-client';
import { CACHE_TTL_SECONDS, MemoryCache, type Cache } from './cache';
import { toProviderError } from './errors';
import { fetchSafe } from './http';

export type SpotifySearchType = 'TRACK' | 'EPISODE' | 'BOTH';

export interface SpotifySearchParams {
  query: string;
  /** `BOTH` consulta `type=track,episode` e mantém os dois tipos encontrados. */
  type?: SpotifySearchType;
  market?: string;
  maxResults?: number;
  filters?: {
    minDurationSec?: number;
    excludeTerms?: string[];
  };
}

export interface SpotifyArtist {
  id?: string;
  name?: string;
}

export interface SpotifyTrack {
  id: string;
  name: string;
  uri?: string;
  duration_ms?: number;
  popularity?: number;
  explicit?: boolean;
  external_urls?: { spotify?: string };
  artists?: SpotifyArtist[];
  album?: { name?: string; release_date?: string };
}

export interface SpotifyEpisode {
  id: string;
  name: string;
  uri?: string;
  duration_ms?: number;
  description?: string;
  release_date?: string;
  is_externally_hosted?: boolean;
  languages?: string[];
  external_urls?: { spotify?: string };
}

export interface SpotifyPaging<T> {
  href?: string;
  items: T[];
  limit?: number;
  next: string | null;
  offset?: number;
  total?: number;
}

export interface SpotifySearchResponse {
  tracks?: SpotifyPaging<SpotifyTrack>;
  episodes?: SpotifyPaging<SpotifyEpisode>;
}

export interface SpotifySearchRequest {
  query: string;
  market?: string;
  limit: number;
  offset: number;
}

/** Cliente HTTP injetável; a implementação padrão chama a Spotify Web API. */
export interface SpotifyApi {
  search(request: SpotifySearchRequest): Promise<SpotifySearchResponse>;
}

const API_BASE = 'https://api.spotify.com/v1';

export type SpotifyTokenProvider = () => Promise<string>;

/** Client Credentials com cache em memória até o token expirar (5 min de folga). */
export function createSpotifyClientCredentialsProvider(
  client: ReturnType<typeof createSpotifyOAuthClient> = createSpotifyOAuthClient(),
): SpotifyTokenProvider {
  let cached: { token: string; expiresAt: number } | null = null;
  return async () => {
    if (cached && cached.expiresAt > Date.now() + 5 * 60_000) return cached.token;
    let tokens: OAuthTokens;
    try {
      tokens = await client.clientCredentials();
    } catch (error) {
      throw toProviderError(error, 'Falha ao obter token client_credentials da Spotify');
    }
    if (!tokens.accessToken) throw toProviderError('sem access_token', 'Spotify OAuth');
    cached = {
      token: tokens.accessToken,
      expiresAt: tokens.expiryDate ?? Date.now() + 60 * 60_000,
    };
    return cached.token;
  };
}

export function createSpotifyApi(
  getAccessToken: SpotifyTokenProvider = createSpotifyClientCredentialsProvider(),
  resolveHosts?: (hostname: string) => Promise<string[]>,
): SpotifyApi {
  return {
    async search({ query, market, limit, offset }) {
      const token = await getAccessToken();
      const url = new URL(`${API_BASE}/search`);
      url.searchParams.set('q', query);
      url.searchParams.set('type', 'track,episode');
      url.searchParams.set('limit', String(limit));
      url.searchParams.set('offset', String(offset));
      if (market) url.searchParams.set('market', market);
      try {
        const response = await fetchSafe(url.toString(), {
          resolveHosts,
          headers: {
            authorization: `Bearer ${token}`,
            accept: 'application/json',
          },
        });
        return JSON.parse(response.body) as SpotifySearchResponse;
      } catch (error) {
        if (error instanceof SyntaxError) {
          throw toProviderError(error, 'Resposta inválida da Spotify Web API');
        }
        throw error;
      }
    },
  };
}

function parseReleaseDate(value: string | undefined): Date | undefined {
  if (!value) return undefined;
  const date = new Date(value.length === 4 ? `${value}-01-01` : value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function reviveItems(items: CanonicalItem[]): CanonicalItem[] {
  return items.map((item) => ({
    ...item,
    ...(item.publishedAt ? { publishedAt: new Date(item.publishedAt) } : {}),
  }));
}

/** Descoberta real na Spotify Web API: faixas e episódios de podcast. */
export class SpotifySearchProvider implements Provider<SpotifySearchParams> {
  readonly id = 'SPOTIFY' as const;

  constructor(
    private readonly api: SpotifyApi = createSpotifyApi(),
    private readonly cache: Cache = new MemoryCache(),
  ) {}

  async discover(params: SpotifySearchParams, context?: DiscoveryContext): Promise<CanonicalItem[]> {
    const maxResults = Math.max(1, Math.min(params.maxResults ?? 25, context?.max ?? 100));
    const key = `spotify:${JSON.stringify({ ...params, maxResults })}`;
    const cached = await this.cache.get<CanonicalItem[]>(key);
    if (cached) return reviveItems(cached);

    const wanted = params.type ?? 'BOTH';
    const since = context?.since;
    const excluded = (params.filters?.excludeTerms ?? []).map((term) => term.toLowerCase());
    const items: CanonicalItem[] = [];
    const seen = new Set<string>();

    for (let offset = 0; offset < maxResults; offset += 50) {
      const limit = Math.min(50, maxResults - offset);
      let response: SpotifySearchResponse;
      try {
        response = await this.api.search({
          query: params.query,
          market: params.market,
          limit,
          offset,
        });
      } catch (error) {
        if (items.length > 0) {
          context?.onError?.(error, 'spotify.search');
          break;
        }
        throw error;
      }

      const tracks = wanted === 'EPISODE' ? [] : (response.tracks?.items ?? []);
      const episodes = wanted === 'TRACK' ? [] : (response.episodes?.items ?? []);
      for (const track of tracks) {
        const item = this.toTrack(track);
        if (!seen.has(item.fingerprint)) {
          seen.add(item.fingerprint);
          items.push(item);
        }
      }
      for (const episode of episodes) {
        const item = this.toEpisode(episode);
        if (!seen.has(item.fingerprint)) {
          seen.add(item.fingerprint);
          items.push(item);
        }
      }

      const hasNext =
        wanted === 'EPISODE'
          ? Boolean(response.episodes?.next)
          : wanted === 'TRACK'
            ? Boolean(response.tracks?.next)
            : Boolean(response.tracks?.next || response.episodes?.next);
      if (!hasNext || items.length === 0) break;
    }

    const filtered = items
      .slice(0, maxResults)
      .filter((item) => {
        if (excluded.some((term) => item.title.toLowerCase().includes(term))) return false;
        if (since && item.publishedAt && item.publishedAt.getTime() < since.getTime()) return false;
        if (
          params.filters?.minDurationSec !== undefined &&
          (item.durationSec ?? 0) < params.filters.minDurationSec
        ) {
          return false;
        }
        return true;
      });

    await this.cache.set(key, filtered, CACHE_TTL_SECONDS);
    return filtered;
  }

  private toTrack(track: SpotifyTrack): CanonicalItem {
    const url = track.external_urls?.spotify ?? `https://open.spotify.com/track/${track.id}`;
    return {
      fingerprint: fingerprint('SPOTIFY', track.id, url),
      provider: 'SPOTIFY',
      externalId: track.id,
      type: 'TRACK',
      title: track.name,
      url,
      ...(typeof track.duration_ms === 'number'
        ? { durationSec: Math.round(track.duration_ms / 1000) }
        : {}),
      ...(parseReleaseDate(track.album?.release_date)
        ? { publishedAt: parseReleaseDate(track.album?.release_date) }
        : {}),
      payload: {
        uri: track.uri ?? `spotify:track:${track.id}`,
        artists: (track.artists ?? []).map((artist) => artist.name ?? ''),
        artist: track.artists?.[0]?.name ?? '',
        album: track.album?.name ?? '',
        ...(typeof track.popularity === 'number' ? { popularity: track.popularity } : {}),
        ...(typeof track.explicit === 'boolean' ? { explicit: track.explicit } : {}),
      },
    };
  }

  private toEpisode(episode: SpotifyEpisode): CanonicalItem {
    const url = episode.external_urls?.spotify ?? `https://open.spotify.com/episode/${episode.id}`;
    return {
      fingerprint: fingerprint('SPOTIFY', episode.id, url),
      provider: 'SPOTIFY',
      externalId: episode.id,
      type: 'EPISODE',
      title: episode.name,
      url,
      ...(typeof episode.duration_ms === 'number'
        ? { durationSec: Math.round(episode.duration_ms / 1000) }
        : {}),
      ...(parseReleaseDate(episode.release_date)
        ? { publishedAt: parseReleaseDate(episode.release_date) }
        : {}),
      payload: {
        uri: episode.uri ?? `spotify:episode:${episode.id}`,
        ...(episode.description ? { description: episode.description } : {}),
        ...(typeof episode.is_externally_hosted === 'boolean'
          ? { isExternallyHosted: episode.is_externally_hosted }
          : {}),
      },
    };
  }
}
