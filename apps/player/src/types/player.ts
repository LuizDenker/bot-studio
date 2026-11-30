import type { Playlist } from './playlist';
import type { Track } from './track';

export type RepeatMode = 'off' | 'all' | 'one';
export type PlaybackStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'error';

export interface PlayerState {
  queue: Track[];
  currentTrack: Track | null;
  currentIndex: number;
  activePlaylistId: string | null;
  status: PlaybackStatus;
  /** Posição atual em segundos. */
  progress: number;
  /** Duração em segundos (atualizada pelos metadados do áudio quando disponível). */
  duration: number;
  /** Volume linear entre 0 e 1. */
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  /** Incrementado a cada busca manual para sincronizar o elemento de áudio. */
  seekToken: number;
  error: string | null;
}

export interface PlayerActions {
  play: () => void;
  pause: () => void;
  togglePlay: () => void;
  setQueue: (tracks: Track[], startIndex?: number) => void;
  playTrack: (track: Track, queue?: Track[]) => void;
  playPlaylist: (playlist: Playlist, tracks: Track[]) => void;
  setActivePlaylist: (playlistId: string | null) => void;
  addToQueue: (track: Track) => void;
  addToQueueNext: (track: Track) => void;
  removeFromQueue: (trackId: string) => void;
  clearQueue: () => void;
  next: () => void;
  previous: () => void;
  seek: (seconds: number) => void;
  setVolume: (volume: number) => void;
  toggleMute: () => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  setProgress: (seconds: number) => void;
  setDuration: (seconds: number) => void;
  setStatus: (status: PlaybackStatus) => void;
  setError: (message: string | null) => void;
  reset: () => void;
}
