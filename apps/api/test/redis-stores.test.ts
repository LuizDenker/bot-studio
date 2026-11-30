import { describe, expect, it } from 'vitest';
import { OAUTH_NONCE_TTL_MS } from '../src/auth/oauth-nonce';
import { RedisOAuthNonceStore } from '../src/auth/oauth-nonce-redis';
import { WEBHOOK_REPLAY_TTL_MS } from '../src/routes/webhook-replay';
import { RedisWebhookReplayGuard } from '../src/routes/webhook-replay-redis';
import { createFakeRedis } from './support-redis';

describe('stores compartilhados em Redis', () => {
  it('nonce OAuth usa SET NX PX e GETDEL entre instâncias', async () => {
    const fake = createFakeRedis();
    const issuer = new RedisOAuthNonceStore(fake.asRedis());
    const callback = new RedisOAuthNonceStore(fake.asRedis());

    const nonce = await issuer.create();

    expect(nonce).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(fake.setCalls).toHaveLength(1);
    expect(fake.setCalls[0]).toMatchObject({
      key: `bothub:oauth-nonce:${nonce}`,
      value: '1',
    });
    expect(fake.setCalls[0]?.args).toEqual(['PX', OAUTH_NONCE_TTL_MS, 'NX']);
    expect(fake.data.size).toBe(1);

    expect(await callback.consume(nonce)).toBe(true);
    expect(await issuer.consume(nonce)).toBe(false);
    expect(fake.getdelCalls).toEqual([
      `bothub:oauth-nonce:${nonce}`,
      `bothub:oauth-nonce:${nonce}`,
    ]);
    expect(fake.data.size).toBe(0);
  });

  it('jti de webhook usa SET NX PX e bloqueia replay entre instâncias', async () => {
    const fake = createFakeRedis();
    const apiA = new RedisWebhookReplayGuard(fake.asRedis());
    const apiB = new RedisWebhookReplayGuard(fake.asRedis());

    expect(await apiA.consume('entrega-123')).toBe(true);
    expect(fake.setCalls[0]).toMatchObject({
      key: 'bothub:webhook:jti:entrega-123',
      value: '1',
    });
    expect(fake.setCalls[0]?.args).toEqual(['PX', WEBHOOK_REPLAY_TTL_MS, 'NX']);

    expect(await apiB.consume('entrega-123')).toBe(false);
    expect(await apiB.consume('entrega-456')).toBe(true);
    expect(fake.setResults).toEqual(['OK', null, 'OK']);
  });
});
