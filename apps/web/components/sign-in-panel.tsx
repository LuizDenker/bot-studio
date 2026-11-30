'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Button, buttonVariants } from './ui/button';

/** Login real via OAuth; o bootstrap de desenvolvimento continua disponível somente em dev. */
export function SignInPanel() {
  const queryClient = useQueryClient();
  const isProduction = process.env.NODE_ENV === 'production';
  const mutation = useMutation({
    mutationFn: () => api.devSession('seed@local.dev'),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['session'] });
      await queryClient.invalidateQueries({ queryKey: ['bots'] });
      await queryClient.invalidateQueries({ queryKey: ['connections'] });
    },
  });

  return (
    <div className="mb-8 flex flex-wrap items-center justify-between gap-3 border-y border-line py-4">
      <div className="min-w-0 space-y-1">
        <p className="font-mono text-[11px] uppercase tracking-widest text-muted">
          <span className="mr-2 inline-block h-1.5 w-1.5 bg-accent align-middle" />
          Entre para gerenciar seus bots e conexões
        </p>
        {!isProduction && (
          <p className="font-mono text-[11px] text-muted">Acesso de demonstração · seed@local.dev</p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <a
          href="/api/v1/auth/login/youtube"
          className={buttonVariants({ size: 'sm', variant: 'secondary' })}
        >
          Entrar com YouTube
        </a>
        <a
          href="/api/v1/auth/login/spotify"
          className={buttonVariants({ size: 'sm', variant: 'outline' })}
        >
          Entrar com Spotify
        </a>
        {!isProduction && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => mutation.mutate()}
            disabled={mutation.isPending}
          >
            {mutation.isPending ? 'Entrando...' : 'Acesso demo'}
          </Button>
        )}
      </div>
      {mutation.isError && (
        <p role="alert" className="w-full font-mono text-xs text-danger">
          Não foi possível entrar: {(mutation.error as Error).message}
        </p>
      )}
    </div>
  );
}
