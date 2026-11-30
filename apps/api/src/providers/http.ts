import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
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

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

function isPublicIpv4(address: string): boolean {
  const [a = 0, b = 0, c = 0] = address.split('.').map(Number);
  if (a === 0 || a === 10 || a === 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 192 && b === 0 && c === 0) return false;
  if (a === 198 && (b === 18 || b === 19)) return false;
  return a < 224;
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

async function assertPublicHost(
  url: URL,
  resolveHosts: (hostname: string) => Promise<string[]>,
): Promise<void> {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host)) {
    if (!isPublicIp(host)) {
      throw new ProviderError(`Host bloqueado por SSRF: ${host}`, 'SSRF_BLOCKED');
    }
    return;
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
}

async function readLimited(response: Response, maxBytes: number): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) {
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) {
      throw new ProviderError('Resposta excede o limite de tamanho', 'TOO_LARGE');
    }
    return text;
  }

  const chunks: Buffer[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new ProviderError('Resposta excede o limite de tamanho', 'TOO_LARGE');
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** Fetch com validação SSRF em cada hop, timeout e limite de 10 MB. */
export async function fetchSafe(rawUrl: string, options: SafeFetchOptions = {}): Promise<SafeFetchResult> {
  const timeoutMs = options.timeoutMs ?? 10_000;
  const maxBytes = options.maxBytes ?? 10 * 1024 * 1024;
  const maxRedirects = options.maxRedirects ?? 5;
  const resolveHosts =
    options.resolveHosts ??
    (async (hostname: string) => (await lookup(hostname, { all: true })).map((entry) => entry.address));
  const signal =
    options.signal && typeof AbortSignal.any === 'function'
      ? AbortSignal.any([options.signal, AbortSignal.timeout(timeoutMs)])
      : AbortSignal.timeout(timeoutMs);

  try {
    let current = assertSafeUrl(rawUrl);

    for (let hop = 0; hop <= maxRedirects; hop += 1) {
      await assertPublicHost(current, resolveHosts);

      const response = await fetch(current, {
        redirect: 'manual',
        signal,
        method: options.method ?? 'GET',
        ...(options.body !== undefined ? { body: options.body } : {}),
        headers: {
          'user-agent': USER_AGENT,
          accept: 'application/json, application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.5',
          ...options.headers,
        },
      });

      const location = response.headers.get('location');
      if (REDIRECT_STATUSES.has(response.status) && location) {
        await response.body?.cancel();
        current = assertSafeUrl(new URL(location, current).toString());
        continue;
      }

      if (response.status === 429) {
        throw new ProviderError('Limite de requisições excedido', 'RATE_LIMITED', 429);
      }
      if (!response.ok) {
        throw new ProviderError(
          `Fonte respondeu ${response.status}`,
          'UPSTREAM_ERROR',
          response.status,
        );
      }

      return {
        body: await readLimited(response, maxBytes),
        url: current.toString(),
        contentType: response.headers.get('content-type'),
      };
    }

    throw new ProviderError('Muitos redirecionamentos', 'SSRF_BLOCKED');
  } catch (error) {
    throw toProviderError(error, 'Falha ao consultar a fonte');
  }
}
