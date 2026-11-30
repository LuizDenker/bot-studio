import { randomBytes } from 'node:crypto';

export interface OAuthNonceStore {
  /** Cria um nonce de uso único com validade curta. */
  create(): Promise<string>;
  /** Consome o nonce exatamente uma vez; retorna false se ausente, gasto ou expirado. */
  consume(value: string): Promise<boolean>;
}

const DEFAULT_TTL_MS = 10 * 60 * 1000;
const MAX_NONCES = 10_000;

/**
 * Store em memória: o nonce vive apenas no processo que iniciou o fluxo.
 * Para multiple instâncias, substitua por uma implementação compartilhada (Redis).
 */
export function createInMemoryOAuthNonceStore(ttlMs = DEFAULT_TTL_MS): OAuthNonceStore {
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
