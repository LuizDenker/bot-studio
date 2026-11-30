export interface WebhookReplayGuard {
  /** Consome o identificador uma única vez; retorna false se já foi usado. */
  consume(jti: string): Promise<boolean>;
}

/** Cobre a tolerância de timestamp de 5 minutos com folga para tráfego em fila. */
export const WEBHOOK_REPLAY_TTL_MS = 6 * 60 * 1000;
const MAX_ENTRIES = 10_000;

/** Guarda em memória os jtis já aceitos quando nenhum Redis é injetado. */
export function createInMemoryWebhookReplayGuard(ttlMs = WEBHOOK_REPLAY_TTL_MS): WebhookReplayGuard {
  const seen = new Map<string, number>();

  function prune(now: number): void {
    for (const [jti, expiresAt] of seen) {
      if (expiresAt <= now) seen.delete(jti);
    }
    while (seen.size > MAX_ENTRIES) {
      const oldest = seen.keys().next().value;
      if (!oldest) break;
      seen.delete(oldest);
    }
  }

  return {
    async consume(jti) {
      const now = Date.now();
      prune(now);
      if (seen.has(jti)) return false;
      seen.set(jti, now + ttlMs);
      return true;
    },
  };
}
