import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';

describe('documentação OpenAPI', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    app = await buildApp({ logger: false });
  });

  afterEach(async () => {
    await app.close();
  });

  it('serve a especificação com as rotas da API', async () => {
    const response = await app.inject({ method: 'GET', url: '/openapi.json' });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('application/json');

    const spec = response.json<{ openapi: string; paths: Record<string, unknown> }>();
    expect(spec.openapi).toBe('3.1.0');
    for (const path of [
      '/health',
      '/health/ready',
      '/metrics',
      '/api/v1/auth/login/youtube',
      '/api/v1/auth/login/spotify',
      '/api/v1/oauth/youtube/start',
      '/api/v1/connections/{provider}',
      '/api/v1/bots/{botId}/rules',
      '/api/v1/bots/{botId}/subscriptions',
      '/feeds/{token}/rss.xml',
      '/webhooks/{provider}',
    ]) {
      expect(spec.paths).toHaveProperty(path);
    }
  });

  it('serve a Swagger UI e o espelho /docs/json', async () => {
    const ui = await app.inject({ method: 'GET', url: '/docs/' });
    expect(ui.statusCode).toBe(200);
    expect(ui.headers['content-type']).toContain('text/html');
    expect(ui.body).toContain('swagger-ui');

    const json = await app.inject({ method: 'GET', url: '/docs/json' });
    expect(json.statusCode).toBe(200);
    expect(json.json<{ openapi: string }>().openapi).toBe('3.1.0');
  });
});
