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
    /** Segredo exclusivo dos webhooks; nunca derivado de SESSION_SECRET. */
    webhookSecret: withDefault(source.WEBHOOK_SECRET, 'dev-only-webhook-secret-change-me'),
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
    lockRenewIntervalMs: positiveInt(
      source.RULE_LOCK_RENEW_INTERVAL_MS,
      Math.floor(positiveInt(source.RULE_LOCK_TTL_MS, 10 * 60 * 1000) / 3),
    ),
    outboxPublisherIntervalMs: positiveInt(source.OUTBOX_PUBLISHER_INTERVAL_MS, 2_000),
    feedCacheMaxAge: positiveInt(source.FEED_CACHE_MAX_AGE, 300),
    pendingReconciliationIntervalMs: positiveInt(source.PENDING_RECONCILIATION_INTERVAL_MS, 60_000),
    publicBaseUrl: withDefault(source.PUBLIC_BASE_URL, 'http://localhost:3000'),
    /** Opt-in explícito para a rota de sessão de desenvolvimento. */
    devSessionEnabled: source.DEV_SESSION_ENABLED?.trim().toLowerCase() === 'true',
  } as const;
}

export const env = readEnv();

const INSECURE_SECRET_PATTERNS = [
  'change-me',
  'change-this',
  'super-secreto',
  'seu-segredo',
  'your-secret',
  'placeholder',
];

function isInsecurePlaceholder(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  if (INSECURE_SECRET_PATTERNS.some((pattern) => normalized.includes(pattern))) return true;
  return (
    normalized === 'secret' ||
    normalized === 'password' ||
    // Base64 de "0123456789abcdef..." usado como placeholder em .env.example.
    normalized.startsWith('mdeymzq1')
  );
}

function validateHttpsUrl(value: string, label: string, problems: string[]): void {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:') problems.push(`${label} deve usar https em produção`);
    if (parsed.username || parsed.password) {
      problems.push(`${label} não deve conter credenciais na URL`);
    }
  } catch {
    problems.push(`${label} deve ser uma URL http(s) absoluta`);
  }
}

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
    'WEBHOOK_SECRET',
    'PUBLIC_BASE_URL',
    'CORS_ORIGIN',
    'YOUTUBE_CLIENT_ID',
    'YOUTUBE_CLIENT_SECRET',
    'YOUTUBE_REDIRECT_URI',
    'SPOTIFY_CLIENT_ID',
    'SPOTIFY_CLIENT_SECRET',
    'SPOTIFY_REDIRECT_URI',
  ] as const;

  for (const key of required) {
    if (!source[key]?.trim()) {
      problems.push(`${key} é obrigatório quando NODE_ENV=production`);
    }
  }

  const sessionSecret = source.SESSION_SECRET?.trim() ?? '';
  if (sessionSecret) {
    if (sessionSecret.length < 32) {
      problems.push('SESSION_SECRET deve ter ao menos 32 caracteres');
    }
    if (isInsecurePlaceholder(sessionSecret)) {
      problems.push('SESSION_SECRET usa um valor de exemplo inseguro');
    }
  }

  const webhookSecret = source.WEBHOOK_SECRET?.trim() ?? '';
  if (webhookSecret) {
    if (webhookSecret.length < 32) {
      problems.push('WEBHOOK_SECRET deve ter ao menos 32 caracteres');
    }
    if (isInsecurePlaceholder(webhookSecret)) {
      problems.push('WEBHOOK_SECRET usa um valor de exemplo inseguro');
    }
    if (webhookSecret === sessionSecret) {
      problems.push('WEBHOOK_SECRET deve ser distinto de SESSION_SECRET');
    }
  }

  for (const key of ['YOUTUBE_CLIENT_SECRET', 'SPOTIFY_CLIENT_SECRET'] as const) {
    const value = source[key]?.trim() ?? '';
    if (value && (value.length < 16 || isInsecurePlaceholder(value))) {
      problems.push(`${key} é fraco ou usa um valor de exemplo`);
    }
  }

  const encryptionKey = source.TOKEN_ENCRYPTION_KEY?.trim();
  if (encryptionKey) {
    if (!isEncryptionKeyValid(encryptionKey)) {
      problems.push(
        'TOKEN_ENCRYPTION_KEY deve conter 32 bytes em base64 (ex.: openssl rand -base64 32)',
      );
    }
    if (isInsecurePlaceholder(encryptionKey)) {
      problems.push('TOKEN_ENCRYPTION_KEY usa um valor de exemplo inseguro');
    }
  }

  const publicBaseUrl = source.PUBLIC_BASE_URL?.trim();
  if (publicBaseUrl) validateHttpsUrl(publicBaseUrl, 'PUBLIC_BASE_URL', problems);

  const corsOrigin = source.CORS_ORIGIN?.trim();
  if (corsOrigin) {
    const origins = corsOrigin.split(',').map((entry) => entry.trim()).filter(Boolean);
    if (origins.length === 0 || origins.includes('*')) {
      problems.push('CORS_ORIGIN deve listar origens explícitas (sem curinga *) em produção');
    }
    for (const origin of origins) {
      if (origin !== '*') validateHttpsUrl(origin, 'CORS_ORIGIN', problems);
    }
  }

  for (const key of ['YOUTUBE_REDIRECT_URI', 'SPOTIFY_REDIRECT_URI'] as const) {
    const value = source[key]?.trim();
    if (value) validateHttpsUrl(value, key, problems);
  }

  if (source.DEV_SESSION_ENABLED?.trim().toLowerCase() === 'true') {
    problems.push('DEV_SESSION_ENABLED não pode ser true em produção');
  }

  if (problems.length > 0) {
    throw new Error(`Configuração de produção inválida:\n- ${problems.join('\n- ')}`);
  }
}
