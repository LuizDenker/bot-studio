import { useCallback } from 'react';
import { AppShell } from './components/layout/AppShell';
import { Sidebar } from './components/layout/Sidebar';
import { TrackList } from './components/library/TrackList';
import { PlayerBar } from './components/player/PlayerBar';
import { QueuePanel } from './components/player/QueuePanel';
import { useAudioPlayer, useKeyboardShortcuts, useLibrary } from './hooks';
import { getPlaylistTracks } from './services';
import { usePlayerStore } from './store';
import type { Playlist } from './types';

export default function App() {
  const { tracks, playlists, loading, error } = useLibrary();
  const activePlaylistId = usePlayerStore((state) => state.activePlaylistId);
  const playPlaylist = usePlayerStore((state) => state.playPlaylist);
  const setActivePlaylist = usePlayerStore((state) => state.setActivePlaylist);
  const setError = usePlayerStore((state) => state.setError);

  useAudioPlayer();
  useKeyboardShortcuts();

  const activePlaylist = playlists.find((item) => item.id === activePlaylistId) ?? null;
  const visibleTracks = activePlaylist
    ? tracks.filter((track) => activePlaylist.trackIds.includes(track.id))
    : tracks;

  const handleSelectPlaylist = useCallback(
    (playlist: Playlist) => {
      void getPlaylistTracks(playlist.id)
        .then((playlistTracks) => playPlaylist(playlist, playlistTracks))
        .catch((reason: unknown) => {
          setError(reason instanceof Error ? reason.message : 'Falha ao carregar a playlist.');
        });
    },
    [playPlaylist, setError],
  );

  const handleShowAll = useCallback(() => {
    setActivePlaylist(null);
  }, [setActivePlaylist]);

  return (
    <AppShell
      sidebar={
        <Sidebar
          playlists={playlists}
          activePlaylistId={activePlaylistId}
          onSelect={handleSelectPlaylist}
          onShowAll={handleShowAll}
        />
      }
      footer={<PlayerBar />}
    >
      <div className="mx-auto max-w-5xl space-y-5">
        <section className="rounded-2xl border border-white/10 bg-gradient-to-br from-emerald-500/10 via-zinc-900 to-zinc-900 p-6">
          <p className="text-[11px] font-semibold uppercase tracking-widest text-emerald-400">
            Biblioteca
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">
            {activePlaylist?.name ?? 'Todas as faixas'}
          </h1>
          <p className="mt-2 max-w-xl text-sm text-zinc-400">
            {activePlaylist?.description ??
              'Escolha uma playlist ou reproduza uma faixa para começar.'}
          </p>
        </section>

        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
          {loading ? (
            <div className="rounded-2xl border border-white/10 bg-zinc-900/50 p-6 text-sm text-zinc-500">
              Carregando biblioteca…
            </div>
          ) : error ? (
            <div className="rounded-2xl border border-rose-500/20 bg-rose-500/5 p-6 text-sm text-rose-400">
              {error}
            </div>
          ) : (
            <TrackList tracks={visibleTracks} title={activePlaylist?.name ?? 'Todas as faixas'} />
          )}
          <QueuePanel />
        </div>
      </div>
    </AppShell>
  );
}
