import { Compass } from 'lucide-react';
import Link from 'next/link';
import { PageHero } from '@/components/page-hero';
import { buttonVariants } from '@/components/ui/button';

export default function NotFound() {
  return (
    <div className="space-y-8">
      <PageHero
        eyebrow="Rota / Fora do mapa"
        title="Esta esfera não está no acervo."
        description="O endereço não corresponde a uma página do estúdio. O catálogo continua no mesmo lugar."
        meta={
          <>
            <span>404</span>
            <span>ROTA NÃO ENCONTRADA</span>
          </>
        }
        icon={<Compass size={26} className="text-accent" aria-hidden="true" />}
      >
        <Link href="/" className={buttonVariants()}>
          Voltar ao catálogo
        </Link>
        <Link href="/bots" className={buttonVariants({ variant: 'outline' })}>
          Ver meus bots
        </Link>
      </PageHero>
    </div>
  );
}
