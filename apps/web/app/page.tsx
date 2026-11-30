'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RotateCcw, Search } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { BotShowcase } from '@/components/bot-showcase';
import { PageHero } from '@/components/page-hero';
import { SessionError } from '@/components/session-error';
import { SignInPanel } from '@/components/sign-in-panel';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { api } from '@/lib/api';
import {
  MAX_CATALOG_QUERY_LENGTH,
  applyCatalogFilters,
  normalizeCatalogQuery,
  parseCatalogFilters,
  type CatalogFilters,
} from '@/lib/catalog-filters';
import { useSession } from '@/lib/hooks';
import { CATALOG_FORMAT_FILTERS, FORMAT_LABELS } from '@/lib/types';

const index = (value: number) => String(value).padStart(2, '0');
const DEBOUNCE_MS = 250;

export default function CatalogPage() {
  return (
    <Suspense
      fallback={
        <p className="meta-line" role="status">
          Carregando catálogo...
        </p>
      }
    >
      <CatalogContent />
    </Suspense>
  );
}

function CatalogContent() {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const filters = useMemo(() => parseCatalogFilters(searchParams), [searchParams]);
  const [search, setSearch] = useState(filters.q);
  const queryClient = useQueryClient();
  const session = useSession();

  const updateFilters = useCallback(
    (patch: Partial<CatalogFilters>) => {
      const params = applyCatalogFilters(
        new URLSearchParams(searchParams.toString()),
        patch,
      );
      const search = params.toString();
      router.replace(search ? `${pathname}?${search}` : pathname, { scroll: false });
    },
    [pathname, router, searchParams],
  );

  useEffect(() => {
    setSearch(filters.q);
  }, [filters.q]);

  useEffect(() => {
    const normalized = normalizeCatalogQuery(search);
    if (normalized === filters.q) return;
    const timer = window.setTimeout(() => updateFilters({ q: normalized }), DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [filters.q, search, updateFilters]);

  const catalog = useQuery({
    queryKey: ['catalog', filters.q, filters.type, filters.format],
    queryFn: () => api.catalog(filters),
  });

  const clone = useMutation({
    mutationFn: (slug: string) => api.clonePreset(slug),
    onSuccess: async ({ bot }) => {
      await queryClient.invalidateQueries({ queryKey: ['bots'] });
      router.push(`/bots/${bot.id}`);
    },
  });

  const presets = catalog.data?.presets ?? [];
  const hasFilters = Boolean(filters.q || filters.type || filters.format);
  const clearFilters = () => {
    setSearch('');
    updateFilters({ q: '', type: '', format: '' });
  };

  return (
    <div className="space-y-8">
      <PageHero
        eyebrow="Catálogo / Edição 01"
        title="Modelos de curadoria"
        description="Um ponto de partida, uma regra e uma saída publicável. Escolha um modelo, conecte a conta e coloque o bot para rodar."
        meta={
          <>
            <span>ORIGEM → REGRA → SAÍDA</span>
            <span aria-live="polite">
              {catalog.isPending
                ? '— modelos'
                : `${index(presets.length)} ${presets.length === 1 ? 'modelo' : 'modelos'}`}
            </span>
          </>
        }
      >
        <Link href="/bots" className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
          Criar do zero
        </Link>
        <Link href="/connections" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
          Conectar contas
        </Link>
      </PageHero>

      {session.isUnauthorized && <SignInPanel />}
      {session.isError && !session.isUnauthorized && (
        <SessionError
          message={(session.error as Error).message}
          onRetry={() => void session.refetch()}
        />
      )}

      <section aria-label="Filtros do catálogo" className="control-deck filter-rail min-w-0">
        <p className="index-no w-full sm:w-auto">Filtros</p>
        <div className="deck-field flex-[2_1_20rem] space-y-2">
          <Label htmlFor="busca">Buscar</Label>
          <div className="relative">
            <Search
              size={16}
              className="pointer-events-none absolute left-3 top-3 text-muted"
            />
            <Input
              id="busca"
              className="pl-9"
              placeholder="Nome ou descrição"
              maxLength={MAX_CATALOG_QUERY_LENGTH}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
        </div>
        <div className="deck-field space-y-2">
          <Label htmlFor="categoria">Origem</Label>
          <Select
            id="categoria"
            value={filters.type}
            onChange={(event) =>
              updateFilters({ type: event.target.value as CatalogFilters['type'] })
            }
          >
            <option value="">Todas</option>
            <option value="YOUTUBE">YouTube</option>
            <option value="PODCAST">Podcast</option>
            <option value="RSS">RSS</option>
          </Select>
        </div>
        <div className="deck-field space-y-2">
          <Label htmlFor="formato">Saída</Label>
          <Select
            id="formato"
            value={filters.format}
            onChange={(event) =>
              updateFilters({ format: event.target.value as CatalogFilters['format'] })
            }
          >
            <option value="">Todos</option>
            {CATALOG_FORMAT_FILTERS.map((value) => (
              <option key={value} value={value}>
                {FORMAT_LABELS[value]}
              </option>
            ))}
          </Select>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={clearFilters}
          disabled={!hasFilters}
          className="self-end"
        >
          <RotateCcw size={14} /> Limpar
        </Button>
      </section>

      {catalog.isPending && (
        <p
          className="flex items-center gap-2 font-mono text-xs uppercase tracking-widest text-muted motion-reduce:animate-none"
          role="status"
        >
          <span className="inline-block h-1.5 w-1.5 animate-pulse bg-accent motion-reduce:animate-none" />
          lendo catálogo…
        </p>
      )}
      {catalog.isError && (
        <div
          className="surface-panel flex flex-wrap items-center gap-3 p-4"
          role="alert"
        >
          <p className="min-w-0 flex-1 font-mono text-xs text-danger wrap-anywhere">
            Falha ao carregar o catálogo: {(catalog.error as Error).message}
          </p>
          <Button size="sm" variant="outline" onClick={() => void catalog.refetch()}>
            Tentar novamente
          </Button>
        </div>
      )}

      {presets.length > 0 && (
        <section className="min-w-0 space-y-3" aria-label="Vitrine de bots">
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 border-b border-line pb-4">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-2">
              <span className="index-no">01</span>
              <h2 className="section-title">Vitrine de bots</h2>
              <span className="meta-line">escolha uma esfera para destacar</span>
            </div>
            <span className="meta-line">{index(presets.length)} no acervo</span>
          </div>
          <BotShowcase
            key={`${filters.q}|${filters.type}|${filters.format}`}
            presets={presets}
            onClone={(slug) => clone.mutate(slug)}
            pendingSlug={clone.isPending ? clone.variables : null}
            disabled={session.isUnauthorized || session.isPending}
          />
        </section>
      )}

      {catalog.data?.presets.length === 0 && (
        <div className="space-y-3" role="status">
          <p className="empty-note">Nenhum modelo corresponde aos filtros.</p>
          {hasFilters && (
            <Button size="sm" variant="outline" onClick={clearFilters} className="mx-auto">
              Limpar filtros
            </Button>
          )}
        </div>
      )}
      {clone.isError && (
        <p className="border-l-2 border-danger pl-3 font-mono text-xs text-danger">
          Falha ao clonar: {(clone.error as Error).message}
        </p>
      )}
    </div>
  );
}
