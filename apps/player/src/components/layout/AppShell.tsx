import type { ReactNode } from 'react';
import { Keyboard } from 'lucide-react';

interface AppShellProps {
  sidebar: ReactNode;
  children: ReactNode;
  footer: ReactNode;
}

export function AppShell({ sidebar, children, footer }: AppShellProps) {
  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-zinc-950 text-zinc-100">
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-white/10 px-5">
        <div className="flex items-center gap-2 text-sm font-medium">
          <span className="h-2 w-2 rounded-full bg-emerald-400" />
          Player de música
        </div>
        <div className="hidden items-center gap-2 text-xs text-zinc-500 sm:flex">
          <Keyboard size={14} />
          <span>Espaço: play/pause • ←/→: buscar • ↑/↓: volume • M/S/R: modos</span>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-64 shrink-0 overflow-y-auto border-r border-white/10 bg-zinc-900/40 p-4 md:block">
          {sidebar}
        </aside>
        <main className="min-w-0 flex-1 overflow-y-auto p-5">{children}</main>
      </div>

      {footer}
    </div>
  );
}
