import { randomBytes } from 'node:crypto';
import type { Redis } from 'ioredis';
import { OAUTH_NONCE_TTL_MS, type OAuthNonceStore } from './oauth-nonce';

/**
 * Nonce compartilhado entre instâncias: `SET NX` evita colisão e `GETDEL`
 * consome o valor atomicamente, fechando a janela de replay entre processos.
 * Requer Redis 6.2+ (o Compose usa Redis 7).
 */
export class RedisOAuthNonceStore implements OAuthNonceStore {
  constructor(
    private readonly redis: Redis,
    private readonly prefix = 'bothub:oauth-nonce',
    private readonly ttlMs = OAUTH_NONCE_TTL_MS,
  ) {}

  async create(): Promise<string> {
    const nonce = randomBytes(24).toString('base64url');
    const result = await this.redis.set(this.key(nonce), '1', 'PX', this.ttlMs, 'NX');
    if (result !== 'OK') throw new Error('Não foi possível registrar o nonce OAuth');
    return nonce;
  }

  async consume(value: string): Promise<boolean> {
    const consumed = await this.redis.getdel(this.key(value));
    return consumed !== null;
  }

  private key(value: string): string {
    return `${this.prefix}:${value}`;
  }
}
