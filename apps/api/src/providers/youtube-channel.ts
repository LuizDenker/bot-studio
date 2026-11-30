import type { CanonicalItem, DiscoveryContext, Provider } from '@bothub/core';
import { fingerprint } from '@bothub/core';
import { google } from 'googleapis';
import Parser from 'rss-parser';
import { CACHE_TTL_SECONDS, type Cache, MemoryCache } from './cache';
import { ProviderError, toProviderError } from './errors';
import { fetchSafe } from './http';
import {
  parseIsoDuration,
  parsePublishedAfter,
  type YouTubeSnippet,
  type YouTubeVideosResponse,
} from './youtube';

export const YOUTUBE_CHANNEL_FEED_URL = 'https://www.youtube.com/feeds/videos.xml';

export type YouTubeChannelSource = 'feed' | 'api' | 'auto';

export interface YouTubeChannelParams {
  /** Um único `channel_id`; também aceito em `channelIds` para vários canais. */
  channelId?: string;
  channelIds?: string[];
  /** `feed` (padrão) usa o XML público; `api` usa Data API v3; `auto` usa API quando injetada. */
  source?: YouTubeChannelSource;
  publishedAfter?: string;
  maxResults?: number;
  /** Chama `videos.list` para obter duração quando um cliente de API estiver disponível. */
  enrichDurations?: boolean;
  filters?: {
    minDurationSec?: number;
    maxDurationSec?: number;
    excludeTerms?: string[];
    allowShorts?: boolean;
  };
}

export interface YouTubeChannelFeedEntry {
  videoId?: string;
  channelId?: string;
  title?: string;
  link?: string;
  publishedAt?: string;
  description?: string;
}

export interface YouTubeChannelFeed {
  title?: string;
  channelId?: string;
  entries: YouTubeChannelFeedEntry[];
}

interface ParsedFeedEntry extends YouTubeChannelFeedEntry {
  id?: string;
  isoDate?: string;
  pubDate?: string;
  content?: string;
  contentSnippet?: string;
  summary?: string;
  mediaGroup?: { 'media:description'?: string[] };
}

interface ParsedFeed {
  id?: string;
  title?: string;
  items?: ParsedFeedEntry[];
}

const channelParser = new Parser<Record<string, unknown>, ParsedFeedEntry>({
  customFields: {
    item: [
      ['yt:videoId', 'videoId'],
      ['yt:channelId', 'channelId'],
      ['media:group', 'mediaGroup'],
    ],
  },
});

function extractVideoId(id: string | undefined): string | undefined {
  return id?.startsWith('yt:video:') ? id.slice('yt:video:'.length) : undefined;
}

function extractChannelId(id: string | undefined): string | undefined {
  return id?.startsWith('yt:channel:') ? id.slice('yt:channel:'.length) : undefined;
}

/** Converte o feed XML de um canal (Atom com `yt:*`) em entradas normalizadas. */
export async function parseYouTubeChannelFeed(xml: string): Promise<YouTubeChannelFeed> {
  let feed: ParsedFeed;
  try {
    feed = (await channelParser.parseString(xml)) as unknown as ParsedFeed;
  } catch {
    throw new ProviderError('Feed do canal YouTube inválido', 'INVALID_FEED');
  }
  if (!feed || !Array.isArray(feed.items)) {
    throw new ProviderError('Feed do canal YouTube sem itens', 'INVALID_FEED');
  }

  return {
    title: feed.title,
    channelId: extractChannelId(feed.id) ?? feed.items[0]?.channelId,
    entries: feed.items.map((entry) => ({
      videoId: entry.videoId ?? extractVideoId(entry.id),
      channelId: entry.channelId,
      title: entry.title,
      link: entry.link,
      publishedAt: entry.isoDate ?? entry.pubDate,
      description:
        entry.contentSnippet ??
        entry.content ??
        entry.summary ??
        entry.mediaGroup?.['media:description']?.[0],
    })),
  };
}

export function youtubeChannelFeedUrl(channelId: string): string {
  const url = new URL(YOUTUBE_CHANNEL_FEED_URL);
  url.searchParams.set('channel_id', channelId);
  return url.toString();
}

export interface YouTubeChannelFeedReaderOptions {
  resolveHosts?: (hostname: string) => Promise<string[]>;
  signal?: AbortSignal;
}

export type YouTubeChannelFeedReader = (
  channelId: string,
  options?: YouTubeChannelFeedReaderOptions,
) => Promise<YouTubeChannelFeed>;

/** Lê o feed público de um canal via `fetchSafe` (HTTPS, SSRF/timeout/tamanho). */
export async function readYouTubeChannelFeed(
  channelId: string,
  options: YouTubeChannelFeedReaderOptions = {},
): Promise<YouTubeChannelFeed> {
  if (!/^[A-Za-z0-9_-]{2,}$/.test(channelId)) {
    throw new ProviderError('channel_id inválido', 'INVALID_FEED');
  }
  const result = await fetchSafe(youtubeChannelFeedUrl(channelId), {
    resolveHosts: options.resolveHosts,
    signal: options.signal,
  });
  return parseYouTubeChannelFeed(result.body);
}

export interface YouTubeChannelsResponse {
  items?: Array<{
    id?: string | null;
    snippet?: YouTubeSnippet | null;
    contentDetails?: { relatedPlaylists?: { uploads?: string | null } | null } | null;
  }>;
}

export interface YouTubePlaylistItemsResponse {
  nextPageToken?: string | null;
  items?: Array<{
    snippet?: {
      title?: string | null;
      description?: string | null;
      publishedAt?: string | null;
      resourceId?: { videoId?: string | null } | null;
    } | null;
    contentDetails?: { videoId?: string | null } | null;
  }>;
}

/** Subset usado pelo watcher; todos os métodos são opcionais para facilitar injeção em testes. */
export interface YouTubeChannelApi {
  channelsList?(channelId: string): Promise<YouTubeChannelsResponse>;
  playlistItemsList?(request: {
    playlistId: string;
    maxResults: number;
    pageToken?: string;
  }): Promise<YouTubePlaylistItemsResponse>;
  videosList?(ids: string[]): Promise<YouTubeVideosResponse>;
}

/** Cliente real Data API v3: channels.list + playlistItems.list (+ videos.list). */
export function createYouTubeChannelApi(): YouTubeChannelApi {
  const youtube = google.youtube({ version: 'v3', auth: process.env.YOUTUBE_API_KEY });

  return {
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
    async channelsList(channelId) {
      try {
        const { data } = await youtube.channels.list({
          part: ['snippet', 'contentDetails'],
          id: [channelId],
        });
        return data as unknown as YouTubeChannelsResponse;
      } catch (error) {
        throw toProviderError(error, 'Falha em youtube.channels.list');
      }
    },
    async playlistItemsList(request) {
      try {
        const { data } = await youtube.playlistItems.list({
          part: ['snippet', 'contentDetails'],
          ...request,
        });
        return data as unknown as YouTubePlaylistItemsResponse;
      } catch (error) {
        throw toProviderError(error, 'Falha em youtube.playlistItems.list');
      }
    },
  };
}

export interface YouTubeChannelProviderDeps {
  api?: YouTubeChannelApi;
  readFeed?: YouTubeChannelFeedReader;
  resolveHosts?: (hostname: string) => Promise<string[]>;
}

function normalizeDeps(
  deps: YouTubeChannelApi | YouTubeChannelProviderDeps,
): YouTubeChannelProviderDeps {
  if (
    'channelsList' in deps ||
    'playlistItemsList' in deps ||
    'videosList' in deps ||
    'searchList' in deps
  ) {
    return { api: deps as YouTubeChannelApi };
  }
  return deps as unknown as YouTubeChannelProviderDeps;
}

function normalizeChannelIds(params: YouTubeChannelParams): string[] {
  const raw = [...(params.channelIds ?? []), ...(params.channelId ? [params.channelId] : [])];
  const ids = [...new Set(raw.map((id) => id.trim()).filter(Boolean))];
  if (ids.length === 0) {
    throw new ProviderError('channelId é obrigatório', 'INVALID_FEED');
  }
  return ids;
}

function reviveItems(items: CanonicalItem[]): CanonicalItem[] {
  return items.map((item) => ({
    ...item,
    ...(item.publishedAt ? { publishedAt: new Date(item.publishedAt) } : {}),
  }));
}

interface ChannelVideo {
  videoId: string;
  title: string;
  description: string;
  publishedAt?: Date;
  channelId: string;
  channelTitle?: string;
}

/** Watcher de canais: feed XML público e, opcionalmente, Data API v3 (uploads). */
export class YouTubeChannelProvider implements Provider<YouTubeChannelParams> {
  readonly id = 'YOUTUBE' as const;

  private readonly api?: YouTubeChannelApi;
  private readonly readFeed: YouTubeChannelFeedReader;

  constructor(
    deps: YouTubeChannelApi | YouTubeChannelProviderDeps = {},
    private readonly cache: Cache = new MemoryCache(),
  ) {
    const normalized = normalizeDeps(deps);
    this.api = normalized.api;
    this.readFeed =
      normalized.readFeed ??
      ((channelId, options) =>
        readYouTubeChannelFeed(channelId, {
          resolveHosts: normalized.resolveHosts ?? options?.resolveHosts,
          signal: options?.signal,
        }));
  }

  async discover(params: YouTubeChannelParams, context?: DiscoveryContext): Promise<CanonicalItem[]> {
    const channelIds = normalizeChannelIds(params);
    const maxResults = Math.max(1, Math.min(params.maxResults ?? 25, context?.max ?? 100));
    const key = `youtube-channel:${JSON.stringify({
      channelIds,
      source: params.source ?? 'feed',
      publishedAfter: params.publishedAfter,
      enrichDurations: params.enrichDurations ?? false,
      filters: params.filters ?? {},
      maxResults,
    })}`;
    const cached = await this.cache.get<CanonicalItem[]>(key);
    if (cached) return reviveItems(cached);

    const after = this.resolveAfter(params, context);
    const collected: ChannelVideo[] = [];
    const seen = new Set<string>();

    for (const channelId of channelIds) {
      try {
        const videos =
          this.useApi(params.source)
            ? await this.fromApi(channelId, maxResults, after, context)
            : await this.fromFeed(channelId, after);
        for (const video of videos) {
          if (seen.has(video.videoId)) continue;
          seen.add(video.videoId);
          collected.push(video);
        }
      } catch (error) {
        if (collected.length === 0) throw error;
        context?.onError?.(error, `youtube.channel:${channelId}`);
      }
    }

    const durations = await this.loadDurations(collected, params, context);
    const filters = params.filters ?? {};
    const excluded = (filters.excludeTerms ?? []).map((term) => term.toLowerCase());
    const items: CanonicalItem[] = [];
    const fingerprints = new Set<string>();

    for (const video of collected.slice(0, maxResults)) {
      const url = `https://www.youtube.com/watch?v=${video.videoId}`;
      const itemFingerprint = fingerprint('YOUTUBE', video.videoId, url);
      if (fingerprints.has(itemFingerprint)) continue;
      fingerprints.add(itemFingerprint);

      const title = video.title || video.videoId;
      const lowerTitle = title.toLowerCase();
      if (excluded.some((term) => lowerTitle.includes(term))) continue;
      const durationSec = durations.get(video.videoId);
      if (filters.allowShorts === false && (durationSec ?? 61) <= 60) continue;
      if (filters.minDurationSec !== undefined && (durationSec ?? 0) < filters.minDurationSec) continue;
      if (filters.maxDurationSec !== undefined && durationSec !== undefined) {
        if (durationSec > filters.maxDurationSec) continue;
      }

      items.push({
        fingerprint: itemFingerprint,
        provider: 'YOUTUBE',
        externalId: video.videoId,
        type: 'VIDEO',
        title,
        url,
        ...(durationSec === undefined ? {} : { durationSec }),
        ...(video.publishedAt ? { publishedAt: video.publishedAt } : {}),
        payload: {
          channelId: video.channelId,
          channelTitle: video.channelTitle ?? '',
          description: video.description,
        },
      });
    }

    await this.cache.set(key, items, CACHE_TTL_SECONDS);
    return items;
  }

  private resolveAfter(params: YouTubeChannelParams, context?: DiscoveryContext): Date | undefined {
    const configured = parsePublishedAfter(params.publishedAfter);
    if (configured && context?.since) {
      return new Date(Math.max(configured.getTime(), context.since.getTime()));
    }
    return configured ?? context?.since;
  }

  private useApi(source: YouTubeChannelSource | undefined): boolean {
    if (source === 'api') {
      if (!this.api?.channelsList || !this.api.playlistItemsList) {
        throw new ProviderError('YouTube Data API não configurada', 'UPSTREAM_ERROR');
      }
      return true;
    }
    return source === 'auto' && Boolean(this.api?.channelsList && this.api.playlistItemsList);
  }

  private async fromFeed(
    channelId: string,
    after: Date | undefined,
  ): Promise<ChannelVideo[]> {
    const feed = await this.readFeed(channelId);
    return feed.entries
      .filter((entry) => Boolean(entry.videoId))
      .map((entry) => {
        const publishedAt = entry.publishedAt ? new Date(entry.publishedAt) : undefined;
        return {
          videoId: entry.videoId as string,
          title: entry.title ?? entry.videoId ?? '',
          description: entry.description ?? '',
          ...(publishedAt && !Number.isNaN(publishedAt.getTime()) ? { publishedAt } : {}),
          channelId: entry.channelId ?? channelId,
          ...(feed.title ? { channelTitle: feed.title } : {}),
        };
      })
      .filter((video) => !after || !video.publishedAt || video.publishedAt >= after);
  }

  private async fromApi(
    channelId: string,
    maxResults: number,
    after: Date | undefined,
    context?: DiscoveryContext,
  ): Promise<ChannelVideo[]> {
    const response = await this.api!.channelsList!(channelId);
    await context?.onQuota?.(1);
    const channel = response.items?.[0];
    const playlistId = channel?.contentDetails?.relatedPlaylists?.uploads;
    if (!playlistId) {
      throw new ProviderError(`Canal ${channelId} sem playlist de uploads`, 'UPSTREAM_ERROR');
    }

    const channelTitle = channel?.snippet?.title ?? undefined;
    const videos: ChannelVideo[] = [];
    let pageToken: string | undefined;

    for (let page = 0; page < 10 && videos.length < maxResults; page += 1) {
      const result = await this.api!.playlistItemsList!({
        playlistId,
        maxResults: Math.min(50, maxResults - videos.length),
        pageToken,
      });
      await context?.onQuota?.(1);
      for (const entry of result.items ?? []) {
        const videoId = entry.contentDetails?.videoId ?? entry.snippet?.resourceId?.videoId;
        if (!videoId) continue;
        const publishedAt = entry.snippet?.publishedAt
          ? new Date(entry.snippet.publishedAt)
          : undefined;
        if (after && (!publishedAt || publishedAt < after)) continue;
        videos.push({
          videoId,
          title: entry.snippet?.title ?? videoId,
          description: entry.snippet?.description ?? '',
          ...(publishedAt && !Number.isNaN(publishedAt.getTime()) ? { publishedAt } : {}),
          channelId,
          ...(channelTitle ? { channelTitle } : {}),
        });
      }
      if (!result.nextPageToken) break;
      pageToken = result.nextPageToken;
    }

    return videos;
  }

  private async loadDurations(
    videos: ChannelVideo[],
    params: YouTubeChannelParams,
    context?: DiscoveryContext,
  ): Promise<Map<string, number>> {
    const durations = new Map<string, number>();
    const filters = params.filters ?? {};
    const needsDurations =
      params.enrichDurations === true ||
      filters.minDurationSec !== undefined ||
      filters.maxDurationSec !== undefined ||
      filters.allowShorts === false;
    if (!needsDurations || !this.api?.videosList || videos.length === 0) return durations;

    for (let index = 0; index < videos.length; index += 50) {
      const ids = videos.slice(index, index + 50).map((video) => video.videoId);
      const response = await this.api.videosList(ids);
      await context?.onQuota?.(1);
      for (const video of response.items ?? []) {
        const duration = parseIsoDuration(video.contentDetails?.duration);
        if (video.id && duration !== undefined) durations.set(video.id, duration);
      }
    }

    return durations;
  }
}
