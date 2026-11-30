/** Formatos aceitos como filtro do catálogo (subconjunto de `TargetKind`). */
export const CATALOG_FORMATS = [
  'YOUTUBE_PLAYLIST',
  'M3U',
  'M3U8',
  'XSPF',
  'RSS_FEED',
  'OPML',
] as const;

export type CatalogFormat = (typeof CATALOG_FORMATS)[number];
