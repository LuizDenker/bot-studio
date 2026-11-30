import { NowPlaying } from './NowPlaying';
import { PlayerControls } from './PlayerControls';
import { ProgressBar } from './ProgressBar';
import { VolumeControl } from './VolumeControl';

export function PlayerBar() {
  return (
    <footer className="shrink-0 border-t border-white/10 bg-zinc-900/95 px-4 py-3 backdrop-blur">
      <div className="mx-auto grid max-w-[1400px] grid-cols-1 items-center gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,1fr)]">
        <NowPlaying />
        <div className="flex flex-col items-center gap-2">
          <PlayerControls />
          <ProgressBar />
        </div>
        <VolumeControl />
      </div>
    </footer>
  );
}
