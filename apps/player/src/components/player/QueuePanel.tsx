import { ListMusic, Trash2, X } from 'lucide-react';
import { usePlayerStore } from '../../store';
import { IconButton } from '../ui/IconButton';

export function QueuePanel() {
  const queue = usePlayerStore((state) => state.queue);
  const currentIndex = usePlayerStore((state) => state.currentIndex);
  const playTrack = usePlayerStore((state) => state.playTrack);
  const removeFromQueue = usePlayerStore((state) => state.removeFromQueue);
  const clearQueue = usePlayerStore((state) => state.clearQueue);

  return (
    <aside className="h-fit rounded-2xl border border-white/10 bg-zinc-900/50 p-4">
      <div className="mb-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <ListMusic size={17} className="text-emerald-400" />
          <h2 className="text-sm font-semibold text-zinc-200">Fila de reprodução</h2>
          <span className="rounded-full bg-white/5 px-2 py-0.5 text-[11px] text-zinc-400">
            {queue.length}
          </span>
        </div>
        {queue.length > 0 && (
          <IconButton
            label="Limpar fila"
            onClick={clearQueue}
            className="h-7 w-7"
          >
            <Trash2 size={14} />
          </IconButton>
        )}
      </div>

      {queue.length === 0 ? (
        <p className="rounded-xl border border-dashed border-white/10 px-3 py-6 text-center text-xs text-zinc-500">
          A fila está vazia. Adicione faixas para começar.
        </p>
      ) : (
        <ol className="space-y-1">
          {queue.map((track, index) => {
            const isCurrent = index === currentIndex;
            return (
              <li
                key={`${track.id}-${index}`}
                className={`flex items-center gap-2 rounded-lg px-2 py-2 ${isCurrent ? 'bg-emerald-400/10' : 'hover:bg-white/5'}`}
              >
                <button
                  type="button"
                  onClick={() => playTrack(track, queue)}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  aria-label={`Reproduzir ${track.title}`}
                >
                  <span
                    className={`w-5 shrink-0 text-[11px] tabular-nums ${isCurrent ? 'text-emerald-400' : 'text-zinc-600'}`}
                  >
                    {isCurrent ? '♪' : index + 1}
                  </span>
                  <span className="min-w-0">
                    <span
                      className={`block truncate text-xs ${isCurrent ? 'font-medium text-emerald-300' : 'text-zinc-300'}`}
                    >
                      {track.title}
                    </span>
                    <span className="block truncate text-[11px] text-zinc-500">{track.artist}</span>
                  </span>
                </button>
                <IconButton
                  label={`Remover ${track.title} da fila`}
                  onClick={() => removeFromQueue(track.id)}
                  className="h-7 w-7"
                >
                  <X size={14} />
                </IconButton>
              </li>
            );
          })}
        </ol>
      )}
    </aside>
  );
}
