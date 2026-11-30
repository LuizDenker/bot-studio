import { createHash } from 'node:crypto';
import type { CanonicalItem, ProviderId } from '@bothub/shared';

export function normalizeUrl(rawUrl: string): string {
  const url = new URL(rawUrl);
  url.hash = '';
  url.hostname = url.hostname.toLowerCase();

  for (const key of [...url.searchParams.keys()]) {
    const lower = key.toLowerCase();
    if (lower.startsWith('utm_') || lower === 'fbclid') {
      url.searchParams.delete(key);
    }
  }

  return url.toString().replace(/\/$/, '');
}

export function fingerprint(provider: ProviderId, externalId: string | undefined, url: string): string {
  const key = `${provider}|${externalId ?? ''}|${normalizeUrl(url)}`;
  return createHash('sha256').update(key).digest('hex');
}

export function itemFingerprint(
  item: Pick<CanonicalItem, 'provider' | 'externalId' | 'url'>,
): string {
  return fingerprint(item.provider, item.externalId, item.url);
}
