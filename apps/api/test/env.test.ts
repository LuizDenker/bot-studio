import { describe, expect, it } from 'vitest';
import { assertProductionEnv, readEnv } from '../src/env';

const validProduction = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://bot:bot@postgres:5432/bothub',
  REDIS_URL: 'redis://redis:6379',
  SESSION_SECRET: 'x'.repeat(32),
  TOKEN_ENCRYPTION_KEY: Buffer.from('b'.repeat(32)).toString('base64'),
  WEBHOOK_SECRET: `w${'e'.repeat(31)}`,
  PUBLIC_BASE_URL: 'https://bothub.example.com',
  CORS_ORIGIN: 'https://bothub.example.com',
  YOUTUBE_CLIENT_ID: 'youtube-client-id',
  YOUTUBE_CLIENT_SECRET: 'youtube-client-secret-long',
  YOUTUBE_REDIRECT_URI: 'https://bothub.example.com/api/v1/oauth/youtube/callback',
  SPOTIFY_CLIENT_ID: 'spotify-client-id',
  SPOTIFY_CLIENT_SECRET: 'spotify-client-secret-long',
  SPOTIFY_REDIRECT_URI: 'https://bothub.example.com/api/v1/auth/spotify/callback',
};

describe('configuração da API', () => {
  it('mantém fallbacks seguros fora de produção', () => {
    const parsed = readEnv({ NODE_ENV: 'test', API_PORT: '0', YOUTUBE_DAILY_QUOTA: 'abc' });

    expect(parsed.apiPort).toBe(3001);
    expect(parsed.youtubeDailyQuota).toBe(10_000);
    expect(parsed.sessionSecret).toBe('dev-only-change-me');
    expect(parsed.webhookSecret).toBe('dev-only-webhook-secret-change-me');
    expect(readEnv({ NODE_ENV: ' PRODUCTION ' }).nodeEnv).toBe('production');
    expect(() => assertProductionEnv({ NODE_ENV: 'test' })).not.toThrow();
  });

  it('aceita uma configuração de produção completa', () => {
    expect(() => assertProductionEnv(validProduction)).not.toThrow();
    expect(() => assertProductionEnv({ ...validProduction, NODE_ENV: ' Production ' })).not.toThrow();
  });

  it('reúne todos os secrets obrigatórios em uma única mensagem', () => {
    expect(() => assertProductionEnv({ NODE_ENV: 'production' })).toThrow(
      /Configuração de produção inválida:[\s\S]*DATABASE_URL[\s\S]*TOKEN_ENCRYPTION_KEY[\s\S]*WEBHOOK_SECRET[\s\S]*CORS_ORIGIN[\s\S]*YOUTUBE_CLIENT_ID[\s\S]*SPOTIFY_CLIENT_ID/,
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

  it('rejeita placeholders públicos dos secrets', () => {
    expect(() =>
      assertProductionEnv({
        ...validProduction,
        SESSION_SECRET: 'dev-only-change-this-secret-with-at-least-32-chars',
      }),
    ).toThrow(/SESSION_SECRET usa um valor de exemplo inseguro/);
    expect(() =>
      assertProductionEnv({
        ...validProduction,
        WEBHOOK_SECRET: 'dev-only-webhook-secret-change-me-please',
      }),
    ).toThrow(/WEBHOOK_SECRET usa um valor de exemplo inseguro/);
    expect(() =>
      assertProductionEnv({ ...validProduction, TOKEN_ENCRYPTION_KEY: 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=' }),
    ).toThrow(/TOKEN_ENCRYPTION_KEY usa um valor de exemplo inseguro/);
  });

  it('exige WEBHOOK_SECRET exclusivo e com tamanho mínimo', () => {
    expect(() => assertProductionEnv({ ...validProduction, WEBHOOK_SECRET: undefined })).toThrow(
      /WEBHOOK_SECRET é obrigatório/,
    );
    expect(() => assertProductionEnv({ ...validProduction, WEBHOOK_SECRET: 'curta' })).toThrow(
      /WEBHOOK_SECRET deve ter ao menos 32 caracteres/,
    );
    expect(() =>
      assertProductionEnv({ ...validProduction, WEBHOOK_SECRET: validProduction.SESSION_SECRET }),
    ).toThrow(/WEBHOOK_SECRET deve ser distinto de SESSION_SECRET/);
  });

  it('valida CORS, redirect URIs e credenciais OAuth em produção', () => {
    expect(() => assertProductionEnv({ ...validProduction, CORS_ORIGIN: '*' })).toThrow(
      /CORS_ORIGIN deve listar origens explícitas/,
    );
    expect(() =>
      assertProductionEnv({ ...validProduction, CORS_ORIGIN: 'http://bothub.example.com' }),
    ).toThrow(/CORS_ORIGIN deve usar https em produção/);
    expect(() =>
      assertProductionEnv({
        ...validProduction,
        YOUTUBE_REDIRECT_URI: 'http://bothub.example.com/callback',
      }),
    ).toThrow(/YOUTUBE_REDIRECT_URI deve usar https em produção/);
    expect(() =>
      assertProductionEnv({ ...validProduction, SPOTIFY_CLIENT_SECRET: '123' }),
    ).toThrow(/SPOTIFY_CLIENT_SECRET é fraco/);
  });

  it('rejeita dev-session habilitado em produção', () => {
    expect(() =>
      assertProductionEnv({ ...validProduction, DEV_SESSION_ENABLED: 'true' }),
    ).toThrow(/DEV_SESSION_ENABLED não pode ser true em produção/);
  });
});
