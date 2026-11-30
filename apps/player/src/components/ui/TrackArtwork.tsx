import { Music2 } from 'lucide-react';
import type { Track } from '../../types';

type ArtworkSize = 'sm' | 'md' | 'lg';

const sizeClasses: Record<ArtworkSize, string> = {
  sm: 'h-11 w-11 text-xs',
  md: 'h-14 w-14 text-sm',
  lg: 'h-20 w-20 text-lg',
};

interface TrackArtworkProps {
  track: Track;
  size?: ArtworkSize;
}

export function TrackArtwork({ track, size = 'md' }: TrackArtworkProps) {
  const dimensions = sizeClasses[size];

  if (track.artwork) {
    return (
      <img
        src={track.artwork}
        alt=""
        className={`${dimensions} shrink-0 rounded-lg object-cover`}
      />
    );
  }

  return (
    <div
      aria-hidden
      className={`${dimensions} flex shrink-0 items-center justify-center rounded-lg border border-white/10 bg-gradient-to-br from-emerald-500/30 via-teal-500/20 to-indigo-500/30 font-semibold text-emerald-200`}
    >
      {size === 'sm' ? (
        <Music2 size={16} />
      ) : (
        track.title
          .split(' ')
          .slice(0, 2)
          .map((word) => word[0] ?? '')
          .join('')
          .toUpperCase() || '♪'
      )}
    </div>
  );
}
