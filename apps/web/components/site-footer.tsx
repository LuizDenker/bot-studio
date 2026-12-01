import Link from 'next/link';
import { buttonVariants } from '@/components/ui/button';

const NAVEGACAO = [
  { href: '/', label: 'Catálogo' },
  { href: '/bots', label: 'Bots' },
  { href: '/connections', label: 'Conexões' },
];

/** Rodapé em composição livre: colunas fluem sobre o gradiente, sem faixa fechada. */
export function SiteFooter() {
  return (
    <footer className="site-footer mt-auto">
      <div className="mx-auto max-w-[var(--page-max)] px-5 pb-8 pt-16 sm:px-8 sm:pt-20 lg:px-12 xl:px-16">
        <div className="grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <div className="flex items-center gap-2.5">
              <span className="brand-mark" aria-hidden="true" />
              <span className="font-display text-lg font-semibold tracking-tight text-ink">Bothub</span>
            </div>
            <p className="mt-4 max-w-md text-sm leading-relaxed text-muted">
              Curadoria de música e podcasts: escolha um modelo, ajuste as regras e publique em cada
              canal. Um estúdio para bots que trabalham por você.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <Link href="/bots" className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
                Criar bot
              </Link>
              <Link href="/" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
                Ver modelos
              </Link>
            </div>
          </div>

          <nav aria-label="Navegação do rodapé" className="lg:col-span-2">
            <p className="index-no mb-4">Navegação</p>
            <ul className="space-y-2.5">
              {NAVEGACAO.map((item) => (
                <li key={item.href}>
                  <Link href={item.href} className="font-mono text-xs uppercase tracking-widest">
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <div className="lg:col-span-2">
            <p className="index-no mb-4">Fluxo</p>
            <ul className="space-y-2.5 font-mono text-xs uppercase tracking-widest text-muted">
              <li>Origem → regra → saída</li>
              <li>Rascunho → execução</li>
              <li>Feed para cada canal</li>
            </ul>
          </div>

          <div className="lg:col-span-3">
            <p className="index-no mb-4">Estúdio</p>
            <p className="text-sm leading-relaxed text-muted">
              Modelos prontos para clonar, regras validadas na origem e execuções acompanhadas de perto.
            </p>
            <p className="meta-line mt-4">YOUTUBE · SPOTIFY · RSS</p>
          </div>
        </div>

        <div className="mt-14 flex flex-wrap items-center justify-between gap-3 border-t border-line/60 pt-5">
          <p className="meta-line">Bothub — Curadoria &amp; Estúdio</p>
          <p className="meta-line">Feito para rodar em produção</p>
        </div>
      </div>
    </footer>
  );
}
