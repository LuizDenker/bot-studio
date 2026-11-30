import { Loader2 } from 'lucide-react';
import { PageHero } from '@/components/page-hero';

export default function Loading() {
  return (
    <div className="space-y-8" role="status" aria-live="polite">
      <PageHero
        eyebrow="Estúdio / Preparando"
        title="Acendendo o palco..."
        description="Luzes, esferas e regras estão sendo alinhadas. A cena aparece assim que os dados chegam."
        meta={
          <>
            <span>CARREGANDO</span>
            <span>ORIGEM → REGRA → SAÍDA</span>
          </>
        }
        icon={
          <Loader2
            size={26}
            className="animate-spin text-accent motion-reduce:animate-none"
            aria-hidden="true"
          />
        }
      />

      <div className="surface-panel min-w-0 space-y-4 p-6" aria-hidden="true">
        <div className="h-2 w-32 animate-pulse bg-accent/20 motion-reduce:animate-none" />
        <div className="h-2 w-full animate-pulse bg-accent/10 motion-reduce:animate-none" />
        <div className="h-2 w-2/3 animate-pulse bg-accent/10 motion-reduce:animate-none" />
        <div className="h-24 w-full animate-pulse bg-accent/5 motion-reduce:animate-none" />
      </div>
    </div>
  );
}
