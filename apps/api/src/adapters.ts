import type { AddResult, CanonicalItem, TargetAdapter } from '@bothub/core';
import type { TargetKind } from '@bothub/shared';
import { Provider, type PrismaClient } from '@prisma/client';
import { google } from 'googleapis';
import { decryptSecret, encryptSecret, loadEncryptionKey } from './auth/crypto';
import {
  createGoogleOAuthClient,
  createSpotifyOAuthClient,
  type OAuthClient,
  type OAuthClientFactory,
} from './auth/oauth-client';
import type { ConnectionProvider } from './auth/stores';
import { env } from './env';
import { toProviderError } from './providers/errors';
import { fetchSafe } from './providers/http';

export interface YouTubePlaylistConfig extends TokenScope {
  title?: string;
  description?: string;
  privacyStatus?: 'private' | 'public' | 'unlisted';
  playlistId?: string;
  accountId?: string | null;
}

export interface YouTubePlaylistClient {
  ensurePlaylist(config: YouTubePlaylistConfig): Promise<string>;
  addVideo(
    playlistId: string,
    videoId: string,
    accountId?: string | null,
    scope?: TokenScope,
  ): Promise<string>;
}

function videoIdFromItem(item: CanonicalItem): string | null {
  if (item.externalId) return item.externalId;
  const match = /[?&]v=([\w-]{11})/.exec(item.url);
  return match?.[1] ?? null;
}

/** Destino real: cria (uma vez) a playlist e adiciona o vídeo via YouTube Data API. */
export class YouTubePlaylistAdapter implements TargetAdapter {
  readonly kind = 'YOUTUBE_PLAYLIST' as const;
  readonly quotaCost = 50;

  constructor(private readonly client: YouTubePlaylistClient) {}

  async add(item: CanonicalItem, config: Record<string, unknown>): Promise<AddResult> {
    const videoId = videoIdFromItem(item);
    if (!videoId) return { status: 'FAILED', message: 'Item sem ID de vídeo' };
    const accountId = typeof config.accountId === 'string' ? config.accountId : null;
    const scope: TokenScope = {
      ownerUserId: typeof config.ownerUserId === 'string' ? config.ownerUserId : undefined,
    };
    const playlistId = await this.client.ensurePlaylist(config as unknown as YouTubePlaylistConfig);
    const externalId = await this.client.addVideo(playlistId, videoId, accountId, scope);
    return { status: 'ADDED', externalId };
  }
}

export interface SpotifyPlaylistConfig extends TokenScope {
  playlistId?: string;
  name?: string;
  title?: string;
  description?: string;
  public?: boolean;
  accountId?: string | null;
}

export interface SpotifyPlaylistClient {
  ensurePlaylist(config: SpotifyPlaylistConfig): Promise<string>;
  addItems(
    playlistId: string,
    uris: string[],
    accountId?: string | null,
    scope?: TokenScope,
  ): Promise<string>;
}

function spotifyUriFromItem(item: CanonicalItem): string | null {
  if (
    typeof item.payload?.uri === 'string' &&
    /^spotify:(track|episode):[A-Za-z0-9_-]+$/.test(item.payload.uri)
  ) {
    return item.payload.uri;
  }
  const kind = item.type === 'EPISODE' ? 'episode' : 'track';
  if (item.externalId) return `spotify:${kind}:${item.externalId}`;
  const match = new RegExp(`/(${kind})/([A-Za-z0-9_-]+)`).exec(item.url);
  return match?.[2] ? `spotify:${kind}:${match[2]}` : null;
}

/** Destino real: cria (uma vez) a playlist e adiciona faixas/episódios via Spotify Web API. */
export class SpotifyPlaylistAdapter implements TargetAdapter {
  readonly kind = 'SPOTIFY_PLAYLIST' as const;

  constructor(private readonly client: SpotifyPlaylistClient) {}

  async add(item: CanonicalItem, config: Record<string, unknown>): Promise<AddResult> {
    const uri = spotifyUriFromItem(item);
    if (!uri) return { status: 'FAILED', message: 'Item sem ID de faixa ou episódio da Spotify' };
    const accountId = typeof config.accountId === 'string' ? config.accountId : null;
    const scope: TokenScope = {
      ownerUserId: typeof config.ownerUserId === 'string' ? config.ownerUserId : undefined,
    };
    const playlistId = await this.client.ensurePlaylist(config as unknown as SpotifyPlaylistConfig);
    const externalId = await this.client.addItems(playlistId, [uri], accountId, scope);
    return { status: 'ADDED', externalId };
  }
}

/** Destinos de arquivo/feed: registra a occurrence para a exportação pelas rotas públicas. */
export class RegistrationAdapter implements TargetAdapter {
  constructor(readonly kind: TargetKind) {}

  async add(item: CanonicalItem): Promise<AddResult> {
    return { status: 'ADDED', externalId: item.fingerprint, message: 'Registrado para exportação' };
  }

  /** O efeito deste adaptador é a própria occurrence; não existe chamada externa a reconferir. */
  async check(): Promise<boolean> {
    return true;
  }
}

export function createTargetAdapters(
  youtubeClient?: YouTubePlaylistClient,
  spotifyClient?: SpotifyPlaylistClient,
): Partial<Record<TargetKind, TargetAdapter>> {
  const adapters: Partial<Record<TargetKind, TargetAdapter>> = {};
  for (const kind of ['M3U', 'M3U8', 'XSPF', 'RSS_FEED', 'OPML'] as const) {
    adapters[kind] = new RegistrationAdapter(kind);
  }
  if (youtubeClient) adapters.YOUTUBE_PLAYLIST = new YouTubePlaylistAdapter(youtubeClient);
  if (spotifyClient) adapters.SPOTIFY_PLAYLIST = new SpotifyPlaylistAdapter(spotifyClient);
  return adapters;
}

export interface TokenProviderDeps {
  db?: PrismaClient;
  getEncryptionKey?: () => Buffer;
  oauthClientFactory?: OAuthClientFactory;
}

/** Escopo gravado pelo servidor no destino; nunca aceito diretamente do cliente. */
export interface TokenScope {
  ownerUserId?: string;
}

export type AccessTokenProvider = (
  accountId: string | null,
  scope?: TokenScope,
) => Promise<string>;

/** Obtém o access token descriptografado, renovando-o automaticamente quando expirado. */
export function createOAuthAccessTokenProvider(
  provider: ConnectionProvider,
  deps: TokenProviderDeps = {},
): AccessTokenProvider {
  const db = deps.db;
  const getKey = deps.getEncryptionKey ?? (() => loadEncryptionKey(env.tokenEncryptionKey));
  const defaultFactory = (): OAuthClient =>
    provider === 'YOUTUBE' ? createGoogleOAuthClient() : createSpotifyOAuthClient();
  const oauthClientFactory = deps.oauthClientFactory ?? defaultFactory;
  const prismaProvider = provider as Provider;

  return async (accountId, scope) => {
    if (!db) throw new Error(`Banco de dados não configurado para o adaptador ${provider}`);
    const ownerUserId = scope?.ownerUserId;
    if (!ownerUserId) throw new Error(`Dono do destino não informado para ${provider}`);
    // Toda busca é limitada ao dono do bot: nunca reutilizamos a conta de outro usuário.
    const account = await db.oAuthAccount.findFirst({
      where: {
        ...(accountId ? { id: accountId } : {}),
        userId: ownerUserId,
        provider: prismaProvider,
      },
    });
    if (!account || (account.provider && account.provider !== prismaProvider)) {
      throw new Error(`Conta ${provider} não conectada`);
    }

    const key = getKey();
    let accessToken = decryptSecret(
      { ciphertext: account.accessToken, iv: account.tokenIv, tag: account.tokenTag },
      key,
    );
    let expiresAt = account.expiresAt;

    const canRefresh =
      account.refreshToken !== null && account.refreshTokenIv !== null && account.refreshTokenTag !== null;
    if ((!expiresAt || expiresAt.getTime() <= Date.now()) && canRefresh) {
      const refreshToken = decryptSecret(
        {
          ciphertext: account.refreshToken!,
          iv: account.refreshTokenIv!,
          tag: account.refreshTokenTag!,
        },
        key,
      );
      const tokens = await oauthClientFactory(provider).refresh(refreshToken);
      if (!tokens.accessToken) throw new Error(`${provider} não retornou access_token no refresh`);
      accessToken = tokens.accessToken;
      expiresAt = tokens.expiryDate ? new Date(tokens.expiryDate) : null;
      const encrypted = encryptSecret(accessToken, key);
      // O refresh do Spotify (e do Google) pode omitir o refresh_token: mantemos o anterior.
      const rotatedRefresh = tokens.refreshToken ? encryptSecret(tokens.refreshToken, key) : null;
      await db.oAuthAccount.update({
        where: { id: account.id },
        data: {
          accessToken: encrypted.ciphertext,
          tokenIv: encrypted.iv,
          tokenTag: encrypted.tag,
          ...(rotatedRefresh
            ? {
                refreshToken: rotatedRefresh.ciphertext,
                refreshTokenIv: rotatedRefresh.iv,
                refreshTokenTag: rotatedRefresh.tag,
              }
            : {}),
          expiresAt,
        },
      });
    }

    return accessToken;
  };
}

export function createYouTubeAccessTokenProvider(
  deps: TokenProviderDeps = {},
): AccessTokenProvider {
  return createOAuthAccessTokenProvider('YOUTUBE', deps);
}

export function createSpotifyAccessTokenProvider(
  deps: TokenProviderDeps = {},
): AccessTokenProvider {
  return createOAuthAccessTokenProvider('SPOTIFY', deps);
}

/** Implementação real do cliente de playlist usando googleapis. */
export function createYouTubePlaylistClient(
  getAccessToken: AccessTokenProvider,
): YouTubePlaylistClient {
  const playlists = new Map<string, string>();

  async function youtubeFor(accountId: string | null, scope?: TokenScope) {
    const auth = new google.auth.OAuth2();
    auth.setCredentials({ access_token: await getAccessToken(accountId, scope) });
    return google.youtube({ version: 'v3', auth });
  }

  return {
    async ensurePlaylist(config) {
      if (config.playlistId) return config.playlistId;
      const title = config.title?.trim() || 'Bothub playlist';
      const key = `${config.ownerUserId ?? ''}:${config.accountId ?? ''}:${title}`;
      const cached = playlists.get(key);
      if (cached) return cached;

      const youtube = await youtubeFor(config.accountId ?? null, config);
      const { data } = await youtube.playlists.insert({
        part: ['snippet', 'status'],
        requestBody: {
          snippet: { title, description: config.description ?? '' },
          status: { privacyStatus: config.privacyStatus ?? 'private' },
        },
      });
      if (!data.id) throw new Error('YouTube não retornou o id da playlist');
      playlists.set(key, data.id);
      return data.id;
    },
    async addVideo(playlistId, videoId, accountId, scope) {
      const youtube = await youtubeFor(accountId ?? null, scope);
      const { data } = await youtube.playlistItems.insert({
        part: ['snippet'],
        requestBody: {
          snippet: {
            playlistId,
            resourceId: { kind: 'youtube#video', videoId },
          },
        },
      });
      return data.id ?? `${playlistId}:${videoId}`;
    },
  };
}

/** Implementação real do cliente de playlist usando a Spotify Web API. */
export function createSpotifyPlaylistClient(
  getAccessToken: AccessTokenProvider,
  resolveHosts?: (hostname: string) => Promise<string[]>,
): SpotifyPlaylistClient {
  const playlists = new Map<string, string>();
  const API_BASE = 'https://api.spotify.com/v1';

  async function request(
    path: string,
    method: 'POST',
    body: unknown,
    accountId: string | null,
    scope?: TokenScope,
  ) {
    const token = await getAccessToken(accountId, scope);
    try {
      const response = await fetchSafe(`${API_BASE}${path}`, {
        resolveHosts,
        method,
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify(body),
      });
      return response.body ? (JSON.parse(response.body) as Record<string, unknown>) : {};
    } catch (error) {
      if (error instanceof SyntaxError) {
        throw toProviderError(error, 'Resposta inválida da Spotify Web API');
      }
      throw error;
    }
  }

  return {
    async ensurePlaylist(config) {
      if (config.playlistId) return config.playlistId;
      const name = config.name?.trim() || config.title?.trim() || 'Bothub playlist';
      const key = `${config.ownerUserId ?? ''}:${config.accountId ?? ''}:${name}`;
      const cached = playlists.get(key);
      if (cached) return cached;

      const accountId = config.accountId ?? null;
      const data = await request(
        '/me/playlists',
        'POST',
        {
          name,
          description: config.description ?? '',
          public: config.public ?? false,
        },
        accountId,
        config,
      );
      if (typeof data.id !== 'string' || !data.id) {
        throw new Error('Spotify não retornou o id da playlist');
      }
      playlists.set(key, data.id);
      return data.id;
    },
    async addItems(playlistId, uris, accountId, scope) {
      const data = await request(
        `/playlists/${encodeURIComponent(playlistId)}/items`,
        'POST',
        { uris },
        accountId ?? null,
        scope,
      );
      return typeof data.snapshot_id === 'string'
        ? data.snapshot_id
        : `${playlistId}:${uris.join(',')}`;
    },
  };
}
