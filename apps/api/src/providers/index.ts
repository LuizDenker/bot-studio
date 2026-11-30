import { type Cache, createCache } from './cache';
import { ITunesProvider } from './itunes';
import { PodcastDiscoverProvider } from './podcast-discover';
import { PodcastIndexProvider } from './podcast-index';
import { PodcastWatchProvider } from './podcast-watch';
import { RssAggregateProvider } from './rss-aggregate';
import { createSpotifyApi, SpotifySearchProvider, type SpotifyApi } from './spotify';
import {
  createYouTubeChannelApi,
  YouTubeChannelProvider,
  type YouTubeChannelApi,
} from './youtube-channel';
import { YouTubeSearchProvider, type YouTubeApi } from './youtube';

export interface ProviderDeps {
  cache?: Cache;
  resolveHosts?: (hostname: string) => Promise<string[]>;
  youtubeApi?: YouTubeApi;
  youtubeChannelApi?: YouTubeChannelApi;
  youtubeApiKey?: string;
  podcastIndexApiKey?: string;
  podcastIndexApiSecret?: string;
  itunesCountry?: string;
  spotifyApi?: SpotifyApi;
}

export interface ProviderRegistry {
  'youtube.search': YouTubeSearchProvider;
  'youtube.channel': YouTubeChannelProvider;
  'podcast.discover': PodcastDiscoverProvider;
  'podcast.watch': PodcastWatchProvider;
  'rss.aggregate': RssAggregateProvider;
  'spotify.search': SpotifySearchProvider;
}

export function createProviderRegistry(deps: ProviderDeps = {}): ProviderRegistry {
  const cache = deps.cache ?? createCache();
  const podcastIndex = new PodcastIndexProvider(
    {
      resolveHosts: deps.resolveHosts,
      apiKey: deps.podcastIndexApiKey,
      apiSecret: deps.podcastIndexApiSecret,
    },
    cache,
  );
  const itunes = new ITunesProvider(
    { resolveHosts: deps.resolveHosts, country: deps.itunesCountry },
    cache,
  );
  const apiKey = deps.youtubeApiKey ?? process.env.YOUTUBE_API_KEY;
  const channelApi =
    deps.youtubeChannelApi ?? (apiKey ? createYouTubeChannelApi() : undefined);

  return {
    'youtube.search': new YouTubeSearchProvider(deps.youtubeApi, cache),
    'youtube.channel': new YouTubeChannelProvider(
      { api: channelApi, resolveHosts: deps.resolveHosts },
      cache,
    ),
    'podcast.discover': new PodcastDiscoverProvider(podcastIndex, itunes),
    'podcast.watch': new PodcastWatchProvider({ resolveHosts: deps.resolveHosts }, cache),
    'rss.aggregate': new RssAggregateProvider({ resolveHosts: deps.resolveHosts }, cache),
    'spotify.search': new SpotifySearchProvider(
      deps.spotifyApi ?? createSpotifyApi(undefined, deps.resolveHosts),
      cache,
    ),
  };
}

export * from './cache';
export * from './errors';
export * from './http';
export * from './itunes';
export * from './podcast-discover';
export * from './podcast-index';
export * from './podcast-watch';
export * from './rss';
export * from './rss-aggregate';
export * from './spotify';
export * from './youtube';
export * from './youtube-channel';
