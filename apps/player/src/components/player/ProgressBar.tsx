import { useFormattedTime } from '../../hooks/useFormattedTime';
import { usePlayerStore } from '../../store';
import { RangeInput } from '../ui/RangeInput';

export function ProgressBar() {
  const progress = usePlayerStore((state) => state.progress);
  const duration = usePlayerStore((state) => state.duration);
  const seek = usePlayerStore((state) => state.seek);
  const hasTrack = usePlayerStore((state) => state.currentTrack !== null);
  const elapsed = useFormattedTime(progress);
  const total = useFormattedTime(duration);
  const percent = duration > 0 ? (progress / duration) * 100 : 0;

  return (
    <div className="flex w-full items-center gap-3">
      <span className="w-10 text-right text-[11px] tabular-nums text-zinc-500">{elapsed}</span>
      <RangeInput
        label="Progresso da faixa"
        min={0}
        max={Math.max(duration, 1)}
        step={0.1}
        value={Math.min(progress, duration)}
        valuePercent={percent}
        onChange={(event) => seek(Number(event.target.value))}
        disabled={!hasTrack}
      />
      <span className="w-10 text-[11px] tabular-nums text-zinc-500">{total}</span>
    </div>
  );
}
