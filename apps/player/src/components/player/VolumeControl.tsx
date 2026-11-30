import { Volume2, VolumeX } from 'lucide-react';
import { usePlayerStore } from '../../store';
import { IconButton } from '../ui/IconButton';
import { RangeInput } from '../ui/RangeInput';

export function VolumeControl() {
  const volume = usePlayerStore((state) => state.volume);
  const muted = usePlayerStore((state) => state.muted);
  const setVolume = usePlayerStore((state) => state.setVolume);
  const toggleMute = usePlayerStore((state) => state.toggleMute);
  const effectiveVolume = muted ? 0 : volume;
  const VolumeIcon = effectiveVolume === 0 ? VolumeX : Volume2;

  return (
    <div className="flex w-full items-center justify-end gap-2 md:w-36">
      <IconButton
        label={muted || volume === 0 ? 'Ativar som' : 'Silenciar'}
        onClick={toggleMute}
        className="h-8 w-8"
      >
        <VolumeIcon size={17} />
      </IconButton>
      <RangeInput
        label="Volume"
        min={0}
        max={1}
        step={0.01}
        value={effectiveVolume}
        valuePercent={effectiveVolume * 100}
        onChange={(event) => setVolume(Number(event.target.value))}
      />
    </div>
  );
}
