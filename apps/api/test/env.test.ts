import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { assertProductionEnv, readEnv } from '../src/env';

const validProduction = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://bot:bot@postgres:5432/bothub',
  REDIS_URL: 'redis://redis:6379',
  SESSION_SECRET: 'x'.repeat(32),
  TOKEN_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  PUBLIC_BASE_URL: 'https://bothub.example.com',
};

describe('configuração da API', () => {
  it('mantém fallbacks seguros fora de produção', () => {
    const parsed = readEnv({ NODE_ENV: 'test', API_PORT: '0', YOUTUBE_DAILY_QUOTA: 'abc' });

    expect(parsed.apiPort).toBe(3001);
    expect(parsed.youtubeDailyQuota).toBe(10_000);
    expect(parsed.sessionSecret).toBe('dev-only-change-me');
    expect(readEnv({ NODE_ENV: ' PRODUCTION ' }).nodeEnv).toBe('production');
    expect(() => assertProductionEnv({ NODE_ENV: 'test' })).not.toThrow();
  });

  it('aceita uma configuração de produção completa', () => {
    expect(() => assertProductionEnv(validProduction)).not.toThrow();
    expect(() => assertProductionEnv({ ...validProduction, NODE_ENV: ' Production ' })).not.toThrow();
  });

  it('reúne todos os secrets obrigatórios em uma única mensagem', () => {
    expect(() => assertProductionEnv({ NODE_ENV: 'production' })).toThrow(
      /Configuração de produção inválida:[\s\S]*DATABASE_URL[\s\S]*TOKEN_ENCRYPTION_KEY[\s\S]*PUBLIC_BASE_URL/,
    );
  });

  it('rejeita sessão curta, chave inválida e URL pública relativa', () => {
    expect(() => assertProductionEnv({ ...validProduction, SESSION_SECRET: 'curta' })).toThrow(
      /SESSION_SECRET deve ter ao menos 32 caracteres/,
    );
    expect(() => assertProductionEnv({ ...validProduction, TOKEN_ENCRYPTION_KEY: 'abc' })).toThrow(
      /TOKEN_ENCRYPTION_KEY deve conter 32 bytes/,
    );
    expect(() =>
      assertProductionEnv({ ...validProduction, PUBLIC_BASE_URL: 'bothub.example.com' }),
    ).toThrow(/PUBLIC_BASE_URL deve ser uma URL http\(s\) absoluta/);
    expect(() =>
      assertProductionEnv({ ...validProduction, PUBLIC_BASE_URL: 'http://bothub.example.com' }),
    ).toThrow(/PUBLIC_BASE_URL deve usar https em produção/);
  });
});
