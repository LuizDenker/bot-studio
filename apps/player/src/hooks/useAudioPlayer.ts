import { useEffect, useRef } from 'react';
import { createAudioService, describeAudioError } from '../services';
import type { AudioService } from '../services';
import { usePlayerStore } from '../store';

function reportPlayError(error: unknown): void {
  const message = describeAudioError(error);
  if (message !== 'reprodução-interrompida') {
    usePlayerStore.getState().setError(message);
  }
}

/**
 * Ponte entre a store e um único elemento de áudio.
 * A store é a fonte da verdade; este hook apenas sincroniza o navegador.
 */
export function useAudioPlayer(): void {
  const serviceRef = useRef<AudioService | null>(null);
  const currentTrack = usePlayerStore((state) => state.currentTrack);
  const status = usePlayerStore((state) => state.status);
  const volume = usePlayerStore((state) => state.volume);
  const muted = usePlayerStore((state) => state.muted);
  const seekToken = usePlayerStore((state) => state.seekToken);
  const progress = usePlayerStore((state) => state.progress);

  useEffect(() => {
    const service = createAudioService();
    serviceRef.current = service;

    const unsubscribers = [
      service.on('timeupdate', (time) => {
        usePlayerStore.getState().setProgress(time);
      }),
      service.on('loadedmetadata', (duration) => {
        if (Number.isFinite(duration) && duration > 0) {
          usePlayerStore.getState().setDuration(duration);
        }
      }),
      service.on('ended', () => {
        usePlayerStore.getState().next();
      }),
      service.on('error', (message) => {
        usePlayerStore.getState().setError(message);
      }),
    ];

    const { volume: initialVolume, muted: initiallyMuted } =
      usePlayerStore.getState();
    service.setVolume(initialVolume);
    service.setMuted(initiallyMuted);

    return () => {
      unsubscribers.forEach((unsubscribe) => unsubscribe());
      service.destroy();
      serviceRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!currentTrack) {
      serviceRef.current?.load('');
      return;
    }
    serviceRef.current?.load(currentTrack.src);
  }, [currentTrack]);

  useEffect(() => {
    const service = serviceRef.current;
    if (!service || !currentTrack) return;

    if (status === 'playing') {
      void service.play().catch(reportPlayError);
      return;
    }
    service.pause();
  }, [status, currentTrack]);

  useEffect(() => {
    serviceRef.current?.setVolume(volume);
  }, [volume]);

  useEffect(() => {
    serviceRef.current?.setMuted(muted);
  }, [muted]);

  useEffect(() => {
    const service = serviceRef.current;
    if (!service || seekToken === 0) return;

    service.seek(progress);

    // Necessário quando a faixa não muda (repeat one/all, reinício manual).
    const { status: currentStatus, currentTrack: track } = usePlayerStore.getState();
    if (currentStatus === 'playing' && track) {
      void service.play().catch(reportPlayError);
    }
  }, [seekToken]);
}
