import type { IncomingMessage, RequestOptions } from 'node:http';
import https from 'node:https';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchSafe } from '../src/providers/http';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('fetchSafe: IP validado é o IP da conexão', () => {
  it('fixa o endereço resolvido no lookup da conexão e não resolve novamente', async () => {
    let capturedLookup: RequestOptions['lookup'] | undefined;

    vi.spyOn(https, 'request').mockImplementation(
      ((
        _url: unknown,
        options: RequestOptions,
        callback: (response: IncomingMessage) => void,
      ) => {
        capturedLookup = options.lookup;
        const response = new PassThrough() as unknown as IncomingMessage;
        Object.assign(response, { statusCode: 200, headers: { 'content-type': 'text/plain' } });
        const request = new PassThrough();
        process.nextTick(() => {
          callback(response);
          (response as unknown as PassThrough).end('conectado-no-ip-fixado');
        });
        return request;
      }) as never,
    );

    const resolveHosts = vi.fn(async () => ['93.184.216.34']);
    const result = await fetchSafe('https://exemplo.test/feed', { resolveHosts });

    expect(result.body).toBe('conectado-no-ip-fixado');
    expect(resolveHosts).toHaveBeenCalledTimes(1);
    expect(capturedLookup).toBeTypeOf('function');

    type LookupCallback = (error: Error | null, address: string, family: number) => void;
    const invoke = capturedLookup as unknown as (
      hostname: string,
      options: object,
      callback: LookupCallback,
    ) => void;
    const resolved: Array<{ address: string; family: number }> = [];
    invoke('host-diferente.test', {}, (error, address, family) => {
      expect(error).toBeNull();
      resolved.push({ address, family });
    });
    expect(resolved).toEqual([{ address: '93.184.216.34', family: 4 }]);
  });

  it('bloqueia NAT64 que incorpora IPv4 privado', async () => {
    await expect(
      fetchSafe('https://exemplo.test/', { resolveHosts: async () => ['64:ff9b::ac10:0001'] }),
    ).rejects.toMatchObject({ code: 'SSRF_BLOCKED' });
  });

  it('bloqueia 6to4 e Teredo com IPv4 privado incorporado', async () => {
    await expect(
      fetchSafe('https://exemplo.test/', { resolveHosts: async () => ['2002:ac10:0001::'] }),
    ).rejects.toMatchObject({ code: 'SSRF_BLOCKED' });
    await expect(
      fetchSafe('https://exemplo.test/', { resolveHosts: async () => ['2001:0:ac10:1::'] }),
    ).rejects.toMatchObject({ code: 'SSRF_BLOCKED' });
  });
});
