import { randomUUID } from 'node:crypto';
import type { Redis } from 'ioredis';
import type { LockHandle, LockStore } from '@bothub/core';

const RELEASE_SCRIPT = `
if redis.call('get', KEYS[1]) == ARGV[1] then
  return redis.call('del', KEYS[1])
end
return 0
`;

const EXTEND_SCRIPT = `
if redis.call('get', KEYS[1]) == ARGV[1] then
  return redis.call('pexpire', KEYS[1], ARGV[2])
end
return 0
`;

/** Trava distribuída com SET NX PX e liberação atômica por token. */
export class RedisLockStore implements LockStore {
  constructor(
    private readonly redis: Redis,
    private readonly prefix = 'bothub:lock',
  ) {}

  async acquire(key: string, ttlMs: number): Promise<LockHandle | null> {
    const fullKey = `${this.prefix}:${key}`;
    const token = randomUUID();
    const result = await this.redis.set(fullKey, token, 'PX', ttlMs, 'NX');
    return result === 'OK' ? { key: fullKey, token } : null;
  }

  async release(handle: LockHandle): Promise<void> {
    await this.redis.eval(RELEASE_SCRIPT, 1, handle.key, handle.token);
  }

  /** Renova o TTL somente enquanto o token ainda pertencer a esta execução. */
  async extend(handle: LockHandle, ttlMs: number): Promise<boolean> {
    const result = await this.redis.eval(EXTEND_SCRIPT, 1, handle.key, handle.token, String(ttlMs));
    return Number(result) === 1;
  }
}
