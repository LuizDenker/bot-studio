import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  createProviderRegistry,
  createSpotifyApi,
  fetchSafe,
  parseYouTubeChannelFeed,
  podcastIndexHeaders,
  ProviderError,
  SpotifySearchProvider,
  YouTubeChannelProvider,
  youtubeChannelFeedUrl,
  YouTubeSearchProvider,
  type YouTubeApi,
  type YouTubeChannelApi,
} from '../src/providers';
import { MemoryCache } from '../src/providers/cache';
import { PodcastWatchProvider } from '../src/providers/podcast-watch';
import { RssAggregateProvider } from '../src/providers/rss-aggregate';
import {
  itunesResponse,
  podcastIndexResponse,
  rssFixture,
  youtubeSearchPage1,
  youtubeSearchPage2,
  youtubeVideos,
} from './fixtures/providers';
import {
  youtubeChannelApiResponse,
  youtubeChannelFeedXml,
  youtubeChannelVideosResponse,
  youtubePlaylistItemsResponse,
} from './fixtures/youtube-channel';

const server = setupServer();
const publicResolver = async (): Promise<string[]> => ['93.184.216.34'];

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

describe('youtube.search', () => {
  it('pagina, aplica filtros e reporta a cota', async () => {
    const requests: Array<{ pageToken?: string; maxResults: number; publishedAfter?: string }> = [];
    const api: YouTubeApi = {
      async searchList(request) {
        requests.push(request);
        return request.pageToken ? youtubeSearchPage2 : youtubeSearchPage1;
      },
      async videosList(ids) {
        expect(ids).toEqual(['vid-1', 'vid-2', 'vid-3']);
        return youtubeVideos;
      },
    };
    const provider = new YouTubeSearchProvider(api, new MemoryCache());
    const quota: number[] = [];

    const items = await provider.discover(
      {
        query: 'synthwave',
        maxResults: 3,
        filters: { minDurationSec: 120, excludeTerms: ['cover'], allowShorts: false },
      },
      {
        since: new Date('2026-11-01T00:00:00Z'),
        onQuota: (units) => {
          quota.push(units);
        },
      },
    );

    expect(items.map((item) => item.externalId)).toEqual(['vid-1']);
    expect(items[0]).toMatchObject({
      provider: 'YOUTUBE',
      type: 'VIDEO',
      title: 'Synthwave night drive',
      durationSec: 200,
      fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    expect(requests).toHaveLength(2);
    expect(requests[0]?.publishedAfter).toBe('2026-11-01T00:00:00.000Z');
    expect(requests[1]?.pageToken).toBe('page-2');
    expect(quota).toEqual([100, 100, 1]);
  });

  it('reutiliza resultado do cache por 24h', async () => {
    let searches = 0;
    const api: YouTubeApi = {
      async searchList() {
        searches += 1;
        return youtubeSearchPage1;
      },
      async videosList() {
        return youtubeVideos;
      },
    };
    const provider = new YouTubeSearchProvider(api, new MemoryCache());
    const params = { query: 'synthwave', maxResults: 2 };

    const first = await provider.discover(params);
    const second = await provider.discover(params);

    expect(second).toEqual(first);
    expect(searches).toBe(1);
  });

  it('mapeia quotaExceeded para ProviderError', async () => {
    const api: YouTubeApi = {
      async searchList() {
        throw {
          status: 403,
          response: { status: 403, data: { error: { errors: [{ reason: 'quotaExceeded' }] } } },
        };
      },
      async videosList() {
        return {};
      },
    };

    await expect(
      new YouTubeSearchProvider(api, new MemoryCache()).discover({ query: 'synthwave' }),
    ).rejects.toMatchObject({ code: 'QUOTA_EXCEEDED' });
  });
});

describe('podcast.discover', () => {
  it('combina Podcast Index e iTunes removendo feeds repetidos', async () => {
    server.use(
      http.get('https://api.podcastindex.org/api/2.0/search/byterm', ({ request }) => {
        const timestamp = Number(request.headers.get('x-api-timestamp'));
        expect(request.headers.get('x-api-key')).toBe('key');
        expect(request.headers.get('x-api-signature')).toBe(
          podcastIndexHeaders(request.url, 'key', 'secret', timestamp)['X-API-Signature'],
        );
        return HttpResponse.json(podcastIndexResponse);
      }),
      http.get('https://itunes.apple.com/search', () => HttpResponse.json(itunesResponse)),
    );

    const providers = createProviderRegistry({
      cache: new MemoryCache(),
      resolveHosts: publicResolver,
      podcastIndexApiKey: 'key',
      podcastIndexApiSecret: 'secret',
    });
    const items = await providers['podcast.discover'].discover({
      term: 'tech',
      source: 'both',
      maxResults: 10,
    });

    expect(items.map((item) => item.provider)).toEqual(['PODCAST_INDEX', 'ITUNES']);
    expect(items[0]).toMatchObject({
      type: 'EPISODE',
      title: 'Podcast Index Tech',
      payload: { kind: 'PODCAST_FEED', feedUrl: 'https://feeds.example.com/tech.xml' },
    });
    expect(items[1]?.title).toBe('iTunes Tech');
  });

  it('sinaliza 429 do Podcast Index', async () => {
    server.use(
      http.get('https://api.podcastindex.org/api/2.0/search/byterm', () =>
        new HttpResponse(null, { status: 429 }),
      ),
    );
    const providers = createProviderRegistry({
      cache: new MemoryCache(),
      resolveHosts: publicResolver,
      podcastIndexApiKey: 'key',
      podcastIndexApiSecret: 'secret',
    });

    await expect(
      providers['podcast.discover'].discover({ term: 'tech', source: 'podcast_index' }),
    ).rejects.toMatchObject({ code: 'RATE_LIMITED' });
  });
});

describe('podcast.watch', () => {
  const feedUrl = 'https://feeds.example.com/tech.xml';

  it('filtra episódios por data, enclosure e duração', async () => {
    server.use(
      http.get(feedUrl, () =>
        new HttpResponse(rssFixture(), { headers: { 'content-type': 'application/rss+xml' } }),
      ),
    );
    const provider = new PodcastWatchProvider(
      { resolveHosts: publicResolver },
      new MemoryCache(),
    );

    const items = await provider.discover(
      {
        feedUrl,
        since: 'lastRun',
        maxPerRun: 5,
        filters: { minDurationSec: 300, requireEnclosure: true },
      },
      { since: new Date('2026-11-20T00:00:00Z') },
    );

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      provider: 'RSS',
      externalId: 'pod-1',
      durationSec: 3723,
      url: 'https://cdn.example.com/ep1.mp3',
      payload: {
        itunesEpisode: '42',
        feedUrl,
        link: 'https://feeds.example.com/ep-1',
        enclosureType: 'audio/mpeg',
      },
    });
    expect(items[0]?.publishedAt).toEqual(new Date('2026-11-25T10:00:00Z'));
  });

  it('rejeita feed inválido', async () => {
    server.use(http.get(feedUrl, () => new HttpResponse('não é xml')));
    const provider = new PodcastWatchProvider(
      { resolveHosts: publicResolver },
      new MemoryCache(),
    );

    await expect(provider.discover({ feedUrl, since: 'all' })).rejects.toMatchObject({
      code: 'INVALID_FEED',
    });
  });
});

describe('rss.aggregate', () => {
  it('agrega feeds, deduplica e reporta falha parcial', async () => {
    server.use(
      http.get('https://feeds.example.com/a.xml', () => new HttpResponse(rssFixture())),
      http.get('https://feeds.example.com/b.xml', () =>
        new HttpResponse(rssFixture({ title: 'Outro feed' })),
      ),
      http.get('https://feeds.example.com/broken.xml', () => new HttpResponse('não é xml')),
    );
    const providers = createProviderRegistry({
      cache: new MemoryCache(),
      resolveHosts: publicResolver,
    });
    const errors: string[] = [];

    const items = await providers['rss.aggregate'].discover(
      {
        feeds: [
          'https://feeds.example.com/a.xml',
          'https://feeds.example.com/b.xml',
          'https://feeds.example.com/broken.xml',
        ],
        maxPerFeed: 10,
      },
      { onError: (_error, source) => errors.push(source ?? 'desconhecido') },
    );

    expect(items).toHaveLength(3);
    expect(new Set(items.map((item) => item.fingerprint)).size).toBe(3);
    expect(errors).toEqual(['https://feeds.example.com/broken.xml']);
  });

  it('falha quando nenhum feed pode ser lido', async () => {
    server.use(
      http.get('https://feeds.example.com/broken.xml', () => new HttpResponse('não é xml')),
    );

    await expect(
      new RssAggregateProvider({ resolveHosts: publicResolver }, new MemoryCache()).discover({
        feeds: ['https://feeds.example.com/broken.xml'],
      }),
    ).rejects.toMatchObject({ code: 'INVALID_FEED' });
  });
});

describe('fetchSafe (SSRF)', () => {
  it('bloqueia http, loopback e hosts que resolvem para IP privado', async () => {
    await expect(fetchSafe('http://example.com/x')).rejects.toMatchObject({ code: 'SSRF_BLOCKED' });
    await expect(fetchSafe('https://127.0.0.1/x')).rejects.toMatchObject({ code: 'SSRF_BLOCKED' });
    await expect(
      fetchSafe('https://example.com/x', { resolveHosts: async () => ['10.0.0.5'] }),
    ).rejects.toMatchObject({ code: 'SSRF_BLOCKED' });
  });

  it('valida o destino de redirecionamentos', async () => {
    server.use(
      http.get('https://redirect.example.com/start', () =>
        HttpResponse.redirect('https://169.254.169.254/latest/meta-data', 302),
      ),
    );

    await expect(
      fetchSafe('https://redirect.example.com/start', { resolveHosts: publicResolver }),
    ).rejects.toMatchObject({ code: 'SSRF_BLOCKED' });
  });
});

describe('spotify.search', () => {
  it('busca tracks e episódios na API real e normaliza para CanonicalItem', async () => {
    let requests = 0;
    server.use(
      http.get('https://api.spotify.com/v1/search', ({ request }) => {
        requests += 1;
        expect(request.headers.get('authorization')).toBe('Bearer test-token');
        const query = new URL(request.url).searchParams;
        expect(query.get('q')).toBe('synthwave');
        expect(query.get('type')).toBe('track,episode');
        expect(query.get('market')).toBe('BR');
        return HttpResponse.json({
          tracks: {
            next: null,
            items: [
              {
                id: 'track-1',
                name: 'Faixa nova',
                uri: 'spotify:track:track-1',
                duration_ms: 185_000,
                external_urls: { spotify: 'https://open.spotify.com/track/track-1' },
                artists: [{ name: 'Artista' }],
                album: { name: 'Álbum', release_date: '2026-11-20' },
              },
            ],
          },
          episodes: {
            next: null,
            items: [
              {
                id: 'episode-1',
                name: 'Episódio novo',
                uri: 'spotify:episode:episode-1',
                duration_ms: 1_500_000,
                release_date: '2026-11-21',
                external_urls: { spotify: 'https://open.spotify.com/episode/episode-1' },
              },
            ],
          },
        });
      }),
    );

    const api = createSpotifyApi(async () => 'test-token', publicResolver);
    const provider = new SpotifySearchProvider(api, new MemoryCache());
    const items = await provider.discover({ query: 'synthwave', market: 'BR', maxResults: 2 });

    expect(items).toHaveLength(2);
    expect(items.map((item) => item.type)).toEqual(['TRACK', 'EPISODE']);
    expect(items[0]).toMatchObject({
      provider: 'SPOTIFY',
      externalId: 'track-1',
      durationSec: 185,
      payload: { uri: 'spotify:track:track-1', artist: 'Artista', album: 'Álbum' },
    });
    expect(items[1]).toMatchObject({
      provider: 'SPOTIFY',
      externalId: 'episode-1',
      durationSec: 1500,
      payload: { uri: 'spotify:episode:episode-1' },
    });

    // Cache em memória evita uma segunda chamada à API.
    await provider.discover({ query: 'synthwave', market: 'BR', maxResults: 2 });
    expect(requests).toBe(1);
  });

  it('registra spotify.search no registry com o provider SPOTIFY', () => {
    const registry = createProviderRegistry({
      cache: new MemoryCache(),
      spotifyApi: { search: async () => ({ tracks: { items: [], next: null } }) },
    });
    expect(registry['spotify.search'].id).toBe('SPOTIFY');
  });
});

describe('youtube.channel', () => {
  it('faz parse do feed Atom e extrai yt:videoId', async () => {
    const feed = await parseYouTubeChannelFeed(youtubeChannelFeedXml());

    expect(feed.channelId).toBe('UC123');
    expect(feed.title).toBe('Canal Teste');
    expect(feed.entries).toHaveLength(2);
    expect(feed.entries[0]).toMatchObject({
      videoId: 'vid-1',
      channelId: 'UC123',
      title: 'Vídeo Um',
      link: 'https://www.youtube.com/watch?v=vid-1',
      publishedAt: '2026-11-20T12:00:00.000Z',
      description: 'Descrição do vídeo um',
    });
  });

  it('rejeita XML inválido como INVALID_FEED', async () => {
    await expect(parseYouTubeChannelFeed('<feed><entry>')).rejects.toMatchObject({
      code: 'INVALID_FEED',
    });
  });

  it('normaliza o feed em CanonicalItem sem consumir cota', async () => {
    const provider = new YouTubeChannelProvider(
      {
        readFeed: async (channelId) => parseYouTubeChannelFeed(youtubeChannelFeedXml(channelId)),
      },
      new MemoryCache(),
    );
    const quota: number[] = [];
    const items = await provider.discover(
      { channelId: 'UC123', maxResults: 10 },
      {
        onQuota: (units) => {
          quota.push(units);
        },
      },
    );

    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      provider: 'YOUTUBE',
      externalId: 'vid-1',
      type: 'VIDEO',
      title: 'Vídeo Um',
      url: 'https://www.youtube.com/watch?v=vid-1',
      payload: {
        channelId: 'UC123',
        channelTitle: 'Canal Teste',
        description: 'Descrição do vídeo um',
      },
    });
    expect(items[0]?.publishedAt).toBeInstanceOf(Date);
    expect(quota).toEqual([]);
  });

  it('aplica publishedAfter e excludeTerms ao feed', async () => {
    const provider = new YouTubeChannelProvider(
      {
        readFeed: async (channelId) => parseYouTubeChannelFeed(youtubeChannelFeedXml(channelId)),
      },
      new MemoryCache(),
    );

    const recentes = await provider.discover({
      channelId: 'UC123',
      publishedAfter: '2026-11-21T00:00:00Z',
    });
    expect(recentes.map((item) => item.externalId)).toEqual(['vid-2']);

    const filtrados = await provider.discover({
      channelId: 'UC123',
      filters: { excludeTerms: ['dois'] },
    });
    expect(filtrados.map((item) => item.externalId)).toEqual(['vid-1']);
  });

  it('monitora vários canais e preserva itens quando um feed falha', async () => {
    const errors: string[] = [];
    const provider = new YouTubeChannelProvider(
      {
        readFeed: async (channelId) => {
          if (channelId === 'BAD') throw new ProviderError('feed indisponível', 'UPSTREAM_ERROR');
          return parseYouTubeChannelFeed(youtubeChannelFeedXml(channelId));
        },
      },
      new MemoryCache(),
    );

    const items = await provider.discover(
      { channelIds: ['UC123', 'BAD'] },
      { onError: (error) => errors.push(String(error)) },
    );

    expect(items.map((item) => item.externalId)).toEqual(['vid-1', 'vid-2']);
    expect(errors).toHaveLength(1);
  });

  it('usa channels.list + playlistItems.list e reporta cota quando source=api', async () => {
    const calls = { channels: 0, playlist: 0, videos: 0 };
    const api: YouTubeChannelApi = {
      async channelsList() {
        calls.channels += 1;
        return youtubeChannelApiResponse;
      },
      async playlistItemsList(request) {
        calls.playlist += 1;
        expect(request.playlistId).toBe('UU123');
        return youtubePlaylistItemsResponse;
      },
      async videosList(ids) {
        calls.videos += 1;
        expect(ids).toEqual(['api-vid-1']);
        return youtubeChannelVideosResponse;
      },
    };
    const provider = new YouTubeChannelProvider({ api }, new MemoryCache());
    const quota: number[] = [];

    const items = await provider.discover(
      { channelId: 'UC123', source: 'api', enrichDurations: true },
      {
        onQuota: (units) => {
          quota.push(units);
        },
      },
    );

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      externalId: 'api-vid-1',
      durationSec: 253,
      payload: { channelId: 'UC123', channelTitle: 'Canal Teste' },
    });
    expect(calls).toEqual({ channels: 1, playlist: 1, videos: 1 });
    expect(quota).toEqual([1, 1, 1]);
  });

  it('lê o feed real da URL pública via fetchSafe', async () => {
    const url = youtubeChannelFeedUrl('UC999');
    server.use(
      http.get(url, () =>
        new HttpResponse(youtubeChannelFeedXml('UC999'), {
          headers: { 'content-type': 'application/atom+xml' },
        }),
      ),
    );
    const provider = new YouTubeChannelProvider(
      { resolveHosts: publicResolver },
      new MemoryCache(),
    );

    const items = await provider.discover({ channelId: 'UC999' });

    expect(items.map((item) => item.externalId)).toEqual(['vid-1', 'vid-2']);
    expect(items[0]?.payload).toMatchObject({ channelId: 'UC999' });
  });

  it('registra youtube.channel no registry', () => {
    const registry = createProviderRegistry({ cache: new MemoryCache() });
    expect(registry['youtube.channel'].id).toBe('YOUTUBE');
  });
});
