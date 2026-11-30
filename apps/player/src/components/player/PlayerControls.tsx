import { Pause, Play, Repeat, Repeat1, Shuffle, SkipBack, SkipForward } from 'lucide-react';
import { usePlayerStore } from '../../store';
import { IconButton } from '../ui/IconButton';

export function PlayerControls() {
  const status = usePlayerStore((state) => state.status);
  const hasTrack = usePlayerStore((state) => state.currentTrack !== null);
  const shuffle = usePlayerStore((state) => state.shuffle);
  const repeat = usePlayerStore((state) => state.repeat);
  const togglePlay = usePlayerStore((state) => state.togglePlay);
  const previous = usePlayerStore((state) => state.previous);
  const next = usePlayerStore((state) => state.next);
  const toggleShuffle = usePlayerStore((state) => state.toggleShuffle);
  const cycleRepeat = usePlayerStore((state) => state.cycleRepeat);

  const RepeatIcon = repeat === 'one' ? Repeat1 : Repeat;
  const repeatLabel =
    repeat === 'off'
      ? 'Ativar repetição da fila'
      : repeat === 'all'
        ? 'Repetir faixa atual'
        : 'Desativar repetição';

  return (
    <div className="flex items-center gap-1">
      <IconButton label="Embaralhar" active={shuffle} onClick={toggleShuffle}>
        <Shuffle size={16} />
      </IconButton>
      <IconButton label="Faixa anterior" onClick={previous} disabled={!hasTrack}>
        <SkipBack size={18} />
      </IconButton>
      <button
        type="button"
        aria-label={status === 'playing' ? 'Pausar' : 'Reproduzir'}
        title={status === 'playing' ? 'Pausar' : 'Reproduzir'}
        onClick={togglePlay}
        disabled={!hasTrack}
        className="mx-1 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-400 text-zinc-950 transition hover:bg-emerald-300 disabled:cursor-not-allowed disabled:opacity-40"
      >
        {status === 'playing' ? <Pause size={19} /> : <Play size={19} className="ml-0.5" />}
      </button>
      <IconButton label="Próxima faixa" onClick={next} disabled={!hasTrack}>
        <SkipForward size={18} />
      </IconButton>
      <IconButton label={repeatLabel} active={repeat !== 'off'} onClick={cycleRepeat}>
        <RepeatIcon size={16} />
      </IconButton>
    </div>
  );
}
