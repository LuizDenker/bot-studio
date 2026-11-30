import { ListPlus, Pause, Play } from 'lucide-react';
import { useFormattedTime } from '../../hooks/useFormattedTime';
import type { Track } from '../../types';
import { IconButton } from '../ui/IconButton';
import { TrackArtwork } from '../ui/TrackArtwork';

interface TrackRowProps {
  track: Track;
  index: number;
  isActive: boolean;
  isPlaying: boolean;
  onPlay: (track: Track) => void;
  onEnqueue: (track: Track) => void;
}

export function TrackRow({
  track,
  index,
  isActive,
  isPlaying,
  onPlay,
  onEnqueue,
}: TrackRowProps) {
  const duration = useFormattedTime(track.duration);

  return (
    <li
      className={`group grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-xl px-3 py-2 transition-colors md:grid-cols-[2rem_minmax(0,1fr)_7rem_2.5rem] ${isActive ? 'bg-emerald-400/10' : 'hover:bg-white/5'}`}
    >
      <button
        type="button"
        onClick={() => onPlay(track)}
        aria-label={`${isActive && isPlaying ? 'Pausar' : 'Reproduzir'} ${track.title}`}
        className="relative flex h-8 w-8 items-center justify-center text-sm tabular-nums text-zinc-500 hover:text-emerald-400"
      >
        <span className="group-hover:opacity-0">{index + 1}</span>
        <span className="absolute inset-0 hidden items-center justify-center group-hover:flex">
          {isActive && isPlaying ? <Pause size={14} /> : <Play size={14} />}
        </span>
      </button>

      <div className="flex min-w-0 items-center gap-3">
        <TrackArtwork track={track} size="sm" />
        <div className="min-w-0">
          <p
            className={`truncate text-sm ${isActive ? 'font-medium text-emerald-300' : 'text-zinc-200'}`}
          >
            {track.title}
          </p>
          <p className="truncate text-xs text-zinc-500">
            {track.artist}
            {track.album ? ` • ${track.album}` : ''}
          </p>
        </div>
      </div>

      <span className="hidden text-right text-xs tabular-nums text-zinc-500 md:block">
        {duration}
      </span>

      <IconButton
        label={`Adicionar ${track.title} à fila`}
        onClick={() => onEnqueue(track)}
        className="h-8 w-8"
      >
        <ListPlus size={16} />
      </IconButton>
    </li>
  );
}
