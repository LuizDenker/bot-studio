import type { Track } from './track';

export interface Playlist {
  id: string;
  name: string;
  description?: string;
  owner: string;
  /** Ordem de reprodução. As faixas são resolvidas a partir desta lista de ids. */
  trackIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface PlaylistWithTracks extends Playlist {
  tracks: Track[];
}
