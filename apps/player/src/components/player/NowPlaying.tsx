import { usePlayerStore } from '../../store';
import { TrackArtwork } from '../ui/TrackArtwork';

export function NowPlaying() {
  const track = usePlayerStore((state) => state.currentTrack);
  const error = usePlayerStore((state) => state.error);

  if (!track) {
    return (
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-zinc-800/60 text-xs text-zinc-500">
          ♪
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-zinc-300">Nenhuma faixa</p>
          <p className="truncate text-xs text-zinc-500">Escolha uma faixa para começar</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 items-center gap-3">
      <TrackArtwork track={track} size="sm" />
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-zinc-100">{track.title}</p>
        <p className="truncate text-xs text-zinc-500">
          {track.artist}
          {track.album ? ` • ${track.album}` : ''}
        </p>
        {error && <p className="truncate text-[11px] text-rose-400">{error}</p>}
      </div>
    </div>
  );
}
