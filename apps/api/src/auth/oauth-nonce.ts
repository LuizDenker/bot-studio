import { randomBytes } from 'node:crypto';

export interface OAuthNonceStore {
  /** Cria um nonce de uso único com validade curta. */
  create(): Promise<string>;
  /** Consome o nonce exatamente uma vez; retorna false se ausente, gasto ou expirado. */
  consume(value: string): Promise<boolean>;
}

/** Mesmo valor do cookie `bothub_oauth_nonce` em `routes/auth.ts`. */
export const OAUTH_NONCE_TTL_MS = 10 * 60 * 1000;
const MAX_NONCES = 10_000;

/** Store em memória, usado quando nenhum cliente Redis é injetado (testes/embeds). */
export function createInMemoryOAuthNonceStore(ttlMs = OAUTH_NONCE_TTL_MS): OAuthNonceStore {
  const nonces = new Map<string, number>();

  function prune(now: number): void {
    for (const [nonce, expiresAt] of nonces) {
      if (expiresAt <= now) nonces.delete(nonce);
    }
    while (nonces.size > MAX_NONCES) {
      const oldest = nonces.keys().next().value;
      if (!oldest) break;
      nonces.delete(oldest);
    }
  }

  return {
    async create() {
      const now = Date.now();
      prune(now);
      const nonce = randomBytes(24).toString('base64url');
      nonces.set(nonce, now + ttlMs);
      return nonce;
    },
    async consume(value) {
      const now = Date.now();
      prune(now);
      const expiresAt = nonces.get(value);
      if (!expiresAt || expiresAt <= now) return false;
      nonces.delete(value);
      return true;
    },
  };
}
