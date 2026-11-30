import { createHash, randomBytes } from 'node:crypto';
import type { UserRecord, UserRepository } from '@bothub/core';
import type { AuthUrlOptions, GoogleOAuthClient, GoogleTokens } from '../src/auth/oauth-client';
import type {
  NewOAuthAccount,
  OAuthAccountRecord,
  OAuthAccountStore,
  SessionRecord,
  SessionStore,
} from '../src/auth/stores';

export function createInMemorySessionStore(): SessionStore {
  const sessions = new Map<string, SessionRecord>();
  return {
    async create(input) {
      sessions.set(input.tokenHash, { ...input });
    },
    async findByTokenHash(tokenHash) {
      return sessions.get(tokenHash) ?? null;
    },
    async deleteByTokenHash(tokenHash) {
      sessions.delete(tokenHash);
    },
    async deleteAllForUser(userId) {
      for (const [hash, session] of sessions) {
        if (session.userId === userId) sessions.delete(hash);
      }
    },
  };
}

export async function createSessionToken(store: SessionStore, userId: string): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await store.create({
    tokenHash: createHash('sha256').update(token).digest('hex'),
    userId,
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  });
  return token;
}

export function createInMemoryOAuthStore(): OAuthAccountStore {
  const accounts = new Map<string, OAuthAccountRecord>();
  let sequence = 0;
  const key = (userId: string, provider: string) => `${userId}:${provider}`;
  const clone = (record: OAuthAccountRecord): OAuthAccountRecord => ({
    ...record,
    scopes: [...record.scopes],
  });

  return {
    async upsert(input: NewOAuthAccount) {
      const id = key(input.userId, input.provider);
      const record: OAuthAccountRecord = {
        ...input,
        id: accounts.get(id)?.id ?? `oauth-account-${++sequence}`,
        scopes: [...input.scopes],
        createdAt: accounts.get(id)?.createdAt ?? new Date(),
      };
      accounts.set(id, record);
      return clone(record);
    },
    async find(userId, provider) {
      const record = accounts.get(key(userId, provider));
      return record ? clone(record) : null;
    },
    async findOwnedById(userId, provider, accountId) {
      const record = accounts.get(key(userId, provider));
      return record?.id === accountId ? clone(record) : null;
    },
    async listByUser(userId) {
      return [...accounts.values()]
        .filter((record) => record.userId === userId)
        .map(clone);
    },
    async delete(userId, provider) {
      accounts.delete(key(userId, provider));
    },
  };
}

export function createInMemoryUserRepository(): UserRepository {
  const users = new Map<string, UserRecord>();
  let sequence = 0;
  return {
    async findOrCreate(email, name) {
      const existing = [...users.values()].find((user) => user.email === email);
      if (existing) return existing;
      const user: UserRecord = {
        id: `login-user-${++sequence}`,
        email,
        name: name ?? null,
        createdAt: new Date(),
      };
      users.set(user.id, user);
      return user;
    },
    async findById(id) {
      return users.get(id) ?? null;
    },
  };
}

export interface FakeOAuthClient extends GoogleOAuthClient {
  lastAuthUrl?: AuthUrlOptions;
  exchanged?: { code: string; codeVerifier: string };
  revokedToken?: string;
}

export function createFakeOAuthClient(): FakeOAuthClient {
  let accessToken = 'access-token-initial';
  const refreshToken = 'refresh-token-initial';
  const calls: {
    lastAuthUrl?: AuthUrlOptions;
    exchanged?: { code: string; codeVerifier: string };
    revokedToken?: string;
  } = {};

  return {
    get lastAuthUrl() {
      return calls.lastAuthUrl;
    },
    get exchanged() {
      return calls.exchanged;
    },
    get revokedToken() {
      return calls.revokedToken;
    },
    generateAuthUrl(options) {
      calls.lastAuthUrl = options;
      const params = new URLSearchParams({
        client_id: 'test-client',
        redirect_uri: 'http://localhost:3000/api/v1/oauth/youtube/callback',
        access_type: 'offline',
        scope: options.scopes.join(' '),
        state: options.state,
        code_challenge: options.codeChallenge,
        code_challenge_method: 'S256',
      });
      return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
    },
    async exchangeCode(input) {
      calls.exchanged = input;
      const tokens: GoogleTokens = {
        accessToken,
        refreshToken,
        scope: 'https://www.googleapis.com/auth/youtube https://www.googleapis.com/auth/youtube.readonly',
        expiryDate: Date.now() + 3_600_000,
      };
      return tokens;
    },
    async refresh() {
      accessToken = 'access-token-rotated';
      return {
        accessToken,
        // O Google normalmente omite o refresh_token na renovação.
        refreshToken: null,
        scope: 'https://www.googleapis.com/auth/youtube',
        expiryDate: Date.now() + 3_600_000,
      };
    },
    async revoke(token) {
      calls.revokedToken = token;
    },
    async identity() {
      return {
        providerUserId: 'google-provider-user',
        email: 'login@local.dev',
        name: 'Usuário de teste',
      };
    },
  };
}

/** Fake somente em `test/`: mesmo contrato do cliente real da Spotify. */
export function createFakeSpotifyOAuthClient(): FakeOAuthClient {
  let accessToken = 'spotify-access-initial';
  const calls: {
    lastAuthUrl?: AuthUrlOptions;
    exchanged?: { code: string; codeVerifier: string };
    revokedToken?: string;
  } = {};

  return {
    get lastAuthUrl() {
      return calls.lastAuthUrl;
    },
    get exchanged() {
      return calls.exchanged;
    },
    get revokedToken() {
      return calls.revokedToken;
    },
    generateAuthUrl(options) {
      calls.lastAuthUrl = options;
      const params = new URLSearchParams({
        response_type: 'code',
        client_id: 'test-client',
        redirect_uri: 'http://localhost:3000/api/v1/auth/spotify/callback',
        scope: options.scopes.join(' '),
        state: options.state,
        code_challenge: options.codeChallenge,
        code_challenge_method: 'S256',
      });
      return `https://accounts.spotify.com/authorize?${params.toString()}`;
    },
    async exchangeCode(input) {
      calls.exchanged = input;
      return {
        accessToken,
        refreshToken: 'spotify-refresh-initial',
        scope: 'playlist-read-private playlist-modify-private playlist-modify-public',
        expiryDate: Date.now() + 3_600_000,
      };
    },
    async refresh() {
      accessToken = 'spotify-access-rotated';
      return {
        accessToken,
        // A Spotify costuma devolver um novo refresh_token na renovação.
        refreshToken: 'spotify-refresh-rotated',
        scope: 'playlist-modify-private',
        expiryDate: Date.now() + 3_600_000,
      };
    },
    async revoke(token) {
      calls.revokedToken = token;
    },
    async identity() {
      return {
        providerUserId: 'spotify-provider-user',
        email: 'spotify-login@local.dev',
        name: 'Usuário Spotify de teste',
      };
    },
  };
}
