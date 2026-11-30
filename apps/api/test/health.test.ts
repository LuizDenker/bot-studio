import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';

describe('GET /health', () => {
  it('responde 200 com status ok', async () => {
    const app = await buildApp({ logger: false });

    const response = await app.inject({ method: 'GET', url: '/health' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: 'ok' });

    await app.close();
  });
});

describe('GET /health/ready', () => {
  it('responde 200 quando todas as dependências estão prontas', async () => {
    const app = await buildApp({
      logger: false,
      readinessProbes: {
        database: async () => true,
        redis: () => true,
      },
    });

    const response = await app.inject({ method: 'GET', url: '/health/ready' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      status: 'ok',
      checks: {
        database: { status: 'ok' },
        redis: { status: 'ok' },
      },
    });

    await app.close();
  });

  it('responde 503 e detalha a dependência que falhou', async () => {
    const app = await buildApp({
      logger: false,
      readinessProbes: {
        database: async () => true,
        redis: async () => {
          throw new Error('redis down');
        },
      },
    });

    const response = await app.inject({ method: 'GET', url: '/health/ready' });
    const body = response.json<{ status: string; checks: Record<string, { error?: string }> }>();

    expect(response.statusCode).toBe(503);
    expect(body.status).toBe('degraded');
    expect(body.checks.database).toMatchObject({ status: 'ok' });
    expect(body.checks.redis).toMatchObject({ status: 'error', error: 'dependência indisponível' });
    expect(response.body).not.toContain('redis down');

    await app.close();
  });

  it('registra o erro interno no log sem expor a mensagem na resposta', async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk, _encoding, callback) {
        lines.push(chunk.toString());
        callback();
      },
    });
    const app = await buildApp({
      logger: { level: 'error', stream },
      readinessProbes: {
        database: async () => {
          throw new Error('postgres://segredo@host-interno:5432');
        },
      },
    });

    try {
      const response = await app.inject({ method: 'GET', url: '/health/ready' });
      expect(response.statusCode).toBe(503);
      expect(response.body).not.toContain('host-interno');
      expect(response.body).not.toContain('postgres://');
      expect(lines.join('')).toContain('postgres://segredo@host-interno:5432');
    } finally {
      await app.close();
    }
  });

  it('também marca fallback quando o probe retorna falso', async () => {
    const app = await buildApp({
      logger: false,
      readinessProbes: { database: () => false },
    });

    const response = await app.inject({ method: 'GET', url: '/health/ready' });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({
      status: 'degraded',
      checks: { database: { status: 'error', error: 'dependência indisponível' } },
    });

    await app.close();
  });
});
