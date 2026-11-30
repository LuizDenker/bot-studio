import Redis from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RedisLockStore } from '../src/queues/locks';
import { RedisQuotaBudget } from '../src/queues/quota';

const url = process.env.REDIS_URL;

/** Teste opcional: rode com REDIS_URL=redis://localhost:6379 para validar contra Redis real. */
describe.skipIf(!url)('Redis (integração)', () => {
  let redis: Redis;

  beforeAll(() => {
    redis = new Redis(url!, { maxRetriesPerRequest: null });
  });

  afterAll(async () => {
    await redis.quit();
  });

  it('aplica trava distribuída por ruleId com liberação segura', async () => {
    const store = new RedisLockStore(redis, 'bothub:test:lock');
    await redis.del('bothub:test:lock:rule:integration-1');

    const first = await store.acquire('rule:integration-1', 10_000);
    expect(first).not.toBeNull();
    expect(await store.acquire('rule:integration-1', 10_000)).toBeNull();

    // Um token diferente não pode liberar a trava de outro dono.
    await store.release({ key: first!.key, token: 'intruso' });
    expect(await store.acquire('rule:integration-1', 10_000)).toBeNull();

    await store.release(first!);
    const again = await store.acquire('rule:integration-1', 10_000);
    expect(again).not.toBeNull();
    await store.release(again!);
  });

  it('consome cota atomicamente e pausa quando estoura', async () => {
    await redis.del('bothub:test:quota:2026-11-27');
    await redis.del('bothub:test:quota:paused');
    const budget = new RedisQuotaBudget(redis, {
      limit: 100,
      keyPrefix: 'bothub:test:quota',
      now: () => new Date('2026-11-27T12:00:00Z'),
    });

    expect((await budget.consume(60)).used).toBe(60);
    expect((await budget.consume(40)).used).toBe(100);
    await expect(budget.consume(1)).rejects.toThrow('Cota diária do YouTube excedida');
    expect((await budget.usage()).used).toBe(100);
    expect(await budget.isPaused()).toBeInstanceOf(Date);
  });
});
