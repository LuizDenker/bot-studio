import { CirclePlay } from 'lucide-react';
import { usePlayerStore } from '../../store';
import type { Track } from '../../types';
import { TrackRow } from './TrackRow';

interface TrackListProps {
  tracks: Track[];
  title?: string;
}

export function TrackList({ tracks, title = 'Faixas' }: TrackListProps) {
  const currentTrack = usePlayerStore((state) => state.currentTrack);
  const isPlaying = usePlayerStore((state) => state.status === 'playing');
  const playTrack = usePlayerStore((state) => state.playTrack);
  const addToQueue = usePlayerStore((state) => state.addToQueue);
  const setQueue = usePlayerStore((state) => state.setQueue);

  return (
    <section className="rounded-2xl border border-white/10 bg-zinc-900/50 p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-zinc-200">{title}</h2>
          <p className="text-xs text-zinc-500">{tracks.length} faixas</p>
        </div>
        {tracks.length > 0 && (
          <button
            type="button"
            onClick={() => setQueue(tracks, 0)}
            className="inline-flex items-center gap-2 rounded-full border border-emerald-400/30 px-3 py-1.5 text-xs font-medium text-emerald-300 transition hover:bg-emerald-400/10"
          >
            <CirclePlay size={14} />
            Reproduzir tudo
          </button>
        )}
      </div>

      {tracks.length === 0 ? (
        <p className="px-3 py-8 text-center text-sm text-zinc-500">
          Nenhuma faixa disponível nesta seleção.
        </p>
      ) : (
        <ul className="space-y-1">
          {tracks.map((track, index) => (
            <TrackRow
              key={track.id}
              track={track}
              index={index}
              isActive={currentTrack?.id === track.id}
              isPlaying={isPlaying}
              onPlay={(item) => playTrack(item, tracks)}
              onEnqueue={addToQueue}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
