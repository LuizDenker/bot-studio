import Redis from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RedisOAuthNonceStore } from '../src/auth/oauth-nonce-redis';
import { RedisLockStore } from '../src/queues/locks';
import { RedisQuotaBudget } from '../src/queues/quota';
import { RedisWebhookReplayGuard } from '../src/routes/webhook-replay-redis';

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

  it('renova a trava somente com o token do dono', async () => {
    const store = new RedisLockStore(redis, 'bothub:test:lock');
    const key = 'rule:integration-renew';
    await redis.del(`bothub:test:lock:${key}`);

    const handle = await store.acquire(key, 10_000);
    expect(handle).not.toBeNull();
    expect(await store.extend(handle!, 10_000)).toBe(true);
    expect(await store.extend({ key: handle!.key, token: 'intruso' }, 10_000)).toBe(false);

    await store.release(handle!);
    expect(await store.extend(handle!, 10_000)).toBe(false);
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

  it('compartilha nonce OAuth entre instâncias', async () => {
    const prefix = 'bothub:test:oauth-nonce';
    const issuer = new RedisOAuthNonceStore(redis, prefix, 60_000);
    const callbackApp = new RedisOAuthNonceStore(redis, prefix, 60_000);
    const nonce = await issuer.create();

    try {
      expect(await callbackApp.consume(nonce)).toBe(true);
      expect(await issuer.consume(nonce)).toBe(false);
    } finally {
      await redis.del(`${prefix}:${nonce}`);
    }
  });

  it('compartilha jti de webhook entre instâncias', async () => {
    const prefix = 'bothub:test:webhook:jti';
    const apiA = new RedisWebhookReplayGuard(redis, prefix, 60_000);
    const apiB = new RedisWebhookReplayGuard(redis, prefix, 60_000);
    const jti = `integration-${Date.now()}`;

    try {
      expect(await apiA.consume(jti)).toBe(true);
      expect(await apiB.consume(jti)).toBe(false);
      expect(await apiB.consume(`${jti}-outro`)).toBe(true);
    } finally {
      await redis.del(`${prefix}:${jti}`);
      await redis.del(`${prefix}:${jti}-outro`);
    }
  });
});
