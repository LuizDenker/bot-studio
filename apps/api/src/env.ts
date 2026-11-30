import { isEncryptionKeyValid } from './auth/crypto';

type EnvSource = Record<string, string | undefined>;

function positiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function withDefault(value: string | undefined, fallback: string): string {
  return value?.trim() ? value : fallback;
}

/** Leitura única e tolerante em dev/test; produção é validada por `assertProductionEnv`. */
export function readEnv(source: EnvSource = process.env) {
  return {
    nodeEnv: withDefault(source.NODE_ENV, 'development').trim().toLowerCase(),
    apiPort: positiveInt(source.API_PORT, 3001),
    logLevel: withDefault(source.LOG_LEVEL, 'info'),
    corsOrigin: withDefault(source.CORS_ORIGIN, 'http://localhost:3000'),
    sessionSecret: withDefault(source.SESSION_SECRET, 'dev-only-change-me'),
    tokenEncryptionKey: withDefault(source.TOKEN_ENCRYPTION_KEY, ''),
    databaseUrl: withDefault(source.DATABASE_URL, 'postgresql://bot:bot@localhost:5432/bothub'),
    redisUrl: withDefault(source.REDIS_URL, 'redis://localhost:6379'),
    youtubeDailyQuota: positiveInt(source.YOUTUBE_DAILY_QUOTA, 10_000),
    spotifyClientId: withDefault(source.SPOTIFY_CLIENT_ID, ''),
    spotifyClientSecret: withDefault(source.SPOTIFY_CLIENT_SECRET, ''),
    spotifyRedirectUri: withDefault(
      source.SPOTIFY_REDIRECT_URI,
      'http://localhost:3000/api/v1/auth/spotify/callback',
    ),
    workerConcurrency: positiveInt(source.WORKER_CONCURRENCY, 5),
    lockTtlMs: positiveInt(source.RULE_LOCK_TTL_MS, 10 * 60 * 1000),
    publicBaseUrl: withDefault(source.PUBLIC_BASE_URL, 'http://localhost:3000'),
  } as const;
}

export const env = readEnv();

/**
 * Em produção, secrets faltando ou fracos devem quebrar o boot com uma mensagem
 * única e acionável, em vez de virarem 500 espalhados ou tokens descriptografáveis.
 */
export function assertProductionEnv(source: EnvSource = process.env): void {
  if (source.NODE_ENV?.trim().toLowerCase() !== 'production') return;

  const problems: string[] = [];
  const required = [
    'DATABASE_URL',
    'REDIS_URL',
    'SESSION_SECRET',
    'TOKEN_ENCRYPTION_KEY',
    'PUBLIC_BASE_URL',
  ] as const;

  for (const key of required) {
    if (!source[key]?.trim()) {
      problems.push(`${key} é obrigatório quando NODE_ENV=production`);
    }
  }

  const sessionSecret = source.SESSION_SECRET?.trim() ?? '';
  if (sessionSecret && sessionSecret.length < 32) {
    problems.push('SESSION_SECRET deve ter ao menos 32 caracteres');
  }

  const encryptionKey = source.TOKEN_ENCRYPTION_KEY?.trim();
  if (encryptionKey && !isEncryptionKeyValid(encryptionKey)) {
    problems.push(
      'TOKEN_ENCRYPTION_KEY deve conter 32 bytes em base64 (ex.: openssl rand -base64 32)',
    );
  }

  const publicBaseUrl = source.PUBLIC_BASE_URL?.trim();
  if (publicBaseUrl) {
    try {
      const parsed = new URL(publicBaseUrl);
      if (parsed.protocol !== 'https:') {
        problems.push('PUBLIC_BASE_URL deve usar https em produção');
      }
    } catch {
      problems.push('PUBLIC_BASE_URL deve ser uma URL http(s) absoluta');
    }
  }

  if (problems.length > 0) {
    throw new Error(`Configuração de produção inválida:\n- ${problems.join('\n- ')}`);
  }
}
