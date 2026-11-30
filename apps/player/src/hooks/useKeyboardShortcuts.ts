import { useEffect } from 'react';
import { usePlayerStore } from '../store';

const editableTags = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

/** Atalhos globais: Espaço, setas, M (mudo), S (shuffle), R (repeat), N/P (faixas). */
export function useKeyboardShortcuts(): void {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || editableTags.has(target.tagName))
      ) {
        return;
      }

      const state = usePlayerStore.getState();

      switch (event.code) {
        case 'Space':
          event.preventDefault();
          state.togglePlay();
          break;
        case 'ArrowRight':
          state.seek(state.progress + 5);
          break;
        case 'ArrowLeft':
          state.seek(state.progress - 5);
          break;
        case 'ArrowUp':
          event.preventDefault();
          state.setVolume(state.volume + 0.05);
          break;
        case 'ArrowDown':
          event.preventDefault();
          state.setVolume(state.volume - 0.05);
          break;
        case 'KeyM':
          state.toggleMute();
          break;
        case 'KeyS':
          state.toggleShuffle();
          break;
        case 'KeyR':
          state.cycleRepeat();
          break;
        case 'KeyN':
          state.next();
          break;
        case 'KeyP':
          state.previous();
          break;
        default:
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);
}
