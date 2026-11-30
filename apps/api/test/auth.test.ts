import { createHash } from 'node:crypto';
import { Writable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { decryptSecret, encryptSecret } from '../src/auth/crypto';
import type { AppOptions } from '../src/auth/options';
import { decodeState } from '../src/auth/pkce';
import {
  createFakeOAuthClient,
  createFakeSpotifyOAuthClient,
  createInMemoryOAuthStore,
  createInMemorySessionStore,
  createInMemoryUserRepository,
  createSessionToken,
} from './support';
import { createFakeRedis } from './support-redis';

const STATE_SECRET = 'state-secret';
const ENCRYPTION_KEY = Buffer.from('a'.repeat(32), 'utf8');

async function setup(overrides: AppOptions = {}) {
  const sessionStore = createInMemorySessionStore();
  const oauthStore = createInMemoryOAuthStore();
  const oauthClient = createFakeOAuthClient();
  const users = createInMemoryUserRepository();
  const app = await buildApp({
    sessionStore,
    oauthStore,
    users,
    oauthClientFactory: () => oauthClient,
    getEncryptionKey: () => ENCRYPTION_KEY,
    stateSecret: STATE_SECRET,
    publicBaseUrl: 'http://localhost:3000',
    cookieSecure: false,
    allowDevSession: true,
    ...overrides,
  });
  const cookie = await createSessionToken(sessionStore, 'user-1');
  return { app, sessionStore, oauthStore, oauthClient, users, cookie };
}

type Context = Awaited<ReturnType<typeof setup>>;
let ctx: Context;

beforeEach(async () => {
  ctx = await setup();
});

afterEach(async () => {
  await ctx.app.close();
});

function authHeaders() {
  return { cookies: { bothub_session: ctx.cookie } };
}

function getNonceCookie(response: { cookies: Array<{ name: string; value: string }> }): string {
  const cookie = response.cookies.find((entry) => entry.name === 'bothub_oauth_nonce');
  if (!cookie?.value) throw new Error('cookie de nonce OAuth ausente');
  return cookie.value;
}

async function startFlow(): Promise<string> {
  const response = await ctx.app.inject({
    method: 'GET',
    url: '/api/v1/oauth/youtube/start',
    ...authHeaders(),
  });
  expect(response.statusCode).toBe(302);
  const location = response.headers.location ?? '';
  const state = new URL(location).searchParams.get('state');
  expect(state).toBeTruthy();
  return state as string;
}

describe('sessão', () => {
  it('exige sessão para iniciar o OAuth', async () => {
    const response = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/oauth/youtube/start',
    });
    expect(response.statusCode).toBe(401);
  });

  it('cria cookie httpOnly no login de desenvolvimento', async () => {
    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/dev-session',
      payload: { userId: 'user-2' },
    });
    expect(response.statusCode).toBe(201);
    expect(String(response.headers['set-cookie'])).toContain('HttpOnly');
  });

  it('desabilita a rota de desenvolvimento quando nodeEnv é production', async () => {
    const local = await setup({ nodeEnv: 'production' });
    try {
      const response = await local.app.inject({
        method: 'POST',
        url: '/api/v1/auth/dev-session',
        payload: { userId: 'user-2' },
      });
      expect(response.statusCode).toBe(404);
    } finally {
      await local.app.close();
    }
  });

  it('exige opt-in explícito mesmo fora de produção', async () => {
    const local = await setup({ allowDevSession: false });
    try {
      const response = await local.app.inject({
        method: 'POST',
        url: '/api/v1/auth/dev-session',
        payload: { userId: 'user-2' },
      });
      expect(response.statusCode).toBe(404);
    } finally {
      await local.app.close();
    }
  });

  it('mantém 404 em produção mesmo se o opt-in for forçado', async () => {
    const local = await setup({ nodeEnv: 'production', allowDevSession: true });
    try {
      const response = await local.app.inject({
        method: 'POST',
        url: '/api/v1/auth/dev-session',
        payload: { userId: 'user-2' },
      });
      expect(response.statusCode).toBe(404);
    } finally {
      await local.app.close();
    }
  });
});

describe('Login via OAuth', () => {
  it('inicia o login sem sessão prévia com state de login, nonce e escopos de identidade', async () => {
    const response = await ctx.app.inject({ method: 'GET', url: '/api/v1/auth/login/youtube' });
    expect(response.statusCode).toBe(302);
    const location = response.headers.location as string;
    const state = decodeState(new URL(location).searchParams.get('state') as string, STATE_SECRET);
    expect(state.mode).toBe('login');
    expect(state.userId).toBeUndefined();
    expect(state.nonce).toBe(getNonceCookie(response));
    const nonceCookie = response.cookies.find((entry) => entry.name === 'bothub_oauth_nonce');
    expect(nonceCookie?.httpOnly).toBe(true);
    expect(nonceCookie?.sameSite).toBe('Lax');
    expect(new URL(location).searchParams.get('scope')).toContain('email');
  });

  it('emite sessão e salva token no callback de login', async () => {
    const start = await ctx.app.inject({ method: 'GET', url: '/api/v1/auth/login/youtube' });
    const state = new URL(start.headers.location as string).searchParams.get('state');
    const nonce = getNonceCookie(start);
    const response = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/oauth/youtube/callback?code=auth-code&state=${encodeURIComponent(state as string)}`,
      cookies: { bothub_oauth_nonce: nonce },
    });

    expect(response.statusCode).toBe(302);
    expect(response.headers.location).toBe('http://localhost:3000/bots');
    expect(String(response.headers['set-cookie'])).toContain('bothub_session=');
    expect(response.cookies.find((entry) => entry.name === 'bothub_oauth_nonce')?.value).toBe('');
    const account = await ctx.oauthStore.find('login-user-1', 'YOUTUBE');
    expect(account?.providerUserId).toBe('google-provider-user');
  });

  it('rejeita callback de login sem o cookie de nonce do navegador', async () => {
    const start = await ctx.app.inject({ method: 'GET', url: '/api/v1/auth/login/youtube' });
    const state = new URL(start.headers.location as string).searchParams.get('state');
    const response = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/oauth/youtube/callback?code=auth-code&state=${encodeURIComponent(state as string)}`,
    });

    expect(response.statusCode).toBe(400);
    expect(await ctx.oauthStore.find('login-user-1', 'YOUTUBE')).toBeNull();
  });

  it('rejeita callback de login com nonce divergente do state', async () => {
    const start = await ctx.app.inject({ method: 'GET', url: '/api/v1/auth/login/youtube' });
    const state = new URL(start.headers.location as string).searchParams.get('state');
    const other = await ctx.app.inject({ method: 'GET', url: '/api/v1/auth/login/youtube' });
    const response = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/oauth/youtube/callback?code=auth-code&state=${encodeURIComponent(state as string)}`,
      cookies: { bothub_oauth_nonce: getNonceCookie(other) },
    });

    expect(response.statusCode).toBe(400);
    expect(await ctx.oauthStore.find('login-user-1', 'YOUTUBE')).toBeNull();
  });

  it('impede replay do mesmo nonce de login', async () => {
    const start = await ctx.app.inject({ method: 'GET', url: '/api/v1/auth/login/youtube' });
    const state = new URL(start.headers.location as string).searchParams.get('state');
    const nonce = getNonceCookie(start);
    const url = `/api/v1/oauth/youtube/callback?code=auth-code&state=${encodeURIComponent(state as string)}`;

    const first = await ctx.app.inject({ method: 'GET', url, cookies: { bothub_oauth_nonce: nonce } });
    expect(first.statusCode).toBe(302);

    const replay = await ctx.app.inject({ method: 'GET', url, cookies: { bothub_oauth_nonce: nonce } });
    expect(replay.statusCode).toBe(400);
    expect(replay.json()).toMatchObject({ error: expect.stringContaining('já utilizado') });
  });

  it('compartilha o nonce entre instâncias quando Redis é injetado', async () => {
    const redis = createFakeRedis();
    const issuer = await setup({ redis: redis.asRedis() });
    const callbackApp = await setup({ redis: redis.asRedis() });

    try {
      const start = await issuer.app.inject({ method: 'GET', url: '/api/v1/auth/login/youtube' });
      expect(start.statusCode).toBe(302);
      const state = new URL(start.headers.location as string).searchParams.get('state');
      const nonce = getNonceCookie(start);
      const key = `bothub:oauth-nonce:${nonce}`;
      expect(redis.data.has(key)).toBe(true);

      const url = `/api/v1/oauth/youtube/callback?code=auth-code&state=${encodeURIComponent(state as string)}`;
      const callback = await callbackApp.app.inject({
        method: 'GET',
        url,
        cookies: { bothub_oauth_nonce: nonce },
      });
      expect(callback.statusCode).toBe(302);
      expect(redis.data.has(key)).toBe(false);

      const replay = await issuer.app.inject({
        method: 'GET',
        url,
        cookies: { bothub_oauth_nonce: nonce },
      });
      expect(replay.statusCode).toBe(400);
    } finally {
      await issuer.app.close();
      await callbackApp.app.close();
    }
  });

  it('também permite login via Spotify', async () => {
    const spotifyClient = createFakeSpotifyOAuthClient();
    const local = await setup({ spotifyOAuthClientFactory: () => spotifyClient });
    try {
      const start = await local.app.inject({ method: 'GET', url: '/api/v1/auth/login/spotify' });
      expect(start.statusCode).toBe(302);
      const state = new URL(start.headers.location as string).searchParams.get('state');
      const callback = await local.app.inject({
        method: 'GET',
        url: `/api/v1/auth/spotify/callback?code=spotify-code&state=${encodeURIComponent(state as string)}`,
        cookies: { bothub_oauth_nonce: getNonceCookie(start) },
      });
      expect(callback.statusCode).toBe(302);
      expect(callback.headers.location).toBe('http://localhost:3000/bots');
      const account = await local.oauthStore.find('login-user-1', 'SPOTIFY');
      expect(account?.providerUserId).toBe('spotify-provider-user');
    } finally {
      await local.app.close();
    }
  });
});

describe('OAuth YouTube', () => {
  it('gera URL com PKCE S256 e state assinado', async () => {
    const state = await startFlow();
    const payload = decodeState(state, STATE_SECRET);
    const expectedChallenge = createHash('sha256')
      .update(payload.codeVerifier)
      .digest('base64url');

    expect(payload.userId).toBe('user-1');
    expect(ctx.oauthClient.lastAuthUrl?.codeChallenge).toBe(expectedChallenge);
    const location = (await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/oauth/youtube/start',
      ...authHeaders(),
    })).headers.location as string;
    expect(location).toContain('access_type=offline');
    expect(location).toContain('code_challenge_method=S256');
    expect(location).toContain('youtube.readonly');
  });

  it('rejeita callback com state inválido', async () => {
    const response = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/oauth/youtube/callback?code=abc&state=invalido',
      ...authHeaders(),
    });
    expect(response.statusCode).toBe(400);
  });

  it('troca o código, guarda token criptografado e não vaza o segredo na resposta', async () => {
    const state = await startFlow();
    const response = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/oauth/youtube/callback?code=auth-code&state=${encodeURIComponent(state)}`,
      ...authHeaders(),
    });

    expect(response.statusCode).toBe(302);
    expect(response.headers.location).toBe('http://localhost:3000/connections?youtube=connected');
    expect(response.body).not.toContain('access-token-initial');
    expect(JSON.stringify(response.headers)).not.toContain('access-token-initial');

    const account = await ctx.oauthStore.find('user-1', 'YOUTUBE');
    expect(account).not.toBeNull();
    expect(account?.accessToken).not.toBe('access-token-initial');
    expect(
      decryptSecret(
        {
          ciphertext: account?.accessToken ?? '',
          iv: account?.accessTokenIv ?? '',
          tag: account?.accessTokenTag ?? '',
        },
        ENCRYPTION_KEY,
      ),
    ).toBe('access-token-initial');
    expect(ctx.oauthClient.exchanged?.codeVerifier).toBe(
      decodeState(state, STATE_SECRET).codeVerifier,
    );
  });

  it('lista conexões sem expor tokens', async () => {
    const state = await startFlow();
    await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/oauth/youtube/callback?code=auth-code&state=${encodeURIComponent(state)}`,
      ...authHeaders(),
    });

    const response = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/connections',
      ...authHeaders(),
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      connections: [{ provider: 'YOUTUBE', scopes: expect.any(Array) }],
    });
    expect(response.body).not.toContain('accessToken');
    expect(response.body).not.toContain('refreshToken');
    expect(response.body).not.toContain('access-token-initial');
  });

  it('renova o token com refresh token descriptografado', async () => {
    const state = await startFlow();
    await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/oauth/youtube/callback?code=auth-code&state=${encodeURIComponent(state)}`,
      ...authHeaders(),
    });

    const response = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/oauth/youtube/refresh',
      ...authHeaders(),
    });

    expect(response.statusCode).toBe(200);
    const account = await ctx.oauthStore.find('user-1', 'YOUTUBE');
    expect(
      decryptSecret(
        {
          ciphertext: account?.accessToken ?? '',
          iv: account?.accessTokenIv ?? '',
          tag: account?.accessTokenTag ?? '',
        },
        ENCRYPTION_KEY,
      ),
    ).toBe('access-token-rotated');
    expect(
      decryptSecret(
        {
          ciphertext: account?.refreshToken ?? '',
          iv: account?.refreshTokenIv ?? '',
          tag: account?.refreshTokenTag ?? '',
        },
        ENCRYPTION_KEY,
      ),
    ).toBe('refresh-token-initial');
  });

  it('desconecta revogando o token e removendo a conta local', async () => {
    const state = await startFlow();
    await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/oauth/youtube/callback?code=auth-code&state=${encodeURIComponent(state)}`,
      ...authHeaders(),
    });

    const response = await ctx.app.inject({
      method: 'DELETE',
      url: '/api/v1/connections/youtube',
      ...authHeaders(),
    });

    expect(response.statusCode).toBe(204);
    expect(ctx.oauthClient.revokedToken).toBe('refresh-token-initial');
    expect(await ctx.oauthStore.find('user-1', 'YOUTUBE')).toBeNull();
  });

  it('desconecta Spotify sem chamar o cliente Google', async () => {
    const access = encryptSecret('spotify-access-token', ENCRYPTION_KEY);
    await ctx.oauthStore.upsert({
      userId: 'user-1',
      provider: 'SPOTIFY',
      providerUserId: null,
      accessToken: access.ciphertext,
      accessTokenIv: access.iv,
      accessTokenTag: access.tag,
      refreshToken: null,
      refreshTokenIv: null,
      refreshTokenTag: null,
      scopes: ['user-read-email'],
      expiresAt: null,
    });

    const response = await ctx.app.inject({
      method: 'DELETE',
      url: '/api/v1/connections/spotify',
      ...authHeaders(),
    });

    expect(response.statusCode).toBe(204);
    expect(ctx.oauthClient.revokedToken).toBeUndefined();
    expect(await ctx.oauthStore.find('user-1', 'SPOTIFY')).toBeNull();
  });

  it('não grava secrets nem a query do OAuth nos logs', async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk, _encoding, callback) {
        lines.push(chunk.toString());
        callback();
      },
    });
    const local = await setup({ logger: { level: 'info', stream } });

    try {
      const headers = { cookies: { bothub_session: local.cookie } };
      const start = await local.app.inject({
        method: 'GET',
        url: '/api/v1/oauth/youtube/start',
        ...headers,
      });
      const state = new URL(start.headers.location as string).searchParams.get('state');
      await local.app.inject({
        method: 'GET',
        url: `/api/v1/oauth/youtube/callback?code=auth-code&state=${encodeURIComponent(state as string)}`,
        ...headers,
      });

      const logs = lines.join('');
      expect(logs).toContain('/api/v1/oauth/youtube/callback');
      expect(logs).not.toContain('code=auth-code');
      expect(logs).not.toContain('state=');
      expect(logs).not.toContain('access-token-initial');
      expect(logs).not.toContain('refresh-token-initial');
    } finally {
      await local.app.close();
    }
  });
});

describe('OAuth Spotify', () => {
  it('gera URL com PKCE S256, escopos da Spotify e state vinculado ao provider', async () => {
    const spotifyClient = createFakeSpotifyOAuthClient();
    const local = await setup({ spotifyOAuthClientFactory: () => spotifyClient });
    try {
      const response = await local.app.inject({
        method: 'GET',
        url: '/api/v1/auth/spotify',
        headers: { cookie: `bothub_session=${local.cookie}` },
      });
      expect(response.statusCode).toBe(302);
      const url = new URL(response.headers.location as string);
      expect(url.origin + url.pathname).toBe('https://accounts.spotify.com/authorize');
      expect(url.searchParams.get('code_challenge_method')).toBe('S256');
      expect(url.searchParams.get('code_challenge')).toBeTruthy();
      for (const scope of [
        'playlist-read-private',
        'playlist-modify-private',
        'playlist-modify-public',
      ]) {
        expect(url.searchParams.get('scope')).toContain(scope);
      }
      expect(decodeState(url.searchParams.get('state') as string, STATE_SECRET).provider).toBe(
        'SPOTIFY',
      );
    } finally {
      await local.app.close();
    }
  });

  it('troca o código, persiste tokens criptografados e renova com refresh rotacionado', async () => {
    const spotifyClient = createFakeSpotifyOAuthClient();
    const local = await setup({ spotifyOAuthClientFactory: () => spotifyClient });
    try {
      const headers = { cookies: { bothub_session: local.cookie } };
      const start = await local.app.inject({ method: 'GET', url: '/api/v1/auth/spotify', ...headers });
      const state = new URL(start.headers.location as string).searchParams.get('state');
      const callback = await local.app.inject({
        method: 'GET',
        url: `/api/v1/auth/spotify/callback?code=spotify-code&state=${encodeURIComponent(state as string)}`,
        ...headers,
      });
      expect(callback.statusCode).toBe(302);
      expect(callback.headers.location).toBe('http://localhost:3000/connections?spotify=connected');

      const account = await local.oauthStore.find('user-1', 'SPOTIFY');
      expect(account?.scopes).toContain('playlist-modify-private');
      expect(
        decryptSecret(
          {
            ciphertext: account?.accessToken as string,
            iv: account?.accessTokenIv as string,
            tag: account?.accessTokenTag as string,
          },
          ENCRYPTION_KEY,
        ),
      ).toBe('spotify-access-initial');

      const refresh = await local.app.inject({
        method: 'POST',
        url: '/api/v1/auth/spotify/refresh',
        ...headers,
      });
      expect(refresh.statusCode).toBe(200);
      expect(refresh.json()).toMatchObject({ provider: 'SPOTIFY' });

      const rotated = await local.oauthStore.find('user-1', 'SPOTIFY');
      expect(
        decryptSecret(
          {
            ciphertext: rotated?.accessToken as string,
            iv: rotated?.accessTokenIv as string,
            tag: rotated?.accessTokenTag as string,
          },
          ENCRYPTION_KEY,
        ),
      ).toBe('spotify-access-rotated');
      expect(
        decryptSecret(
          {
            ciphertext: rotated?.refreshToken as string,
            iv: rotated?.refreshTokenIv as string,
            tag: rotated?.refreshTokenTag as string,
          },
          ENCRYPTION_KEY,
        ),
      ).toBe('spotify-refresh-rotated');
    } finally {
      await local.app.close();
    }
  });

  it('rejeita um state emitido para outro provider', async () => {
    const spotifyClient = createFakeSpotifyOAuthClient();
    const local = await setup({ spotifyOAuthClientFactory: () => spotifyClient });
    try {
      const headers = { cookies: { bothub_session: local.cookie } };
      const youtubeStart = await local.app.inject({
        method: 'GET',
        url: '/api/v1/oauth/youtube/start',
        ...headers,
      });
      const state = new URL(youtubeStart.headers.location as string).searchParams.get('state');
      const response = await local.app.inject({
        method: 'GET',
        url: `/api/v1/auth/spotify/callback?code=spotify-code&state=${encodeURIComponent(state as string)}`,
        ...headers,
      });
      expect(response.statusCode).toBe(400);
    } finally {
      await local.app.close();
    }
  });
});
