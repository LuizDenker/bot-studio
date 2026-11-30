import { usePlayerStore } from './player.store';

/** Seletores estáveis: evitam recriar objetos a cada render com Zustand v5. */
export const useCurrentTrack = () => usePlayerStore((state) => state.currentTrack);
export const useIsPlaying = () => usePlayerStore((state) => state.status === 'playing');
export const useQueue = () => usePlayerStore((state) => state.queue);
export const useProgress = () => usePlayerStore((state) => state.progress);
export const useDuration = () => usePlayerStore((state) => state.duration);
export const useVolume = () => usePlayerStore((state) => state.volume);
export const useShuffle = () => usePlayerStore((state) => state.shuffle);
export const useRepeat = () => usePlayerStore((state) => state.repeat);
