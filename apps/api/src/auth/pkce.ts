import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { HttpError } from './errors';
import type { ConnectionProvider } from './stores';

export interface OAuthState {
  /** Presente no fluxo de conexão; ausente quando o OAuth também inicia a sessão. */
  userId?: string;
  codeVerifier: string;
  ts: number;
  /** Provider que emitiu o state; opcional para compatibilidade com states antigos. */
  provider?: ConnectionProvider;
  /** `login` cria sessão no callback; `connect` exige sessão existente. */
  mode?: 'login' | 'connect';
  /** Nonce de uso único vinculado ao navegador; obrigatório em fluxos de login. */
  nonce?: string;
}

export function createPkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = randomBytes(32).toString('base64url');
  const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');
  return { codeVerifier, codeChallenge };
}

export function encodeState(payload: OAuthState, secret: string): string {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${signature}`;
}

export function decodeState(value: string, secret: string, maxAgeMs = 10 * 60_000): OAuthState {
  const [body, signature] = value.split('.');
  if (!body || !signature) throw new HttpError(400, 'Estado OAuth inválido');

  const expected = createHmac('sha256', secret).update(body).digest('base64url');
  const received = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  if (
    received.length !== expectedBuffer.length ||
    !timingSafeEqual(received, expectedBuffer)
  ) {
    throw new HttpError(400, 'Estado OAuth inválido');
  }

  let payload: OAuthState;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as OAuthState;
  } catch {
    throw new HttpError(400, 'Estado OAuth inválido');
  }

  if (!payload.codeVerifier || typeof payload.ts !== 'number') {
    throw new HttpError(400, 'Estado OAuth inválido');
  }
  if (payload.mode !== 'login' && !payload.userId) {
    throw new HttpError(400, 'Estado OAuth inválido');
  }
  if (payload.ts > Date.now() + 60_000 || Date.now() - payload.ts > maxAgeMs) {
    throw new HttpError(400, 'Estado OAuth expirado');
  }

  return payload;
}
