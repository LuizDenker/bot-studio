import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { UserRepository } from '@bothub/core';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { decryptSecret, encryptSecret } from '../auth/crypto';
import { HttpError } from '../auth/errors';
import {
  type OAuthClient,
  type OAuthClientFactory,
  type OAuthTokens,
  resolveOAuthClient,
} from '../auth/oauth-client';
import type { OAuthNonceStore } from '../auth/oauth-nonce';
import { createPkcePair, decodeState, encodeState, type OAuthState } from '../auth/pkce';
import type {
  ConnectionProvider,
  OAuthAccountRecord,
  OAuthAccountStore,
  SessionRecord,
  SessionStore,
} from '../auth/stores';

export interface AuthRoutesOptions {
  nodeEnv: string;
  sessionStore: SessionStore;
  oauthStore: OAuthAccountStore;
  oauthClientFactory: OAuthClientFactory;
  spotifyOAuthClientFactory?: () => OAuthClient;
  getEncryptionKey: () => Buffer;
  stateSecret: string;
  publicBaseUrl: string;
  cookieSecure: boolean;
  allowDevSession: boolean;
  oauthNonceStore: OAuthNonceStore;
  users?: UserRepository;
}

const SESSION_COOKIE = 'bothub_session';
/** Cookie de curta duração que vincula o fluxo de login ao navegador que o iniciou. */
const OAUTH_NONCE_COOKIE = 'bothub_oauth_nonce';
const OAUTH_NONCE_TTL_SEC = 10 * 60;
const YOUTUBE_SCOPES = [
  'https://www.googleapis.com/auth/youtube',
  'https://www.googleapis.com/auth/youtube.readonly',
];
const SPOTIFY_SCOPES = [
  'playlist-read-private',
  'playlist-modify-private',
  'playlist-modify-public',
];
// Escopos adicionais apenas no login: necessários para ler a identidade no provider.
const GOOGLE_LOGIN_SCOPES = [...YOUTUBE_SCOPES, 'openid', 'email', 'profile'];
const SPOTIFY_LOGIN_SCOPES = [...SPOTIFY_SCOPES, 'user-read-email', 'user-read-private'];
const SCOPES_BY_PROVIDER: Record<ConnectionProvider, string[]> = {
  YOUTUBE: YOUTUBE_SCOPES,
  SPOTIFY: SPOTIFY_SCOPES,
};
const CONNECTION_PROVIDERS: Record<string, ConnectionProvider> = {
  youtube: 'YOUTUBE',
  spotify: 'SPOTIFY',
};
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

declare module 'fastify' {
  interface FastifyRequest {
    bothubSession?: SessionRecord;
  }
}

async function findSession(
  request: FastifyRequest,
  sessionStore: SessionStore,
): Promise<SessionRecord | null> {
  const token = request.cookies[SESSION_COOKIE];
  if (!token) return null;

  const tokenHash = createHash('sha256').update(token).digest('hex');
  const session = await sessionStore.findByTokenHash(tokenHash);
  if (!session || session.expiresAt.getTime() <= Date.now()) return null;
  return session;
}

export async function requireSession(
  request: FastifyRequest,
  sessionStore: SessionStore,
): Promise<SessionRecord> {
  if (!request.cookies[SESSION_COOKIE]) throw new HttpError(401, 'Não autenticado');
  const session = await findSession(request, sessionStore);
  if (!session) throw new HttpError(401, 'Sessão inválida ou expirada');
  request.bothubSession = session;
  return session;
}

export async function authRoutes(app: FastifyInstance, options: AuthRoutesOptions): Promise<void> {
  const { sessionStore, oauthStore } = options;

  async function saveTokens(
    userId: string,
    provider: ConnectionProvider,
    tokens: OAuthTokens,
    previous?: OAuthAccountRecord | null,
    providerUserId?: string | null,
  ): Promise<void> {
    if (!tokens.accessToken) throw new HttpError(502, `${provider} não retornou access_token`);
    const key = options.getEncryptionKey();
    const access = encryptSecret(tokens.accessToken, key);
    // O Google não devolve refresh_token no refresh; preservamos o anterior.
    const refresh = tokens.refreshToken
      ? encryptSecret(tokens.refreshToken, key)
      : previous?.refreshToken && previous.refreshTokenIv && previous.refreshTokenTag
        ? {
            ciphertext: previous.refreshToken,
            iv: previous.refreshTokenIv,
            tag: previous.refreshTokenTag,
          }
        : null;

    await oauthStore.upsert({
      userId,
      provider,
      providerUserId: providerUserId ?? previous?.providerUserId ?? null,
      accessToken: access.ciphertext,
      accessTokenIv: access.iv,
      accessTokenTag: access.tag,
      refreshToken: refresh?.ciphertext ?? null,
      refreshTokenIv: refresh?.iv ?? null,
      refreshTokenTag: refresh?.tag ?? null,
      scopes: tokens.scope ? tokens.scope.split(' ') : SCOPES_BY_PROVIDER[provider],
      expiresAt: tokens.expiryDate ? new Date(tokens.expiryDate) : null,
    });
  }

  async function issueSession(reply: FastifyReply, userId: string): Promise<void> {
    const token = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    await sessionStore.create({
      tokenHash,
      userId,
      expiresAt: new Date(Date.now() + SESSION_TTL_MS),
    });

    reply.setCookie(SESSION_COOKIE, token, {
      httpOnly: true,
      secure: options.cookieSecure,
      sameSite: 'lax',
      path: '/',
      maxAge: Math.floor(SESSION_TTL_MS / 1000),
    });
  }

  async function loginWithProvider(
    reply: FastifyReply,
    provider: ConnectionProvider,
    client: OAuthClient,
    tokens: OAuthTokens,
  ): Promise<void> {
    if (!tokens.accessToken) throw new HttpError(502, `${provider} não retornou access_token`);
    if (!client.identity) throw new HttpError(501, `Login com ${provider} não disponível`);
    if (!options.users) throw new HttpError(501, 'Repositório de usuários não configurado');

    const identity = await client.identity(tokens.accessToken);
    const user = await options.users.findOrCreate(identity.email, identity.name ?? 'Usuário');
    await saveTokens(user.id, provider, tokens, null, identity.providerUserId);
    await issueSession(reply, user.id);
    reply.redirect(`${options.publicBaseUrl}/bots`);
  }

  async function issueLoginNonce(reply: FastifyReply): Promise<string> {
    const nonce = await options.oauthNonceStore.create();
    reply.setCookie(OAUTH_NONCE_COOKIE, nonce, {
      httpOnly: true,
      secure: options.cookieSecure,
      sameSite: 'lax',
      path: '/',
      maxAge: OAUTH_NONCE_TTL_SEC,
    });
    return nonce;
  }

  async function consumeLoginNonce(
    request: FastifyRequest,
    reply: FastifyReply,
    state: OAuthState,
  ): Promise<void> {
    const cookieNonce = request.cookies[OAUTH_NONCE_COOKIE];
    if (!state.nonce || !cookieNonce) {
      throw new HttpError(400, 'Estado OAuth inválido');
    }

    const fromState = Buffer.from(state.nonce);
    const fromCookie = Buffer.from(cookieNonce);
    if (
      fromState.length !== fromCookie.length ||
      !timingSafeEqual(fromState, fromCookie)
    ) {
      throw new HttpError(400, 'Estado OAuth inválido');
    }

    const consumed = await options.oauthNonceStore.consume(cookieNonce);
    if (!consumed) {
      throw new HttpError(400, 'Estado OAuth já utilizado ou expirado');
    }
    reply.clearCookie(OAUTH_NONCE_COOKIE, { path: '/' });
  }

  // Login real: o próprio OAuth emite a sessão, sem depender da rota de desenvolvimento.
  app.get('/auth/login/youtube', async (_request, reply) => {
    const { codeVerifier, codeChallenge } = createPkcePair();
    const nonce = await issueLoginNonce(reply);
    const state = encodeState(
      { codeVerifier, ts: Date.now(), provider: 'YOUTUBE', mode: 'login', nonce },
      options.stateSecret,
    );
    const url = options.oauthClientFactory('YOUTUBE').generateAuthUrl({
      state,
      codeChallenge,
      scopes: GOOGLE_LOGIN_SCOPES,
    });
    return reply.redirect(url);
  });

  app.get('/auth/login/spotify', async (_request, reply) => {
    const { codeVerifier, codeChallenge } = createPkcePair();
    const nonce = await issueLoginNonce(reply);
    const state = encodeState(
      { codeVerifier, ts: Date.now(), provider: 'SPOTIFY', mode: 'login', nonce },
      options.stateSecret,
    );
    const url = spotifyClient().generateAuthUrl({
      state,
      codeChallenge,
      scopes: SPOTIFY_LOGIN_SCOPES,
    });
    return reply.redirect(url);
  });

  app.get('/oauth/youtube/start', async (request, reply) => {
    const session = await requireSession(request, sessionStore);
    const { codeVerifier, codeChallenge } = createPkcePair();
    const state = encodeState(
      { userId: session.userId, codeVerifier, ts: Date.now(), provider: 'YOUTUBE' },
      options.stateSecret,
    );
    const url = options.oauthClientFactory().generateAuthUrl({
      state,
      codeChallenge,
      scopes: YOUTUBE_SCOPES,
    });
    return reply.redirect(url);
  });

  app.get('/oauth/youtube/callback', async (request, reply) => {
    const session = await findSession(request, sessionStore);
    const query = request.query as { code?: string; state?: string; error?: string };
    if (query.error || !query.code || !query.state) {
      throw new HttpError(400, 'Callback OAuth inválido');
    }

    const state = decodeState(query.state, options.stateSecret);
    if (state.provider && state.provider !== 'YOUTUBE') {
      throw new HttpError(400, 'Estado OAuth de outro provider');
    }
    if (state.mode === 'login') {
      await consumeLoginNonce(request, reply, state);
    }

    const client = options.oauthClientFactory('YOUTUBE');
    const tokens = await client.exchangeCode({ code: query.code, codeVerifier: state.codeVerifier });
    if (state.mode === 'login') {
      await loginWithProvider(reply, 'YOUTUBE', client, tokens);
      return reply;
    }
    if (!session) throw new HttpError(401, 'Não autenticado');
    if (state.userId !== session.userId) {
      throw new HttpError(403, 'Estado OAuth pertence a outro usuário');
    }
    await saveTokens(session.userId, 'YOUTUBE', tokens);

    return reply.redirect(`${options.publicBaseUrl}/connections?youtube=connected`);
  });

  app.post('/oauth/youtube/refresh', async (request) => {
    const session = await requireSession(request, sessionStore);
    const account = await oauthStore.find(session.userId, 'YOUTUBE');
    if (!account) throw new HttpError(404, 'Conta YouTube não conectada');
    if (!account.refreshToken || !account.refreshTokenIv || !account.refreshTokenTag) {
      throw new HttpError(400, 'Refresh token indisponível');
    }

    const key = options.getEncryptionKey();
    const refreshToken = decryptSecret(
      {
        ciphertext: account.refreshToken,
        iv: account.refreshTokenIv,
        tag: account.refreshTokenTag,
      },
      key,
    );
    const tokens = await options.oauthClientFactory().refresh(refreshToken);
    await saveTokens(session.userId, 'YOUTUBE', tokens, account);

    return {
      provider: 'YOUTUBE',
      scopes: account.scopes,
      expiresAt: tokens.expiryDate ? new Date(tokens.expiryDate) : null,
    };
  });

  function spotifyClient(): OAuthClient {
    return options.spotifyOAuthClientFactory
      ? options.spotifyOAuthClientFactory()
      : resolveOAuthClient(options.oauthClientFactory, 'SPOTIFY');
  }

  // Spotify usa as mesmas primitivas do fluxo YouTube (PKCE, state HMAC, cookie e
  // tokens criptografados), mas com o cliente e os escopos da Spotify Web API.
  app.get('/auth/spotify', async (request, reply) => {
    const session = await requireSession(request, sessionStore);
    const { codeVerifier, codeChallenge } = createPkcePair();
    const state = encodeState(
      { userId: session.userId, codeVerifier, ts: Date.now(), provider: 'SPOTIFY' },
      options.stateSecret,
    );
    const url = spotifyClient().generateAuthUrl({ state, codeChallenge, scopes: SPOTIFY_SCOPES });
    return reply.redirect(url);
  });

  app.get('/auth/spotify/callback', async (request, reply) => {
    const session = await findSession(request, sessionStore);
    const query = request.query as { code?: string; state?: string; error?: string };
    if (query.error || !query.code || !query.state) {
      throw new HttpError(400, 'Callback OAuth inválido');
    }

    const state = decodeState(query.state, options.stateSecret);
    if (state.provider !== 'SPOTIFY') {
      throw new HttpError(400, 'Estado OAuth de outro provider');
    }
    if (state.mode === 'login') {
      await consumeLoginNonce(request, reply, state);
    }

    const client = spotifyClient();
    const tokens = await client.exchangeCode({
      code: query.code,
      codeVerifier: state.codeVerifier,
    });
    if (state.mode === 'login') {
      await loginWithProvider(reply, 'SPOTIFY', client, tokens);
      return reply;
    }
    if (!session) throw new HttpError(401, 'Não autenticado');
    if (state.userId !== session.userId) {
      throw new HttpError(403, 'Estado OAuth pertence a outro usuário');
    }
    await saveTokens(session.userId, 'SPOTIFY', tokens);

    return reply.redirect(`${options.publicBaseUrl}/connections?spotify=connected`);
  });

  app.post('/auth/spotify/refresh', async (request) => {
    const session = await requireSession(request, sessionStore);
    const account = await oauthStore.find(session.userId, 'SPOTIFY');
    if (!account) throw new HttpError(404, 'Conta Spotify não conectada');
    if (!account.refreshToken || !account.refreshTokenIv || !account.refreshTokenTag) {
      throw new HttpError(400, 'Refresh token indisponível');
    }

    const key = options.getEncryptionKey();
    const refreshToken = decryptSecret(
      {
        ciphertext: account.refreshToken,
        iv: account.refreshTokenIv,
        tag: account.refreshTokenTag,
      },
      key,
    );
    const tokens = await spotifyClient().refresh(refreshToken);
    await saveTokens(session.userId, 'SPOTIFY', tokens, account);

    return {
      provider: 'SPOTIFY',
      scopes: account.scopes,
      expiresAt: tokens.expiryDate ? new Date(tokens.expiryDate) : null,
    };
  });

  app.get('/connections', async (request) => {
    const session = await requireSession(request, sessionStore);
    const accounts = await oauthStore.listByUser(session.userId);
    return {
      connections: accounts.map((account) => ({
        provider: account.provider,
        scopes: account.scopes,
        connectedAt: account.createdAt,
        expiresAt: account.expiresAt,
      })),
    };
  });

  app.delete('/connections/:provider', async (request, reply) => {
    const session = await requireSession(request, sessionStore);
    const { provider: rawProvider } = request.params as { provider: string };
    const provider = CONNECTION_PROVIDERS[rawProvider.toLowerCase()];
    if (!provider) throw new HttpError(404, 'Provider não suportado');

    const account = await oauthStore.find(session.userId, provider);
    if (!account) throw new HttpError(404, `Conta ${provider} não conectada`);

    // Revogação remota best-effort apenas no YouTube. A Spotify já tem client OAuth,
    // mas não expõe revogação de refresh token neste fluxo: removemos a conta local.
    if (
      provider === 'YOUTUBE' &&
      account.refreshToken &&
      account.refreshTokenIv &&
      account.refreshTokenTag
    ) {
      try {
        const refreshToken = decryptSecret(
          {
            ciphertext: account.refreshToken,
            iv: account.refreshTokenIv,
            tag: account.refreshTokenTag,
          },
          options.getEncryptionKey(),
        );
        await options.oauthClientFactory().revoke(refreshToken);
      } catch {
        // Revogação é best-effort: a conta local é removida mesmo se a Google falhar.
      }
    }

    await oauthStore.delete(session.userId, provider);
    return reply.code(204).send();
  });

  // Helper de sessão para desenvolvimento local: exige opt-in explícito e nunca roda em produção.
  app.post('/auth/dev-session', async (request, reply) => {
    if (options.nodeEnv === 'production' || !options.allowDevSession) {
      throw new HttpError(404, 'Rota indisponível');
    }
    const body = request.body as { userId?: string; email?: string };
    let userId = body?.userId;
    if (!userId && body?.email) {
      if (!options.users) throw new HttpError(400, 'userId é obrigatório');
      const user = await options.users.findOrCreate(body.email, 'Usuário demo');
      userId = user.id;
    }
    if (!userId) throw new HttpError(400, 'userId ou email é obrigatório');

    await issueSession(reply, userId);
    return reply.code(201).send({ ok: true });
  });
}
