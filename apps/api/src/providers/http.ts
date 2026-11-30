import { lookup } from 'node:dns/promises';
import type { IncomingHttpHeaders, IncomingMessage, RequestOptions } from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';
import { Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import { ProviderError, toProviderError } from './errors';

export const USER_AGENT = 'bothub/0.1 (+https://github.com/bothub; feed discovery)';

export interface SafeFetchOptions {
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  resolveHosts?: (hostname: string) => Promise<string[]>;
  signal?: AbortSignal;
  headers?: Record<string, string>;
  method?: 'GET' | 'POST' | 'DELETE';
  body?: string;
}

export interface SafeFetchResult {
  body: string;
  url: string;
  contentType: string | null;
}

interface PinnedAddress {
  address: string;
  family: number;
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

function isPublicIpv4(address: string): boolean {
  const [a = 0, b = 0, c = 0] = address.split('.').map(Number);
  if (a === 0 || a === 10 || a === 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 192 && b === 0 && c === 0) return false;
  if (a === 192 && b === 0 && c === 2) return false; // documentação
  if (a === 198 && (b === 18 || b === 19)) return false;
  if (a === 198 && b === 51 && c === 100) return false; // documentação
  if (a === 203 && b === 0 && c === 113) return false; // documentação
  if (a >= 240) return false; // reservado IETF
  return a < 224;
}

/** Expande um IPv6 para 8 grupos de 16 bits; retorna null se inválido. */
function ipv6Groups(address: string): number[] | null {
  if (isIP(address) !== 6) return null;
  const parts = address.split('::');
  if (parts.length > 2) return null;
  const head = parts[0] ? parts[0].split(':') : [];
  const tail = parts.length === 2 && parts[1] ? parts[1].split(':') : [];
  const fill = 8 - head.length - tail.length;
  if (fill < 0 || (parts.length === 2 && fill === 0)) return null;
  const groups = [...head, ...Array<string>(fill).fill('0'), ...tail].map((group) =>
    parseInt(group, 16),
  );
  return groups.length === 8 && groups.every((group) => Number.isInteger(group)) ? groups : null;
}

function isPublicIp(address: string): boolean {
  const normalized = address.toLowerCase().split('%')[0] ?? address;
  if (isIP(normalized) === 4) return isPublicIpv4(normalized);
  if (isIP(normalized) !== 6) return false;

  if (normalized === '::1' || normalized === '::') return false;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(normalized);
  if (mapped?.[1]) return isPublicIpv4(mapped[1]);
  const compatible = /^::(\d+\.\d+\.\d+\.\d+)$/.exec(normalized);
  if (compatible?.[1]) return isPublicIpv4(compatible[1]);
  if (/^f[cd][0-9a-f]:/.test(normalized)) return false; // fc00::/7 (ULA)
  if (/^fe[89ab][0-9a-f]:/.test(normalized)) return false; // fe80::/10 (link-local)
  if (normalized.startsWith('2001:db8')) return false; // documentação
  if (/^2001:0(?:[0-9a-f]*:|:)/.test(normalized)) return false; // Teredo
  if (normalized.startsWith('2002:')) return false; // 6to4

  // NAT64 (64:ff9b::/96 e 64:ff9b:1::/48) incorpora um IPv4 nos últimos 32 bits.
  if (normalized.startsWith('64:ff9b:')) {
    const groups = ipv6Groups(normalized);
    if (!groups) return false;
    const high = groups[6] ?? 0;
    const low = groups[7] ?? 0;
    const embedded = `${high >> 8}.${high & 0xff}.${low >> 8}.${low & 0xff}`;
    return isPublicIpv4(embedded);
  }
  return true;
}

export function assertSafeUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ProviderError('URL inválida', 'SSRF_BLOCKED');
  }
  if (url.protocol !== 'https:') {
    throw new ProviderError('Apenas URLs HTTPS são permitidas', 'SSRF_BLOCKED');
  }
  if (url.username || url.password) {
    throw new ProviderError('Credenciais na URL não são permitidas', 'SSRF_BLOCKED');
  }
  return url;
}

/**
 * Resolve e valida todos os endereços do host. Retorna o endereço que será fixado
 * na conexão — a mesma resolução usada na validação, evitando DNS rebinding.
 */
async function resolvePinnedAddress(
  url: URL,
  resolveHosts: (hostname: string) => Promise<string[]>,
): Promise<PinnedAddress> {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host)) {
    const family = isIP(host);
    if (!isPublicIp(host)) {
      throw new ProviderError(`Host bloqueado por SSRF: ${host}`, 'SSRF_BLOCKED');
    }
    return { address: host, family };
  }

  let addresses: string[];
  try {
    addresses = await resolveHosts(host);
  } catch {
    throw new ProviderError(`Não foi possível resolver ${host}`, 'SSRF_BLOCKED');
  }
  if (addresses.length === 0) {
    throw new ProviderError(`Nenhum endereço público para ${host}`, 'SSRF_BLOCKED');
  }
  if (addresses.some((address) => !isPublicIp(address))) {
    throw new ProviderError(`Host resolve para IP privado: ${host}`, 'SSRF_BLOCKED');
  }

  const address = addresses[0]!;
  return { address, family: isIP(address) };
}

interface PinnedResponse {
  status: number;
  headers: IncomingHttpHeaders;
  stream: IncomingMessage;
}

/** Requisição HTTPS que usa exclusivamente o IP validado, nunca uma nova resolução DNS. */
function requestPinned(
  url: URL,
  pinned: PinnedAddress,
  options: {
    signal: AbortSignal;
    method: 'GET' | 'POST' | 'DELETE';
    headers: Record<string, string>;
    body?: string;
  },
): Promise<PinnedResponse> {
  return new Promise((resolve, reject) => {
    const requestOptions: RequestOptions = {
      method: options.method,
      headers: options.headers,
      signal: options.signal,
      lookup: (_hostname, _dnsOptions, callback) => {
        callback(null, pinned.address, pinned.family);
      },
    };

    const req = https.request(url, requestOptions, (response) => {
      resolve({
        status: response.statusCode ?? 0,
        headers: response.headers,
        stream: response,
      });
    });
    req.once('error', reject);
    if (options.body !== undefined) req.write(options.body);
    req.end();
  });
}

async function readLimited(response: IncomingMessage, maxBytes: number): Promise<string> {
  const encoding = String(response.headers['content-encoding'] ?? '').toLowerCase().trim();
  const decoder =
    encoding === 'gzip'
      ? createGunzip()
      : encoding === 'deflate'
        ? createInflate()
        : encoding === 'br'
          ? createBrotliDecompress()
          : null;

  const chunks: Buffer[] = [];
  let total = 0;
  const sink = new Writable({
    write(chunk, _encoding, callback) {
      total += chunk.byteLength;
      if (total > maxBytes) {
        callback(new ProviderError('Resposta excede o limite de tamanho', 'TOO_LARGE'));
        return;
      }
      chunks.push(Buffer.from(chunk));
      callback();
    },
  });

  if (decoder) {
    await pipeline(response, decoder, sink);
  } else {
    await pipeline(response, sink);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function headerValue(value: string | string[] | undefined): string | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

/** Fetch com validação SSRF no IP fixado da conexão, timeout e limite de 10 MB. */
export async function fetchSafe(
  rawUrl: string,
  options: SafeFetchOptions = {},
): Promise<SafeFetchResult> {
  const timeoutMs = options.timeoutMs ?? 10_000;
  const maxBytes = options.maxBytes ?? 10 * 1024 * 1024;
  const maxRedirects = options.maxRedirects ?? 5;
  const resolveHosts =
    options.resolveHosts ??
    (async (hostname: string) =>
      (await lookup(hostname, { all: true })).map((entry) => entry.address));
  const signal =
    options.signal && typeof AbortSignal.any === 'function'
      ? AbortSignal.any([options.signal, AbortSignal.timeout(timeoutMs)])
      : AbortSignal.timeout(timeoutMs);
  const headers = {
    'user-agent': USER_AGENT,
    accept: 'application/json, application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.5',
    ...options.headers,
  };

  try {
    let current = assertSafeUrl(rawUrl);

    for (let hop = 0; hop <= maxRedirects; hop += 1) {
      const pinned = await resolvePinnedAddress(current, resolveHosts);
      const response = await requestPinned(current, pinned, {
        signal,
        method: options.method ?? 'GET',
        headers,
        ...(options.body !== undefined ? { body: options.body } : {}),
      });

      const location = headerValue(response.headers.location);
      if (REDIRECT_STATUSES.has(response.status) && location) {
        response.stream.destroy();
        current = assertSafeUrl(new URL(location, current).toString());
        continue;
      }

      if (response.status === 429) {
        response.stream.destroy();
        throw new ProviderError('Limite de requisições excedido', 'RATE_LIMITED', 429);
      }
      if (response.status < 200 || response.status >= 300) {
        response.stream.destroy();
        throw new ProviderError(
          `Fonte respondeu ${response.status}`,
          'UPSTREAM_ERROR',
          response.status,
        );
      }

      return {
        body: await readLimited(response.stream, maxBytes),
        url: current.toString(),
        contentType: headerValue(response.headers['content-type']),
      };
    }

    throw new ProviderError('Muitos redirecionamentos', 'SSRF_BLOCKED');
  } catch (error) {
    throw toProviderError(error, 'Falha ao consultar a fonte');
  }
}
