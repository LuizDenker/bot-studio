import type { Redis } from 'ioredis';
import { QuotaExceededError, type QuotaBudget, type QuotaDecision } from '@bothub/core';

const CONSUME_SCRIPT = `
local current = tonumber(redis.call('GET', KEYS[1]) or '0')
local limit = tonumber(ARGV[1])
local units = tonumber(ARGV[2])
if current + units > limit then
  return {0, current, limit}
end
local used = redis.call('INCRBY', KEYS[1], units)
if current == 0 then
  redis.call('PEXPIRE', KEYS[1], tonumber(ARGV[3]))
end
return {1, used, limit}
`;

const QUOTA_TIMEZONE = 'America/Los_Angeles';

interface ZoneParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

function partsInZone(date: Date, timeZone: string): ZoneParts {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((part) => part.type === type)?.value ?? 0);
  const hour = read('hour');
  return {
    year: read('year'),
    month: read('month'),
    day: read('day'),
    hour: hour === 24 ? 0 : hour,
    minute: read('minute'),
  };
}

/** Próxima meia-noite no fuso da cota do YouTube (PST/PDT). */
export function nextQuotaReset(now: Date, timeZone = QUOTA_TIMEZONE): Date {
  const current = partsInZone(now, timeZone);
  const todayUtc = Date.UTC(current.year, current.month - 1, current.day);
  const localAsUtc = Date.UTC(
    current.year,
    current.month - 1,
    current.day,
    current.hour,
    current.minute,
  );
  const offsetMs = localAsUtc - Math.floor(now.getTime() / 60_000) * 60_000;
  let candidate = todayUtc - offsetMs + 24 * 60 * 60 * 1000;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const at = new Date(candidate);
    const parts = partsInZone(at, timeZone);
    if (parts.hour === 0 && parts.minute === 0) return at;
    const partsAsUtc = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
    );
    const partsOffset = partsAsUtc - Math.floor(candidate / 60_000) * 60_000;
    const midnight = Date.UTC(parts.year, parts.month - 1, parts.day) - partsOffset;
    candidate = midnight > now.getTime() ? midnight : midnight + 24 * 60 * 60 * 1000;
  }
  return new Date(candidate);
}

function quotaDateKey(at: Date, timeZone = QUOTA_TIMEZONE): string {
  const parts = partsInZone(at, timeZone);
  return `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
}

export interface QuotaBudgetOptions {
  limit?: number;
  keyPrefix?: string;
  timeZone?: string;
  now?: () => Date;
}

/** Orçamento diário atômico no Redis (`yt:quota:YYYY-MM-DD`). */
export class RedisQuotaBudget implements QuotaBudget {
  private readonly limit: number;
  private readonly prefix: string;
  private readonly timeZone: string;
  private readonly now: () => Date;

  constructor(
    private readonly redis: Redis,
    options: QuotaBudgetOptions = {},
  ) {
    this.limit = options.limit ?? 10_000;
    this.prefix = options.keyPrefix ?? 'yt:quota';
    this.timeZone = options.timeZone ?? QUOTA_TIMEZONE;
    this.now = options.now ?? (() => new Date());
  }

  private key(at: Date): string {
    return `${this.prefix}:${quotaDateKey(at, this.timeZone)}`;
  }

  async consume(units: number): Promise<QuotaDecision> {
    const at = this.now();
    const resetAt = nextQuotaReset(at, this.timeZone);
    const response = (await this.redis.eval(
      CONSUME_SCRIPT,
      1,
      this.key(at),
      String(this.limit),
      String(units),
      String(Math.max(1, resetAt.getTime() - at.getTime())),
    )) as [number, number, number];
    const [allowed, used, limit] = response;
    if (allowed !== 1) {
      await this.pauseUntil(resetAt);
      throw new QuotaExceededError('Cota diária do YouTube excedida', resetAt);
    }
    return { allowed: true, used: Number(used), limit: Number(limit), resetAt };
  }

  async usage(): Promise<QuotaDecision> {
    const at = this.now();
    const used = Number((await this.redis.get(this.key(at))) ?? 0);
    return {
      allowed: used < this.limit,
      used,
      limit: this.limit,
      resetAt: nextQuotaReset(at, this.timeZone),
    };
  }

  async pauseUntil(at: Date): Promise<void> {
    const now = this.now();
    const ttlMs = Math.max(1, at.getTime() - now.getTime());
    await this.redis.set(`${this.prefix}:paused`, at.toISOString(), 'PX', ttlMs);
  }

  async isPaused(): Promise<Date | null> {
    const raw = await this.redis.get(`${this.prefix}:paused`);
    if (!raw) return null;
    const at = new Date(raw);
    return Number.isNaN(at.getTime()) ? null : at;
  }
}
