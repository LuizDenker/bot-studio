import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { createInMemoryOAuthStore, createInMemorySessionStore } from './support';

const opened: Array<Awaited<ReturnType<typeof buildApp>>> = [];

afterEach(async () => {
  await Promise.all(opened.splice(0).map((app) => app.close()));
});

describe('auditoria de release', () => {
  it('não grava a query string de requisições com segredos', async () => {
    const lines: string[] = [];
    const app = await buildApp({
      logger: {
        level: 'info',
        stream: {
          write(line: string) {
            lines.push(line);
          },
        },
      },
      readinessProbes: {},
    });
    opened.push(app);

    const response = await app.inject({ method: 'GET', url: '/health?code=SEGREDO_OAUTH&state=SEGREDO_CSRF' });
    expect(response.statusCode).toBe(200);

    const log = lines.join('\n');
    expect(log.length).toBeGreaterThan(0);
    expect(log).not.toContain('SEGREDO_OAUTH');
    expect(log).not.toContain('SEGREDO_CSRF');
    expect(log).not.toContain('code=');
    expect(log).not.toContain('state=');
  });

  it('não expõe detalhes de dependência em /health/ready', async () => {
    const secret = 'postgres://bot:SENHA_BANCO@db.interna:5432/bothub';
    const app = await buildApp({
      logger: false,
      readinessProbes: {
        database: async () => {
          throw new Error(secret);
        },
      },
    });
    opened.push(app);

    const response = await app.inject({ method: 'GET', url: '/health/ready' });
    expect(response.statusCode).toBe(503);
    expect(response.body).not.toContain('SENHA_BANCO');
    expect(response.body).not.toContain('db.interna');
    expect(response.json()).toMatchObject({
      status: 'degraded',
      checks: { database: { status: 'error', error: 'dependência indisponível' } },
    });
  });

  it('mantém dev-session indisponível em produção mesmo com opt-in forçado', async () => {
    const app = await buildApp({
      logger: false,
      nodeEnv: 'production',
      allowDevSession: true,
      sessionStore: createInMemorySessionStore(),
      oauthStore: createInMemoryOAuthStore(),
    });
    opened.push(app);

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/dev-session',
      payload: { email: 'atacante@example.com' },
    });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ error: 'Rota indisponível' });
  });
});
