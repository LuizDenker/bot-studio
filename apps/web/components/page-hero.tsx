import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Cabeçalho atmosférico: tipografia dramática, órbitas de luz e ações sem caixa. */
export function PageHero({
  eyebrow,
  title,
  description,
  meta,
  icon,
  children,
  className,
}: {
  eyebrow: string;
  title: ReactNode;
  description?: string;
  meta?: ReactNode;
  icon?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <header
      className={cn(
        'hero-stage relative isolate min-w-0 overflow-hidden px-6 py-10 sm:px-9 sm:py-12 lg:px-12 lg:py-14',
        className,
      )}
    >
      <div className="relative flex min-w-0 flex-col gap-8 lg:flex-row lg:items-start lg:justify-between lg:gap-12">
        <div className="flex min-w-0 items-start gap-4 sm:gap-6">
          {icon && <div className="shrink-0 pt-1">{icon}</div>}
          <div className="min-w-0 space-y-4">
            <p className="hero-kicker">{eyebrow}</p>
            <h1 className="hero-title wrap-anywhere">{title}</h1>
            {description && <p className="hero-copy wrap-anywhere">{description}</p>}
          </div>
        </div>
        {children && (
          <div className="flex w-full min-w-0 flex-wrap items-center gap-2 lg:w-auto lg:shrink-0 lg:justify-end">
            {children}
          </div>
        )}
      </div>
      {meta && (
        <div className="hero-meta relative mt-9 flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-5 sm:mt-12">
          {meta}
        </div>
      )}
    </header>
  );
}
