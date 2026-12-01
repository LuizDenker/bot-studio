'use client';

import { Bot, LayoutGrid, Plus, PlugZap, Search } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCommandPalette } from '@/components/command-palette';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const LINKS = [
  { href: '/', label: 'Catálogo', icon: LayoutGrid },
  { href: '/bots', label: 'Bots', icon: Bot },
  { href: '/connections', label: 'Conexões', icon: PlugZap },
];

function isActive(pathname: string, href: string): boolean {
  return href === '/' ? pathname === '/' : pathname.startsWith(href);
}

export function SiteHeader() {
  const pathname = usePathname();
  const { open } = useCommandPalette();

  return (
    <header className="studio-header sticky top-0 z-30 h-14">
      <div className="mx-auto flex h-full max-w-[var(--header-max)] items-center gap-3 px-4 sm:gap-5 sm:px-6 xl:px-8">
        <Link href="/" className="flex shrink-0 items-center gap-2.5" aria-label="Bothub — catálogo">
          <span className="brand-mark" aria-hidden="true" />
          <span className="font-display text-base font-semibold tracking-tight text-ink">
            Bothub
          </span>
          <span className="hidden font-mono text-nano uppercase tracking-[0.18em] text-muted 2xl:inline">
            curadoria &amp; estúdio
          </span>
        </Link>

        <nav aria-label="Navegação principal" className="ml-4 hidden items-center gap-1 lg:flex">
          {LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              aria-current={isActive(pathname, link.href) ? 'page' : undefined}
              className={cn(
                'rounded-lg px-3 py-1.5 font-mono text-fine uppercase tracking-widest text-muted transition-colors hover:bg-accent/10 hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
                isActive(pathname, link.href) && 'bg-accent/10 text-accent',
              )}
            >
              {link.label}
            </Link>
          ))}
        </nav>

        <button
          type="button"
          onClick={open}
          aria-label="Abrir paleta de comandos"
          aria-keyshortcuts="Control+K Meta+K"
          className="command-trigger ml-auto min-w-0 flex-1 sm:max-w-xs"
        >
          <Search size={15} className="shrink-0 text-muted" aria-hidden="true" />
          <span className="command-trigger__label">Buscar bots, modelos e páginas</span>
          <kbd className="command-kbd hidden md:inline-flex">Ctrl K</kbd>
        </button>

        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          <Link
            href="/bots"
            className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'hidden sm:inline-flex')}
          >
            <Plus size={14} /> Novo bot
          </Link>
          <nav aria-label="Navegação compacta" className="flex items-center gap-0.5 lg:hidden">
            {LINKS.map((link) => {
              const active = isActive(pathname, link.href);
              const Icon = link.icon;
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-label={link.label}
                  aria-current={active ? 'page' : undefined}
                  title={link.label}
                  className={cn(
                    'inline-grid h-9 w-9 place-items-center rounded-lg text-muted transition-colors hover:bg-accent/10 hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
                    active && 'bg-accent/10 text-accent',
                  )}
                >
                  <Icon size={16} strokeWidth={1.8} />
                </Link>
              );
            })}
          </nav>
        </div>
      </div>
    </header>
  );
}
