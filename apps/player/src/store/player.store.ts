import { create } from 'zustand';
import type {
  PlayerActions,
  PlayerState,
  RepeatMode,
  Track,
} from '../types';

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

const repeatOrder: RepeatMode[] = ['off', 'all', 'one'];

const initialState: PlayerState = {
  queue: [],
  currentTrack: null,
  currentIndex: -1,
  activePlaylistId: null,
  status: 'idle',
  progress: 0,
  duration: 0,
  volume: 0.8,
  muted: false,
  shuffle: false,
  repeat: 'off',
  seekToken: 0,
  error: null,
};

/** Limpa a reprodução preservando as preferências escolhidas pelo usuário. */
const stoppedState = (state: PlayerState): PlayerState => ({
  ...initialState,
  volume: state.volume,
  muted: state.muted,
  shuffle: state.shuffle,
  repeat: state.repeat,
});

export const usePlayerStore = create<PlayerState & PlayerActions>((set, get) => ({
  ...initialState,

  play: () => {
    const { currentTrack, status } = get();
    if (!currentTrack) return;
    set({ status: status === 'playing' ? status : 'playing', error: null });
  },

  pause: () => set((state) => ({ status: state.status === 'idle' ? 'idle' : 'paused' })),

  togglePlay: () => {
    const { status, play, pause } = get();
    if (status === 'playing') pause();
    else play();
  },

  setQueue: (tracks, startIndex = 0) => {
    if (tracks.length === 0) {
      set((state) => stoppedState(state));
      return;
    }
    const index = clamp(startIndex, 0, tracks.length - 1);
    const track = tracks[index] ?? null;
    set((state) => ({
      queue: tracks,
      currentIndex: index,
      currentTrack: track,
      progress: 0,
      duration: track?.duration ?? 0,
      status: 'playing',
      seekToken: state.seekToken + 1,
      error: null,
    }));
  },

  playTrack: (track, queue) => {
    const nextQueue = queue && queue.length > 0 ? queue : [track];
    const index = Math.max(
      0,
      nextQueue.findIndex((item) => item.id === track.id),
    );
    get().setQueue(nextQueue, index);
  },

  playPlaylist: (playlist, tracks) => {
    const tracksById = new Map(tracks.map((track) => [track.id, track]));
    const ordered = playlist.trackIds
      .map((id) => tracksById.get(id))
      .filter((track): track is Track => Boolean(track));

    get().setQueue(ordered, 0);
    set({ activePlaylistId: playlist.id });
  },

  setActivePlaylist: (playlistId) => set({ activePlaylistId: playlistId }),

  addToQueue: (track) => {
    if (!get().currentTrack) {
      get().setQueue([track], 0);
      return;
    }
    set((state) => ({ queue: [...state.queue, track] }));
  },

  addToQueueNext: (track) => {
    const { queue, currentIndex, currentTrack } = get();
    if (!currentTrack || queue.length === 0) {
      get().setQueue([track], 0);
      return;
    }
    const insertAt = currentIndex + 1;
    set({
      queue: [...queue.slice(0, insertAt), track, ...queue.slice(insertAt)],
    });
  },

  removeFromQueue: (trackId) => {
    const { queue, currentIndex, currentTrack, status } = get();
    const removedIndex = queue.findIndex((track) => track.id === trackId);
    if (removedIndex === -1) return;

    const nextQueue = queue.filter((track) => track.id !== trackId);
    if (nextQueue.length === 0) {
      set((state) => stoppedState(state));
      return;
    }

    let nextIndex = currentIndex;
    let nextTrack = currentTrack;
    let nextStatus = status;

    if (removedIndex < currentIndex) {
      nextIndex = currentIndex - 1;
    } else if (removedIndex === currentIndex) {
      nextIndex = Math.min(currentIndex, nextQueue.length - 1);
      nextTrack = nextQueue[nextIndex] ?? null;
      nextStatus = 'playing';
    }

    set((state) => ({
      queue: nextQueue,
      currentIndex: nextIndex,
      currentTrack: nextTrack,
      duration: nextTrack?.duration ?? 0,
      progress: 0,
      seekToken: state.seekToken + 1,
      status: nextStatus,
    }));
  },

  clearQueue: () => set((state) => stoppedState(state)),

  next: () => {
    const { queue, currentIndex, currentTrack, repeat, shuffle } = get();
    if (queue.length === 0) return;

    if (repeat === 'one' && currentTrack) {
      set((state) => ({ progress: 0, seekToken: state.seekToken + 1 }));
      return;
    }

    let nextIndex = currentIndex + 1;
    if (shuffle && queue.length > 1) {
      do {
        nextIndex = Math.floor(Math.random() * queue.length);
      } while (nextIndex === currentIndex);
    } else if (nextIndex >= queue.length) {
      if (repeat !== 'all') {
        set((state) => ({
          status: 'paused',
          progress: currentTrack?.duration ?? 0,
          seekToken: state.seekToken + 1,
        }));
        return;
      }
      nextIndex = 0;
    }

    const track = queue[nextIndex] ?? null;
    set((state) => ({
      currentIndex: nextIndex,
      currentTrack: track,
      progress: 0,
      duration: track?.duration ?? 0,
      status: track ? 'playing' : 'idle',
      seekToken: state.seekToken + 1,
      error: null,
    }));
  },

  previous: () => {
    const { queue, currentIndex, progress } = get();
    if (progress > 3) {
      set((state) => ({ progress: 0, seekToken: state.seekToken + 1 }));
      return;
    }
    if (queue.length === 0) return;

    const previousIndex = currentIndex <= 0 ? queue.length - 1 : currentIndex - 1;
    const track = queue[previousIndex] ?? null;
    set((state) => ({
      currentIndex: previousIndex,
      currentTrack: track,
      progress: 0,
      duration: track?.duration ?? 0,
      status: track ? 'playing' : 'idle',
      seekToken: state.seekToken + 1,
      error: null,
    }));
  },

  seek: (seconds) =>
    set((state) => ({
      progress: clamp(seconds, 0, Number.isFinite(state.duration) ? state.duration : 0),
      seekToken: state.seekToken + 1,
    })),

  setVolume: (volume) =>
    set({ volume: clamp(volume, 0, 1), muted: volume <= 0 }),

  toggleMute: () => set((state) => ({ muted: !state.muted })),

  toggleShuffle: () => set((state) => ({ shuffle: !state.shuffle })),

  cycleRepeat: () =>
    set((state) => ({
      repeat: repeatOrder[(repeatOrder.indexOf(state.repeat) + 1) % repeatOrder.length] ?? 'off',
    })),

  setProgress: (progress) => set({ progress }),
  setDuration: (duration) => set({ duration }),
  setStatus: (status) => set({ status }),

  setError: (message) =>
    set((state) => ({
      error: message,
      status: message
        ? 'error'
        : state.status === 'error'
          ? 'paused'
          : state.status,
    })),

  reset: () => set((state) => stoppedState(state)),
}));
