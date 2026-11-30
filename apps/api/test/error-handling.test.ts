import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';

describe('tratamento de erros HTTP', () => {
  it('responde 400 para JSON inválido em vez de 500', async () => {
    const app = await buildApp({ logger: false, allowDevSession: true });

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/dev-session',
      headers: { 'content-type': 'application/json' },
      payload: '{"email":',
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toHaveProperty('error');

    await app.close();
  });
});
