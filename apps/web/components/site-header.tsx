'use client';

import { Bot, LayoutGrid, Plus, PlugZap, Search } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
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
  const router = useRouter();
  const pathname = usePathname();
  const [query, setQuery] = useState('');

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const term = query.trim();
    router.push(term ? `/?q=${encodeURIComponent(term)}` : '/');
  }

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

        <form
          role="search"
          onSubmit={submitSearch}
          className="relative ml-auto min-w-0 flex-1 sm:max-w-xs"
        >
          <Search
            size={15}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
          />
          <input
            type="search"
            name="q"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar no catálogo"
            aria-label="Buscar modelos no catálogo"
            className="h-9 w-full rounded-full border border-line bg-surface/70 pl-9 pr-3 text-sm text-ink placeholder:text-muted/70 outline-none transition-colors focus:border-accent focus:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          />
        </form>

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
