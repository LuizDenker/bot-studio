import { CodeChallengeMethod } from 'google-auth-library';
import { google } from 'googleapis';
import { env } from '../env';
import type { ConnectionProvider } from './stores';

/** Formato comum aos clientes OAuth. `expiryDate` é epoch em milissegundos. */
export interface OAuthTokens {
  accessToken: string | null;
  refreshToken: string | null;
  scope: string | null;
  expiryDate: number | null;
}

/** Alias mantido para compatibilidade com o cliente Google e os testes existentes. */
export type GoogleTokens = OAuthTokens;

export interface AuthUrlOptions {
  state: string;
  codeChallenge: string;
  scopes: string[];
}

/** Identidade retornada pelo provider quando o OAuth também é usado para entrar. */
export interface OAuthIdentity {
  providerUserId: string;
  email: string;
  name?: string | null;
}

export interface OAuthClient {
  generateAuthUrl(options: AuthUrlOptions): string;
  exchangeCode(input: { code: string; codeVerifier: string }): Promise<OAuthTokens>;
  refresh(refreshToken: string): Promise<OAuthTokens>;
  revoke(refreshToken: string): Promise<void>;
  /** Opcional para compatibilidade com clientes que só conectam contas já autenticadas. */
  identity?(accessToken: string): Promise<OAuthIdentity>;
}

/** Alias mantido para compatibilidade com `createGoogleOAuthClient`. */
export type GoogleOAuthClient = OAuthClient;

export type OAuthClientFactory = (provider?: ConnectionProvider) => OAuthClient;

type RawTokens = {
  access_token?: string | null;
  refresh_token?: string | null;
  scope?: string | null;
  expiry_date?: number | null;
};

function toTokens(raw: RawTokens): OAuthTokens {
  return {
    accessToken: raw.access_token ?? null,
    refreshToken: raw.refresh_token ?? null,
    scope: raw.scope ?? null,
    expiryDate: raw.expiry_date ?? null,
  };
}

export function createGoogleOAuthClient(): OAuthClient {
  const client = new google.auth.OAuth2(
    process.env.YOUTUBE_CLIENT_ID,
    process.env.YOUTUBE_CLIENT_SECRET,
    process.env.YOUTUBE_REDIRECT_URI,
  );

  return {
    generateAuthUrl({ state, codeChallenge, scopes }) {
      return client.generateAuthUrl({
        access_type: 'offline',
        scope: scopes,
        state,
        code_challenge: codeChallenge,
        code_challenge_method: CodeChallengeMethod.S256,
        prompt: 'consent',
      });
    },
    async exchangeCode({ code, codeVerifier }) {
      const { tokens } = await client.getToken({ code, codeVerifier });
      return toTokens(tokens);
    },
    async refresh(refreshToken) {
      client.setCredentials({ refresh_token: refreshToken });
      const { credentials } = await client.refreshAccessToken();
      return toTokens(credentials);
    },
    async revoke(refreshToken) {
      client.setCredentials({ refresh_token: refreshToken });
      await client.revokeCredentials();
    },
    async identity(accessToken) {
      const oauth2 = google.oauth2({ version: 'v2', auth: accessToken });
      const { data } = await oauth2.userinfo.get();
      if (!data.id || !data.email) {
        throw new Error('Google não retornou id e e-mail para iniciar a sessão');
      }
      return { providerUserId: data.id, email: data.email, name: data.name ?? null };
    },
  };
}

export interface SpotifyClientConfig {
  clientId?: string;
  clientSecret?: string;
  redirectUri?: string;
}

export interface SpotifyOAuthClient extends OAuthClient {
  /** Client Credentials: usada pela descoberta, que não depende da conta do usuário. */
  clientCredentials(): Promise<OAuthTokens>;
}

const SPOTIFY_AUTHORIZE_URL = 'https://accounts.spotify.com/authorize';
const SPOTIFY_TOKEN_URL = 'https://accounts.spotify.com/api/token';
const SPOTIFY_REVOKE_URL = 'https://accounts.spotify.com/api/token/revoke';

interface SpotifyTokenResponse {
  access_token?: string;
  refresh_token?: string;
  scope?: string;
  expires_in?: number;
}

/** Cliente real da Spotify Web API (OAuth 2.0 Authorization Code + PKCE). */
export function createSpotifyOAuthClient(config: SpotifyClientConfig = {}): SpotifyOAuthClient {
  const clientId = config.clientId ?? env.spotifyClientId;
  const clientSecret = config.clientSecret ?? env.spotifyClientSecret;
  const redirectUri = config.redirectUri ?? env.spotifyRedirectUri;

  function authorization(): string {
    return `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`;
  }

  async function tokenRequest(params: Record<string, string>): Promise<OAuthTokens> {
    const response = await fetch(SPOTIFY_TOKEN_URL, {
      method: 'POST',
      headers: {
        authorization: authorization(),
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ client_id: clientId, ...params }),
    });
    if (!response.ok) {
      throw new Error(`Spotify OAuth respondeu ${response.status}`);
    }
    const raw = (await response.json()) as SpotifyTokenResponse;
    if (!raw.access_token) throw new Error('Spotify não retornou access_token');
    return {
      accessToken: raw.access_token,
      refreshToken: raw.refresh_token ?? null,
      scope: raw.scope ?? null,
      expiryDate:
        typeof raw.expires_in === 'number' ? Date.now() + raw.expires_in * 1000 : null,
    };
  }

  return {
    async identity(accessToken) {
      const response = await fetch('https://api.spotify.com/v1/me', {
        headers: { authorization: `Bearer ${accessToken}` },
      });
      if (!response.ok) throw new Error(`Spotify /me respondeu ${response.status}`);
      const raw = (await response.json()) as {
        id?: string;
        email?: string;
        display_name?: string | null;
      };
      if (!raw.id || !raw.email) {
        throw new Error('Spotify não retornou id e e-mail para iniciar a sessão');
      }
      return { providerUserId: raw.id, email: raw.email, name: raw.display_name ?? null };
    },
    generateAuthUrl({ state, codeChallenge, scopes }) {
      const url = new URL(SPOTIFY_AUTHORIZE_URL);
      url.searchParams.set('response_type', 'code');
      url.searchParams.set('client_id', clientId);
      url.searchParams.set('redirect_uri', redirectUri);
      url.searchParams.set('scope', scopes.join(' '));
      url.searchParams.set('state', state);
      url.searchParams.set('code_challenge', codeChallenge);
      url.searchParams.set('code_challenge_method', 'S256');
      return url.toString();
    },
    exchangeCode({ code, codeVerifier }) {
      return tokenRequest({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
        code_verifier: codeVerifier,
      });
    },
    refresh(refreshToken) {
      return tokenRequest({ grant_type: 'refresh_token', refresh_token: refreshToken });
    },
    async revoke(refreshToken) {
      const response = await fetch(SPOTIFY_REVOKE_URL, {
        method: 'POST',
        headers: {
          authorization: authorization(),
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          token: refreshToken,
          token_type_hint: 'refresh_token',
        }),
      });
      if (!response.ok) throw new Error(`Spotify revoke respondeu ${response.status}`);
    },
    clientCredentials() {
      return tokenRequest({ grant_type: 'client_credentials' });
    },
  };
}

export const defaultOAuthClientFactories: Record<ConnectionProvider, () => OAuthClient> = {
  YOUTUBE: createGoogleOAuthClient,
  SPOTIFY: createSpotifyOAuthClient,
};

/** Cliente padrão: sem argumento significa YouTube (compatibilidade com testes existentes). */
export function resolveOAuthClient(
  factory: OAuthClientFactory | undefined,
  provider: ConnectionProvider = 'YOUTUBE',
): OAuthClient {
  return factory ? factory(provider) : defaultOAuthClientFactories[provider]();
}
