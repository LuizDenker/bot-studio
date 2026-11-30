import type { CanonicalItem } from '@bothub/shared';

export interface FeedMeta {
  title: string;
  description?: string;
  link?: string;
  /** URL pública do próprio feed (usada no atom:link e no OPML). */
  feedUrl?: string;
  language?: string;
  author?: string;
  image?: string;
  generator?: string;
}

export type PlaylistFormatter = (items: CanonicalItem[]) => string;
export type FeedFormatter = (items: CanonicalItem[], meta: FeedMeta) => string;

export interface OpmlSubscription {
  title: string;
  xmlUrl: string;
  text?: string;
  type?: string;
  htmlUrl?: string;
}

const ITUNES_NS = 'http://www.itunes.com/dtds/podcast-1.0.dtd';
const PODCAST_NS = 'https://podcastindex.org/namespace/1.0';
const ATOM_NS = 'http://www.w3.org/2005/Atom';
const XSPF_NS = 'http://xspf.org/ns/0/';
const BOTHUB_NS = 'https://bothub.local/ns/xspf';

/** Formatos que possuem URL pública de assinatura. */
export const SUBSCRIPTION_FORMATS = ['M3U', 'M3U8', 'XSPF', 'RSS_FEED', 'OPML'] as const;

export type SubscriptionFormat = (typeof SUBSCRIPTION_FORMATS)[number];

/** Caminho público do feed para cada formato de assinatura. */
export function feedPath(format: SubscriptionFormat, token: string): string {
  const file: Record<SubscriptionFormat, string> = {
    M3U: 'playlist.m3u',
    M3U8: 'playlist.m3u8',
    XSPF: 'playlist.xspf',
    RSS_FEED: 'rss.xml',
    OPML: 'subscriptions.opml',
  };
  return `/feeds/${encodeURIComponent(token)}/${file[format]}`;
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function text(value: string | undefined, fallback = ''): string {
  return escapeXml((value ?? fallback).trim());
}

function creatorOf(item: CanonicalItem): string | undefined {
  const payload = item.payload ?? {};
  const creator = payload.artist ?? payload.author ?? payload.creator;
  return typeof creator === 'string' && creator.trim() ? creator : undefined;
}

function descriptionOf(item: CanonicalItem): string | undefined {
  const payload = item.payload ?? {};
  const description = payload.description ?? payload.summary;
  return typeof description === 'string' && description.trim() ? description : undefined;
}

function mimeTypeOf(item: CanonicalItem): string {
  const payload = item.payload ?? {};
  const mime = payload.mimeType ?? payload.mime;
  if (typeof mime === 'string' && mime.includes('/')) return mime;
  return item.type === 'VIDEO' ? 'video/mp4' : 'audio/mpeg';
}

function lengthOf(item: CanonicalItem): number {
  const payload = item.payload ?? {};
  const length = payload.length ?? payload.fileSize;
  const parsed = typeof length === 'number' ? length : Number(length);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
}

/** Formata segundos como HH:MM:SS (ou MM:SS) para `<itunes:duration>`. */
export function formatDuration(seconds: number | undefined): string {
  if (!Number.isFinite(seconds) || (seconds ?? 0) <= 0) return '00:00';
  const total = Math.floor(seconds as number);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (value: number) => String(value).padStart(2, '0');
  return hours > 0 ? `${pad(hours)}:${pad(minutes)}:${pad(secs)}` : `${pad(minutes)}:${pad(secs)}`;
}

function titleWithCreator(item: CanonicalItem): string {
  const creator = creatorOf(item);
  return creator ? `${creator} - ${item.title}` : item.title;
}

/** Extended M3U (UTF-8). `#EXTINF` usa segundos, conforme a especificação. */
export function toM3U(items: CanonicalItem[], meta?: FeedMeta): string {
  const lines = ['#EXTM3U'];
  if (meta?.title) lines.push(`#PLAYLIST:${meta.title.replace(/[\r\n]/g, ' ')}`);
  for (const item of items) {
    const duration = Math.max(0, Math.floor(item.durationSec ?? 0));
    lines.push(`#EXTINF:${duration},${titleWithCreator(item).replace(/[\r\n]/g, ' ')}`);
    lines.push(item.url);
  }
  return `${lines.join('\n')}\n`;
}

/** M3U8 é a variante UTF-8 do M3U; o conteúdo é serializado em UTF-8. */
export function toM3U8(items: CanonicalItem[], meta?: FeedMeta): string {
  return toM3U(items, meta);
}

/** XSPF 1.0: durations são expressas em milissegundos. */
export function toXSPF(items: CanonicalItem[], meta?: FeedMeta): string {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<playlist version="1" xmlns="${XSPF_NS}" xmlns:bothub="${BOTHUB_NS}">`,
  ];
  if (meta?.title) lines.push(`  <title>${text(meta.title)}</title>`);
  if (meta?.author) lines.push(`  <creator>${text(meta.author)}</creator>`);
  lines.push('  <trackList>');
  for (const item of items) {
    lines.push('    <track>');
    lines.push(`      <location>${text(item.url)}</location>`);
    lines.push(`      <title>${text(item.title)}</title>`);
    const creator = creatorOf(item);
    if (creator) lines.push(`      <creator>${text(creator)}</creator>`);
    lines.push(`      <identifier>${text(item.fingerprint)}</identifier>`);
    lines.push(`      <duration>${Math.max(0, Math.floor((item.durationSec ?? 0) * 1000))}</duration>`);
    if (item.publishedAt) {
      lines.push(`      <extension application="http://xspf.org/ns/0/"><bothub:publishedAt>${text(item.publishedAt.toISOString())}</bothub:publishedAt></extension>`);
    }
    lines.push('    </track>');
  }
  lines.push('  </trackList>');
  lines.push('</playlist>');
  return `${lines.join('\n')}\n`;
}

/** RSS 2.0 com os namespaces itunes e podcast, pronto para podcatchers. */
export function toRSS(items: CanonicalItem[], meta: FeedMeta): string {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<rss version="2.0" xmlns:itunes="${ITUNES_NS}" xmlns:podcast="${PODCAST_NS}" xmlns:atom="${ATOM_NS}">`,
    '  <channel>',
    `    <title>${text(meta.title)}</title>`,
  ];
  if (meta.link) lines.push(`    <link>${text(meta.link)}</link>`);
  lines.push(`    <description>${text(meta.description ?? meta.title)}</description>`);
  if (meta.language) lines.push(`    <language>${text(meta.language)}</language>`);
  if (meta.author) lines.push(`    <itunes:author>${text(meta.author)}</itunes:author>`);
  if (meta.image) lines.push(`    <itunes:image href="${text(meta.image)}" />`);
  lines.push('    <itunes:explicit>false</itunes:explicit>');
  if (meta.feedUrl) {
    lines.push(
      `    <atom:link href="${text(meta.feedUrl)}" rel="self" type="application/rss+xml" />`,
    );
  }
  if (meta.generator) lines.push(`    <generator>${text(meta.generator)}</generator>`);

  for (const item of items) {
    lines.push('    <item>');
    lines.push(`      <title>${text(item.title)}</title>`);
    lines.push(`      <link>${text(item.url)}</link>`);
    lines.push(`      <guid isPermaLink="false">${text(item.fingerprint)}</guid>`);
    const description = descriptionOf(item);
    if (description) lines.push(`      <description>${text(description)}</description>`);
    if (item.publishedAt && !Number.isNaN(item.publishedAt.getTime())) {
      lines.push(`      <pubDate>${item.publishedAt.toUTCString()}</pubDate>`);
    }
    lines.push(
      `      <enclosure url="${text(item.url)}" type="${text(mimeTypeOf(item))}" length="${lengthOf(item)}" />`,
    );
    const creator = creatorOf(item);
    if (creator) lines.push(`      <itunes:author>${text(creator)}</itunes:author>`);
    lines.push(`      <itunes:duration>${formatDuration(item.durationSec)}</itunes:duration>`);
    lines.push(`      <podcast:guid>${text(item.fingerprint)}</podcast:guid>`);
    lines.push('    </item>');
  }

  lines.push('  </channel>');
  lines.push('</rss>');
  return `${lines.join('\n')}\n`;
}

/** OPML 2.0 para importar as assinaturas do usuário em qualquer podcatcher. */
export function toOPML(
  subscriptions: OpmlSubscription[],
  meta: { title?: string; date?: Date } = {},
): string {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<opml version="2.0">',
    '  <head>',
    `    <title>${text(meta.title ?? 'Bothub subscriptions')}</title>`,
    `    <date>${(meta.date ?? new Date()).toUTCString()}</date>`,
    '  </head>',
    '  <body>',
  ];
  for (const subscription of subscriptions) {
    const attrs = [
      `text="${text(subscription.text ?? subscription.title)}"`,
      `title="${text(subscription.title)}"`,
      `type="${text(subscription.type ?? 'rss')}"`,
      `xmlUrl="${text(subscription.xmlUrl)}"`,
    ];
    if (subscription.htmlUrl) attrs.push(`htmlUrl="${text(subscription.htmlUrl)}"`);
    lines.push(`    <outline ${attrs.join(' ')} />`);
  }
  lines.push('  </body>');
  lines.push('</opml>');
  return `${lines.join('\n')}\n`;
}
