import type { CanonicalItem, DiscoveryContext, Provider } from '@bothub/core';
import { fingerprint } from '@bothub/core';
import { google } from 'googleapis';
import { CACHE_TTL_SECONDS, type Cache, MemoryCache } from './cache';
import { toProviderError } from './errors';

export interface YouTubeSearchParams {
  query: string;
  publishedAfter?: string;
  regionCode?: string;
  order?: 'date' | 'rating' | 'relevance' | 'title' | 'videoCount' | 'viewCount';
  maxResults?: number;
  filters?: {
    minDurationSec?: number;
    maxDurationSec?: number;
    excludeTerms?: string[];
    allowShorts?: boolean;
  };
}

export interface YouTubeSnippet {
  title?: string | null;
  description?: string | null;
  publishedAt?: string | null;
  channelTitle?: string | null;
}

export interface YouTubeSearchResponse {
  nextPageToken?: string | null;
  items?: Array<{
    id?: { videoId?: string | null } | null;
    snippet?: YouTubeSnippet | null;
  }>;
}

export interface YouTubeVideosResponse {
  items?: Array<{
    id?: string | null;
    contentDetails?: { duration?: string | null } | null;
    snippet?: YouTubeSnippet | null;
  }>;
}

export interface YouTubeApi {
  searchList(request: {
    q: string;
    order?: string;
    publishedAfter?: string;
    regionCode?: string;
    maxResults: number;
    pageToken?: string;
  }): Promise<YouTubeSearchResponse>;
  videosList(ids: string[]): Promise<YouTubeVideosResponse>;
}

export function createYouTubeApi(): YouTubeApi {
  const youtube = google.youtube({ version: 'v3', auth: process.env.YOUTUBE_API_KEY });

  return {
    async searchList(request) {
      try {
        const { data } = await youtube.search.list({
          part: ['snippet'],
          type: ['video'],
          ...request,
        });
        return data as unknown as YouTubeSearchResponse;
      } catch (error) {
        throw toProviderError(error, 'Falha em youtube.search.list');
      }
    },
    async videosList(ids) {
      try {
        const { data } = await youtube.videos.list({
          part: ['contentDetails', 'snippet'],
          id: ids,
        });
        return data as unknown as YouTubeVideosResponse;
      } catch (error) {
        throw toProviderError(error, 'Falha em youtube.videos.list');
      }
    },
  };
}

export function parseIsoDuration(value: string | null | undefined): number | undefined {
  if (!value) return undefined;
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(value);
  if (!match) return undefined;
  const days = Number(match[1] ?? 0);
  const hours = Number(match[2] ?? 0);
  const minutes = Number(match[3] ?? 0);
  const seconds = Number(match[4] ?? 0);
  return days * 86_400 + hours * 3_600 + minutes * 60 + seconds;
}

export function parsePublishedAfter(value: string | undefined): Date | undefined {
  if (!value) return undefined;
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? undefined : date;
  }
  const match = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?)?$/.exec(value);
  if (!match) return undefined;
  const milliseconds =
    (Number(match[1] ?? 0) * 86_400 + Number(match[2] ?? 0) * 3_600) * 1000;
  return new Date(Date.now() - milliseconds);
}

function reviveItems(items: CanonicalItem[]): CanonicalItem[] {
  return items.map((item) => ({
    ...item,
    publishedAt: item.publishedAt ? new Date(item.publishedAt) : undefined,
  }));
}

export class YouTubeSearchProvider implements Provider<YouTubeSearchParams> {
  readonly id = 'YOUTUBE' as const;

  constructor(
    private readonly api: YouTubeApi = createYouTubeApi(),
    private readonly cache: Cache = new MemoryCache(),
  ) {}

  async discover(params: YouTubeSearchParams, context?: DiscoveryContext): Promise<CanonicalItem[]> {
    const maxResults = Math.max(1, Math.min(params.maxResults ?? 25, context?.max ?? 100));
    const key = `youtube:${JSON.stringify({ ...params, maxResults })}`;
    const cached = await this.cache.get<CanonicalItem[]>(key);
    if (cached) return reviveItems(cached);

    const parsedAfter = parsePublishedAfter(params.publishedAfter);
    const after =
      parsedAfter && context?.since
        ? new Date(Math.max(parsedAfter.getTime(), context.since.getTime()))
        : (parsedAfter ?? context?.since);

    const collected: Array<{ id: string; snippet: YouTubeSnippet }> = [];
    let pageToken: string | undefined;

    for (let page = 0; page < 10 && collected.length < maxResults; page += 1) {
      let response: YouTubeSearchResponse;
      try {
        response = await this.api.searchList({
          q: params.query,
          order: params.order ?? 'date',
          publishedAfter: after?.toISOString(),
          regionCode: params.regionCode,
          maxResults: Math.min(50, maxResults - collected.length),
          pageToken,
        });
      } catch (error) {
        throw toProviderError(error, 'Falha em youtube.search.list');
      }
      await context?.onQuota?.(100); // search.list custa 100 unidades.

      for (const entry of response.items ?? []) {
        const id = entry.id?.videoId;
        if (id) collected.push({ id, snippet: entry.snippet ?? {} });
      }
      if (!response.nextPageToken) break;
      pageToken = response.nextPageToken;
    }

    const durations = new Map<string, number>();
    for (let index = 0; index < collected.length; index += 50) {
      const ids = collected.slice(index, index + 50).map((entry) => entry.id);
      let response: YouTubeVideosResponse;
      try {
        response = await this.api.videosList(ids);
      } catch (error) {
        throw toProviderError(error, 'Falha em youtube.videos.list');
      }
      await context?.onQuota?.(1);
      for (const video of response.items ?? []) {
        const duration = parseIsoDuration(video.contentDetails?.duration);
        if (video.id && duration !== undefined) durations.set(video.id, duration);
      }
    }

    const filters = params.filters ?? {};
    const excluded = (filters.excludeTerms ?? []).map((term) => term.toLowerCase());
    const items = collected
      .slice(0, maxResults)
      .map((entry): CanonicalItem => {
        const url = `https://www.youtube.com/watch?v=${entry.id}`;
        const durationSec = durations.get(entry.id);
        const title = entry.snippet.title ?? entry.id;
        return {
          fingerprint: fingerprint('YOUTUBE', entry.id, url),
          provider: 'YOUTUBE',
          externalId: entry.id,
          type: 'VIDEO',
          title,
          url,
          ...(durationSec === undefined ? {} : { durationSec }),
          ...(entry.snippet.publishedAt
            ? { publishedAt: new Date(entry.snippet.publishedAt) }
            : {}),
          payload: {
            description: entry.snippet.description ?? '',
            channelTitle: entry.snippet.channelTitle ?? '',
          },
        };
      })
      .filter((item) => {
        const title = item.title.toLowerCase();
        if (excluded.some((term) => title.includes(term))) return false;
        if (filters.allowShorts === false && (item.durationSec ?? 61) <= 60) return false;
        if (filters.minDurationSec !== undefined && (item.durationSec ?? 0) < filters.minDurationSec) {
          return false;
        }
        if (filters.maxDurationSec !== undefined && item.durationSec !== undefined) {
          if (item.durationSec > filters.maxDurationSec) return false;
        }
        return true;
      });

    await this.cache.set(key, items, CACHE_TTL_SECONDS);
    return items;
  }
}
