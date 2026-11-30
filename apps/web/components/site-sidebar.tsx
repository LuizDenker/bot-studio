'use client';

import { Bot, LayoutGrid, PlugZap } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';

const ITEMS = [
  { href: '/', label: 'Catálogo', icon: LayoutGrid, code: '01' },
  { href: '/bots', label: 'Bots', icon: Bot, code: '02' },
  { href: '/connections', label: 'Conexões', icon: PlugZap, code: '03' },
];

function isActive(pathname: string, href: string): boolean {
  return href === '/' ? pathname === '/' : pathname.startsWith(href);
}

/** Trilha lateral: aparece só em telas largas, onde a topbar já não precisa da navegação compacta. */
export function SiteSidebar() {
  const pathname = usePathname();

  return (
    <aside
      aria-label="Navegação lateral"
      className="studio-rail sticky top-14 hidden h-[calc(100vh-3.5rem)] w-16 shrink-0 flex-col items-center py-5 lg:flex xl:w-[4.5rem]"
    >
      <span className="mb-6 font-mono text-[9px] tracking-[0.2em] text-accent/70">BH</span>
      <nav className="flex w-full flex-col items-center gap-2">
        {ITEMS.map((item) => {
          const active = isActive(pathname, item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-label={item.label}
              aria-current={active ? 'page' : undefined}
              title={item.label}
              className={cn(
                'rail-link relative flex w-12 flex-col items-center gap-1 rounded-xl py-2.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent xl:w-14',
                active && 'bg-accent/10 text-accent',
              )}
            >
              <Icon size={18} strokeWidth={1.8} />
              <span className="hidden font-mono text-[8px] uppercase tracking-widest xl:block">
                {item.label}
              </span>
            </Link>
          );
        })}
      </nav>
      <span className="mt-auto font-mono text-[8px] tracking-[0.2em] text-muted/50">
        {ITEMS.find((item) => isActive(pathname, item.href))?.code ?? '01'}
      </span>
    </aside>
  );
}
