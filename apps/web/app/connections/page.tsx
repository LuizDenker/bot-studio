'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ExternalLink, Unplug } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { PageHero } from '@/components/page-hero';
import { SessionError } from '@/components/session-error';
import { SignInPanel } from '@/components/sign-in-panel';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useSession } from '@/lib/hooks';
import { formatDate } from '@/lib/utils';

export default function ConnectionsPage() {
  return (
    <Suspense fallback={<p className="meta-line">Carregando conexões...</p>}>
      <ConnectionsContent />
    </Suspense>
  );
}

function ConnectionsContent() {
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const session = useSession();
  const connections = useQuery({
    queryKey: ['connections'],
    queryFn: api.listConnections,
  });

  const disconnect = useMutation({
    mutationFn: (provider: string) => api.disconnect(provider),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['connections'] });
    },
  });

  if (session.isUnauthorized) return <SignInPanel />;
  if (session.isError) {
    return (
      <SessionError
        message={(session.error as Error).message}
        onRetry={() => void session.refetch()}
      />
    );
  }

  const youtube = connections.data?.connections.find((item) => item.provider === 'YOUTUBE');
  const spotify = connections.data?.connections.find((item) => item.provider === 'SPOTIFY');

  return (
    <div className="space-y-8">
      <PageHero
        eyebrow="Conexões / Contas de serviço"
        title="Conexões"
        description="Contas usadas pelos bots. Tokens ficam criptografados no servidor."
        meta={<span>YOUTUBE · SPOTIFY</span>}
      >
        <Link href="/" className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
          Explorar modelos
        </Link>
        <Link href="/bots" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
          Meus bots
        </Link>
      </PageHero>

      {searchParams.get('youtube') === 'connected' && (
        <p className="flex items-center gap-2 border-l-2 border-success pl-3 font-mono text-xs text-success">
          <CheckCircle2 size={15} /> YouTube conectado com sucesso.
        </p>
      )}
      {searchParams.get('spotify') === 'connected' && (
        <p className="flex items-center gap-2 border-l-2 border-success pl-3 font-mono text-xs text-success">
          <CheckCircle2 size={15} /> Spotify conectada com sucesso.
        </p>
      )}

      {connections.isPending && (
        <p className="flex items-center gap-2 font-mono text-xs uppercase tracking-widest text-muted">
          <span className="inline-block h-1.5 w-1.5 animate-pulse bg-accent" />
          lendo conexões…
        </p>
      )}

      <section className="border-t border-line">
        <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-line py-5">
          <div className="flex flex-wrap items-baseline gap-3">
            <span className="index-no text-accent">01</span>
            <h2 className="section-title">YouTube</h2>
            {youtube ? (
              <Badge tone="success">Conectado</Badge>
            ) : (
              <Badge>Não conectado</Badge>
            )}
          </div>
          <span className="meta-line">youtube.search · youtube.channel</span>
        </div>
        <div className="space-y-4 py-5">
          <p className="text-sm leading-relaxed text-muted">
            Necessário para regras `youtube.search` e destinos do tipo playlist.
          </p>
          {youtube && (
            <div className="flex min-w-0 flex-wrap gap-x-6 gap-y-2">
              <p className="meta-line min-w-0 flex-1 basis-64 wrap-anywhere">
                Escopos: <span className="text-ink">{youtube.scopes.length ? youtube.scopes.join(', ') : '—'}</span>
              </p>
              <p className="meta-line min-w-0 flex-1 basis-64">
                Conectado em {formatDate(youtube.connectedAt)} · expira em{' '}
                {formatDate(youtube.expiresAt)}
              </p>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <a
              href="/api/v1/oauth/youtube/start"
              className={buttonVariants()}
            >
              <ExternalLink size={16} />
              {youtube ? 'Reconectar YouTube' : 'Conectar YouTube'}
            </a>
            {youtube && (
              <Button
                variant="outline"
                onClick={() => disconnect.mutate('youtube')}
                disabled={disconnect.isPending}
              >
                <Unplug size={16} /> Desconectar
              </Button>
            )}
          </div>
          {disconnect.isError && (
            <p className="border-l-2 border-danger pl-3 font-mono text-xs text-danger">
              {(disconnect.error as Error).message}
            </p>
          )}
        </div>
      </section>

      <section className="border-t border-line">
        <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-line py-5">
          <div className="flex flex-wrap items-baseline gap-3">
            <span className="index-no text-accent">02</span>
            <h2 className="section-title">Spotify</h2>
            {spotify ? (
              <Badge tone="success">Conectado</Badge>
            ) : (
              <Badge>Não conectado</Badge>
            )}
          </div>
          <span className="meta-line">spotify.search · spotify.playlist</span>
        </div>
        <div className="space-y-4 py-5">
          <p className="text-sm leading-relaxed text-muted">
            Necessário para destinos do tipo playlist do Spotify e renovação automática de tokens.
          </p>
          {spotify && (
            <div className="flex min-w-0 flex-wrap gap-x-6 gap-y-2">
              <p className="meta-line min-w-0 flex-1 basis-64 wrap-anywhere">
                Escopos: <span className="text-ink">{spotify.scopes.length ? spotify.scopes.join(', ') : '—'}</span>
              </p>
              <p className="meta-line min-w-0 flex-1 basis-64">
                Conectado em {formatDate(spotify.connectedAt)} · expira em{' '}
                {formatDate(spotify.expiresAt)}
              </p>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <a
              href="/api/v1/auth/spotify"
              className={buttonVariants()}
            >
              <ExternalLink size={16} />
              {spotify ? 'Reconectar Spotify' : 'Conectar Spotify'}
            </a>
            {spotify && (
              <Button
                variant="outline"
                onClick={() => disconnect.mutate('spotify')}
                disabled={disconnect.isPending}
              >
                <Unplug size={16} /> Desconectar
              </Button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
