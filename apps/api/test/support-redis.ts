import type { Redis } from 'ioredis';

export interface RedisSetCall {
  key: string;
  value: string;
  args: unknown[];
}

/** Redis mínimo para testar atomicidade/TTL sem depender de um servidor real. */
export interface FakeRedis {
  readonly data: Map<string, string>;
  readonly setCalls: RedisSetCall[];
  readonly setResults: Array<'OK' | null>;
  readonly getdelCalls: string[];
  set(key: string, value: string, ...args: unknown[]): Promise<'OK' | null>;
  getdel(key: string): Promise<string | null>;
  /** Necessário para o store Redis do @fastify/rate-limit. */
  defineCommand(name: string, options: { numberOfKeys: number; lua: string }): void;
  asRedis(): Redis;
}

export function createFakeRedis(): FakeRedis {
  const data = new Map<string, string>();
  const setCalls: RedisSetCall[] = [];
  const setResults: Array<'OK' | null> = [];
  const getdelCalls: string[] = [];

  const fake: FakeRedis = {
    data,
    setCalls,
    setResults,
    getdelCalls,
    async set(key, value, ...args) {
      setCalls.push({ key, value, args });
      const result = args.includes('NX') && data.has(key) ? null : 'OK';
      if (result === 'OK') data.set(key, value);
      setResults.push(result);
      return result;
    },
    async getdel(key) {
      getdelCalls.push(key);
      const value = data.get(key) ?? null;
      data.delete(key);
      return value;
    },
    defineCommand(name, _options) {
      if (name !== 'rateLimit') return;
      // Equivale ao Lua do @fastify/rate-limit para os testes: incremento e TTL fixo.
      (fake as unknown as Record<string, unknown>).rateLimit = (
        key: string,
        timeWindow: number,
        _max: number,
        _continueExceeding: unknown,
        _exponentialBackoff: unknown,
        callback: (error: Error | null, result: [number, number]) => void,
      ) => {
        const current = Number(data.get(key) ?? '0') + 1;
        data.set(key, String(current));
        callback(null, [current, current === 1 ? timeWindow : 60_000]);
      };
    },
    asRedis: () => fake as unknown as Redis,
  };

  return fake;
}
