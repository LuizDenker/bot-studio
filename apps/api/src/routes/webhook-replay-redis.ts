import type { Redis } from 'ioredis';
import { WEBHOOK_REPLAY_TTL_MS, type WebhookReplayGuard } from './webhook-replay';

/**
 * Anti-replay compartilhado entre instâncias: `SET NX PX` grava o `jti` e
 * expira automaticamente, sem estado local por processo.
 */
export class RedisWebhookReplayGuard implements WebhookReplayGuard {
  constructor(
    private readonly redis: Redis,
    private readonly prefix = 'bothub:webhook:jti',
    private readonly ttlMs = WEBHOOK_REPLAY_TTL_MS,
  ) {}

  async consume(jti: string): Promise<boolean> {
    const result = await this.redis.set(this.key(jti), '1', 'PX', this.ttlMs, 'NX');
    return result === 'OK';
  }

  private key(jti: string): string {
    return `${this.prefix}:${jti}`;
  }
}
