export interface AudioEventMap {
  timeupdate: (currentTime: number) => void;
  loadedmetadata: (duration: number) => void;
  ended: () => void;
  error: (message: string) => void;
}

export interface AudioService {
  load: (src: string) => void;
  play: () => Promise<void>;
  pause: () => void;
  seek: (seconds: number) => void;
  setVolume: (volume: number) => void;
  setMuted: (muted: boolean) => void;
  on: <K extends keyof AudioEventMap>(event: K, handler: AudioEventMap[K]) => () => void;
  destroy: () => void;
}

export function describeAudioError(error: unknown): string {
  if (error instanceof DOMException && error.name === 'AbortError') {
    return 'reprodução-interrompida';
  }
  if (error instanceof Error && error.message) return error.message;
  return 'Não foi possível reproduzir esta faixa.';
}

/** Encapsula o HTMLAudioElement para manter a store e os componentes livres de DOM. */
export function createAudioService(): AudioService {
  const audio = new Audio();
  audio.preload = 'metadata';

  return {
    load(src) {
      if (!src) {
        audio.removeAttribute('src');
        audio.load();
        return;
      }
      audio.src = src;
      audio.load();
    },
    async play() {
      await audio.play();
    },
    pause() {
      audio.pause();
    },
    seek(seconds) {
      if (Number.isFinite(seconds) && seconds >= 0) audio.currentTime = seconds;
    },
    setVolume(volume) {
      audio.volume = Math.min(1, Math.max(0, volume));
    },
    setMuted(muted) {
      audio.muted = muted;
    },
    on(event, handler) {
      if (event === 'timeupdate') {
        const listener = () => (handler as AudioEventMap['timeupdate'])(audio.currentTime);
        audio.addEventListener('timeupdate', listener);
        return () => audio.removeEventListener('timeupdate', listener);
      }
      if (event === 'loadedmetadata') {
        const listener = () => (handler as AudioEventMap['loadedmetadata'])(audio.duration);
        audio.addEventListener('loadedmetadata', listener);
        return () => audio.removeEventListener('loadedmetadata', listener);
      }
      if (event === 'ended') {
        const listener = () => (handler as AudioEventMap['ended'])();
        audio.addEventListener('ended', listener);
        return () => audio.removeEventListener('ended', listener);
      }
      const listener = () =>
        (handler as AudioEventMap['error'])(
          audio.error?.message ?? 'Erro ao carregar o áudio.',
        );
      audio.addEventListener('error', listener);
      return () => audio.removeEventListener('error', listener);
    },
    destroy() {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    },
  };
}
