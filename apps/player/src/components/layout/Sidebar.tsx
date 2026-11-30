import { Disc3, Headphones, ListMusic } from 'lucide-react';
import type { Playlist } from '../../types';

interface SidebarProps {
  playlists: Playlist[];
  activePlaylistId: string | null;
  onSelect: (playlist: Playlist) => void;
  onShowAll: () => void;
}

export function Sidebar({
  playlists,
  activePlaylistId,
  onSelect,
  onShowAll,
}: SidebarProps) {
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2 px-2">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-400/15 text-emerald-400">
          <Headphones size={17} />
        </span>
        <div>
          <p className="text-sm font-semibold text-zinc-100">Bothub Player</p>
          <p className="text-[11px] text-zinc-500">Sua biblioteca</p>
        </div>
      </div>

      <nav className="space-y-1">
        <p className="px-2 pb-2 text-[10px] font-semibold uppercase tracking-widest text-zinc-600">
          Biblioteca
        </p>
        <button
          type="button"
          onClick={onShowAll}
          className={`flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm transition ${activePlaylistId === null ? 'bg-white/10 text-zinc-100' : 'text-zinc-400 hover:bg-white/5 hover:text-zinc-200'}`}
        >
          <ListMusic size={16} />
          Todas as faixas
        </button>
      </nav>

      <div className="space-y-1">
        <p className="px-2 pb-2 text-[10px] font-semibold uppercase tracking-widest text-zinc-600">
          Playlists
        </p>
        {playlists.length === 0 ? (
          <p className="px-2 text-xs text-zinc-600">Carregando playlists…</p>
        ) : (
          playlists.map((playlist) => {
            const isActive = activePlaylistId === playlist.id;
            return (
              <button
                key={playlist.id}
                type="button"
                onClick={() => onSelect(playlist)}
                className={`flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition ${isActive ? 'bg-emerald-400/10 text-emerald-300' : 'text-zinc-400 hover:bg-white/5 hover:text-zinc-200'}`}
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/5 text-zinc-500">
                  <Disc3 size={17} />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm">{playlist.name}</span>
                  <span className="block truncate text-[11px] text-zinc-600">
                    {playlist.trackIds.length} faixas • {playlist.owner}
                  </span>
                </span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
