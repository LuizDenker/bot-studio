import Redis from 'ioredis';

export const CACHE_TTL_SECONDS = 24 * 60 * 60;

export interface Cache {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T, ttlSeconds?: number): Promise<void>;
}

export class MemoryCache implements Cache {
  private readonly entries = new Map<string, { value: unknown; expiresAt: number }>();

  async get<T>(key: string): Promise<T | null> {
    const entry = this.entries.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.entries.delete(key);
      return null;
    }
    return entry.value as T;
  }

  async set<T>(key: string, value: T, ttlSeconds = CACHE_TTL_SECONDS): Promise<void> {
    this.entries.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
  }
}

export class RedisCache implements Cache {
  private connection?: Promise<void>;

  constructor(private readonly redis: Redis) {}

  private async ensureConnected(): Promise<void> {
    if (this.redis.status === 'ready') return;
    if (!this.connection) {
      this.connection = this.redis.connect().catch((error: unknown) => {
        this.connection = undefined;
        throw error;
      });
    }
    await this.connection;
  }

  async get<T>(key: string): Promise<T | null> {
    await this.ensureConnected();
    const raw = await this.redis.get(key);
    if (raw === null) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  async set<T>(key: string, value: T, ttlSeconds = CACHE_TTL_SECONDS): Promise<void> {
    await this.ensureConnected();
    await this.redis.set(key, JSON.stringify(value), 'EX', ttlSeconds);
  }
}

export function createCache(url?: string): Cache {
  const target = url ?? process.env.REDIS_URL;
  if (!target || process.env.NODE_ENV === 'test') return new MemoryCache();
  return new RedisCache(
    new Redis(target, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
    }),
  );
}
