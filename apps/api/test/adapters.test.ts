import type { CanonicalItem } from '@bothub/shared';
import type { PrismaClient } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import {
  RegistrationAdapter,
  SpotifyPlaylistAdapter,
  YouTubePlaylistAdapter,
  createSpotifyAccessTokenProvider,
  createTargetAdapters,
  type SpotifyPlaylistClient,
  type YouTubePlaylistClient,
} from '../src/adapters';
import { decryptSecret, encryptSecret } from '../src/auth/crypto';
import type { OAuthClient } from '../src/auth/oauth-client';

const item: CanonicalItem = {
  fingerprint: 'fp-1',
  provider: 'YOUTUBE',
  externalId: 'dQw4w9WgXcQ',
  type: 'VIDEO',
  title: 'Vídeo',
  url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
};

describe('YouTubePlaylistAdapter', () => {
  it('cria a playlist uma vez e adiciona o vídeo, cobrando 50 unidades de cota', async () => {
    const calls: string[] = [];
    const client: YouTubePlaylistClient = {
      async ensurePlaylist(config) {
        calls.push(`playlist:${config.title}`);
        return 'PL123';
      },
      async addVideo(playlistId, videoId) {
        calls.push(`video:${playlistId}:${videoId}`);
        return 'item-1';
      },
    };
    const adapter = new YouTubePlaylistAdapter(client);

    expect(adapter.quotaCost).toBe(50);
    await expect(adapter.add(item, { title: 'Synthwave', accountId: 'acc-1' })).resolves.toEqual({
      status: 'ADDED',
      externalId: 'item-1',
    });
    expect(calls).toEqual(['playlist:Synthwave', 'video:PL123:dQw4w9WgXcQ']);
  });

  it('extrai o videoId da URL quando o item não tem externalId', async () => {
    let received = '';
    const adapter = new YouTubePlaylistAdapter({
      async ensurePlaylist() {
        return 'PL123';
      },
      async addVideo(_playlistId, videoId) {
        received = videoId;
        return 'item-2';
      },
    });

    await adapter.add({ ...item, externalId: undefined }, { playlistId: 'PL123' });
    expect(received).toBe('dQw4w9WgXcQ');
  });

  it('marca FAILED quando não há ID de vídeo', async () => {
    const adapter = new YouTubePlaylistAdapter({
      async ensurePlaylist() {
        return 'PL123';
      },
      async addVideo() {
        return 'não deveria ser chamado';
      },
    });

    await expect(
      adapter.add({ ...item, externalId: undefined, url: 'https://example.com' }, {}),
    ).resolves.toMatchObject({ status: 'FAILED' });
  });
});

describe('createTargetAdapters', () => {
  it('registra adaptadores para todos os destinos de saída', () => {
    const adapters = createTargetAdapters();

    expect(Object.keys(adapters).sort()).toEqual(
      ['M3U', 'M3U8', 'OPML', 'RSS_FEED', 'XSPF'].sort(),
    );
    expect(adapters.M3U8).toBeInstanceOf(RegistrationAdapter);
  });

  it('inclui o YouTube quando há cliente configurado', () => {
    const adapters = createTargetAdapters({
      async ensurePlaylist() {
        return 'PL123';
      },
      async addVideo() {
        return 'item-1';
      },
    });

    expect(adapters.YOUTUBE_PLAYLIST).toBeInstanceOf(YouTubePlaylistAdapter);
  });

  it('inclui o Spotify quando há cliente configurado', () => {
    const adapters = createTargetAdapters(undefined, {
      async ensurePlaylist() {
        return 'PL-SPOTIFY';
      },
      async addItems() {
        return 'snapshot-1';
      },
    });

    expect(adapters.SPOTIFY_PLAYLIST).toBeInstanceOf(SpotifyPlaylistAdapter);
  });
});

describe('SpotifyPlaylistAdapter', () => {
  const spotifyItem: CanonicalItem = {
    fingerprint: 'fp-spotify',
    provider: 'SPOTIFY',
    externalId: 'track-1',
    type: 'TRACK',
    title: 'Faixa',
    url: 'https://open.spotify.com/track/track-1',
  };

  it('envia URIs spotify:track e spotify:episode', async () => {
    const uris: string[][] = [];
    const client: SpotifyPlaylistClient = {
      async ensurePlaylist(config) {
        expect(config).toMatchObject({ accountId: 'acc-1' });
        return 'PL-SPOTIFY';
      },
      async addItems(playlistId, items) {
        expect(playlistId).toBe('PL-SPOTIFY');
        uris.push(items);
        return 'snapshot-1';
      },
    };
    const adapter = new SpotifyPlaylistAdapter(client);

    await expect(adapter.add(spotifyItem, { accountId: 'acc-1' })).resolves.toEqual({
      status: 'ADDED',
      externalId: 'snapshot-1',
    });
    await expect(
      adapter.add(
        { ...spotifyItem, type: 'EPISODE', externalId: 'episode-1' },
        { accountId: 'acc-1' },
      ),
    ).resolves.toMatchObject({ status: 'ADDED' });
    expect(uris).toEqual([['spotify:track:track-1'], ['spotify:episode:episode-1']]);
  });

  it('extrai a URI da URL quando não há externalId e marca FAILED sem ID', async () => {
    let received = '';
    const adapter = new SpotifyPlaylistAdapter({
      async ensurePlaylist() {
        return 'PL-SPOTIFY';
      },
      async addItems(_playlistId, uris) {
        received = uris[0] ?? '';
        return 'snapshot-1';
      },
    });

    await adapter.add(
      {
        ...spotifyItem,
        type: 'EPISODE',
        externalId: undefined,
        url: 'https://open.spotify.com/episode/ep-1',
      },
      {},
    );
    expect(received).toBe('spotify:episode:ep-1');
    await expect(
      adapter.add({ ...spotifyItem, externalId: undefined, url: 'https://example.com' }, {}),
    ).resolves.toMatchObject({ status: 'FAILED' });
  });
});

describe('createSpotifyAccessTokenProvider', () => {
  const key = Buffer.from('b'.repeat(32), 'utf8');

  it('renova automaticamente um token vencido e persiste o refresh rotacionado', async () => {
    const access = encryptSecret('spotify-expired', key);
    const refresh = encryptSecret('spotify-refresh', key);
    const account = {
      id: 'acc-1',
      provider: 'SPOTIFY',
      accessToken: access.ciphertext,
      tokenIv: access.iv,
      tokenTag: access.tag,
      refreshToken: refresh.ciphertext,
      refreshTokenIv: refresh.iv,
      refreshTokenTag: refresh.tag,
      expiresAt: new Date(Date.now() - 60_000),
    };
    const state: { updated?: Record<string, unknown> } = {};
    const db = {
      oAuthAccount: {
        findFirst: async () => account,
        findUnique: async () => account,
        update: async ({ data }: { data: Record<string, unknown> }) => {
          state.updated = data;
          Object.assign(account, data);
          return account;
        },
      },
    } as unknown as PrismaClient;
    const oauthClient: OAuthClient = {
      generateAuthUrl: () => 'https://accounts.spotify.com/authorize',
      exchangeCode: async () => ({
        accessToken: null,
        refreshToken: null,
        scope: null,
        expiryDate: null,
      }),
      async refresh(refreshToken) {
        expect(refreshToken).toBe('spotify-refresh');
        return {
          accessToken: 'spotify-renewed',
          refreshToken: 'spotify-refresh-new',
          scope: 'playlist-modify-private',
          expiryDate: Date.now() + 3_600_000,
        };
      },
      revoke: async () => {},
    };

    const getToken = createSpotifyAccessTokenProvider({
      db,
      getEncryptionKey: () => key,
      oauthClientFactory: (provider) => {
        expect(provider).toBe('SPOTIFY');
        return oauthClient;
      },
    });

    expect(await getToken('acc-1', { ownerUserId: 'owner-1' })).toBe('spotify-renewed');
    expect(state.updated).toBeDefined();
    const saved = decryptSecret(
      {
        ciphertext: state.updated?.accessToken as string,
        iv: state.updated?.tokenIv as string,
        tag: state.updated?.tokenTag as string,
      },
      key,
    );
    expect(saved).toBe('spotify-renewed');
    expect(
      decryptSecret(
        {
          ciphertext: state.updated?.refreshToken as string,
          iv: state.updated?.refreshTokenIv as string,
          tag: state.updated?.refreshTokenTag as string,
        },
        key,
      ),
    ).toBe('spotify-refresh-new');
  });

  it('rejeita uma conta de outro provider', async () => {
    const access = encryptSecret('token', key);
    const db = {
      oAuthAccount: {
        findFirst: async () => ({
          id: 'acc-youtube',
          provider: 'YOUTUBE',
          accessToken: access.ciphertext,
          tokenIv: access.iv,
          tokenTag: access.tag,
          expiresAt: new Date(Date.now() + 60_000),
        }),
      },
    } as unknown as PrismaClient;

    await expect(
      createSpotifyAccessTokenProvider({ db, getEncryptionKey: () => key })('acc-youtube', {
        ownerUserId: 'owner-1',
      }),
    ).rejects.toThrow('Conta SPOTIFY não conectada');
  });

  it('não usa uma conta de outro usuário mesmo com accountId explícito', async () => {
    const db = {
      oAuthAccount: {
        findFirst: async ({ where }: { where: Record<string, unknown> }) => {
          expect(where).toMatchObject({ id: 'acc-estranha', userId: 'owner-1' });
          return null;
        },
      },
    } as unknown as PrismaClient;

    await expect(
      createSpotifyAccessTokenProvider({ db, getEncryptionKey: () => key })('acc-estranha', {
        ownerUserId: 'owner-1',
      }),
    ).rejects.toThrow('Conta SPOTIFY não conectada');
  });
});
