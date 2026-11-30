'use client';

import { AlertTriangle, RotateCcw } from 'lucide-react';
import Link from 'next/link';
import { useEffect } from 'react';
import { PageHero } from '@/components/page-hero';
import { Button, buttonVariants } from '@/components/ui/button';

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[bothub] falha de renderização', error);
  }, [error]);

  return (
    <div className="space-y-8" role="alert">
      <PageHero
        eyebrow="Sistema / Interrupção"
        title="O palco apagou por um instante."
        description="Esta parte do estúdio não conseguiu montar a cena. Tente novamente ou volte ao catálogo para escolher outro ponto de partida."
        meta={
          <>
            <span>ESTADO DE ERRO</span>
            <span>{error.digest ? `REF ${error.digest.slice(0, 12)}` : 'SEM REFERÊNCIA'}</span>
          </>
        }
        icon={<AlertTriangle size={26} className="text-danger" aria-hidden="true" />}
      >
        <Button onClick={reset}>
          <RotateCcw size={15} /> tentar novamente
        </Button>
        <Link href="/" className={buttonVariants({ variant: 'outline' })}>
          Voltar ao catálogo
        </Link>
      </PageHero>

      <div className="surface-panel min-w-0 p-5">
        <p className="index-no">Diagnóstico</p>
        <p className="mt-2 font-mono text-xs leading-relaxed text-muted wrap-anywhere">
          {error.message || 'Erro desconhecido.'}
        </p>
      </div>
    </div>
  );
}
