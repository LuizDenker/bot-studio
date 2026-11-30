import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiFetch, feedUrl } from './api';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('apiFetch', () => {
  it('envia credenciais e JSON e devolve o corpo parseado', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ bots: [] }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiFetch<{ bots: unknown[] }>('/api/v1/bots')).resolves.toEqual({ bots: [] });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/bots',
      expect.objectContaining({ credentials: 'include' }),
    );
  });

  it('transforma { error } em ApiError com status', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 401,
        json: async () => ({ error: 'Não autenticado' }),
      })),
    );

    await expect(apiFetch('/api/v1/bots')).rejects.toMatchObject({
      name: 'ApiError',
      status: 401,
      message: 'Não autenticado',
    });
    expect(new ApiError('x', 500).status).toBe(500);
  });

  it('aceita 204 sem corpo', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, status: 204, text: async () => '' })),
    );
    await expect(apiFetch('/api/v1/connections/youtube', { method: 'DELETE' })).resolves.toBe(
      undefined,
    );
  });

  it('aborta com ApiError 408 quando o servidor demora além do timeout', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => {
            reject((init.signal as AbortSignal).reason);
          });
        }),
      ),
    );

    await expect(apiFetch('/api/v1/bots', { timeoutMs: 20 })).rejects.toMatchObject({
      name: 'ApiError',
      status: 408,
      message: 'Tempo limite da API excedido',
    });
  });

  it('repassa o motivo de um sinal externo cancelado', async () => {
    const controller = new AbortController();
    controller.abort(new ApiError('Requisição cancelada pelo cliente', 499));
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => {
            reject((init.signal as AbortSignal).reason);
          });
        }),
      ),
    );

    await expect(
      apiFetch('/api/v1/bots', { signal: controller.signal, timeoutMs: 1000 }),
    ).rejects.toMatchObject({ name: 'ApiError', status: 499 });
  });
});

describe('feedUrl', () => {
  it('monta o caminho correto para cada formato', () => {
    expect(feedUrl('abc123', 'RSS_FEED')).toBe('/feeds/abc123/rss.xml');
    expect(feedUrl('abc123', 'M3U8')).toBe('/feeds/abc123/playlist.m3u8');
    expect(feedUrl('abc123', 'XSPF')).toBe('/feeds/abc123/playlist.xspf');
    expect(feedUrl('abc123', 'OPML')).toBe('/feeds/abc123/subscriptions.opml');
  });
});
