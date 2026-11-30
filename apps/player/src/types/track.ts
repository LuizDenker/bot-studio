/** Origem externa da faixa (útil para integrar catálogos já existentes no monorepo). */
export type TrackSource = 'local' | 'youtube' | 'spotify' | 'feed';

export interface Track {
  id: string;
  title: string;
  artist: string;
  album?: string;
  artwork?: string;
  /** URL reproduzível pelo elemento de áudio. */
  src: string;
  /** Duração em segundos. */
  duration: number;
  source: TrackSource;
  addedAt?: string;
}
