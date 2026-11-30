import { useEffect, useState } from 'react';
import { getLibrary } from '../services';
import type { Library } from '../services';
import type { Playlist, Track } from '../types';

interface LibraryState extends Library {
  loading: boolean;
  error: string | null;
}

export function useLibrary(): LibraryState {
  const [state, setState] = useState<LibraryState>({
    tracks: [] as Track[],
    playlists: [] as Playlist[],
    loading: true,
    error: null,
  });

  useEffect(() => {
    let cancelled = false;

    getLibrary()
      .then((library) => {
        if (!cancelled) {
          setState({ ...library, loading: false, error: null });
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setState((current) => ({
            ...current,
            loading: false,
            error: error instanceof Error ? error.message : 'Falha ao carregar a biblioteca.',
          }));
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return state;
}
