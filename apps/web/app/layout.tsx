import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { CommandPaletteProvider } from '@/components/command-palette';
import { SiteFooter } from '@/components/site-footer';
import { SiteHeader } from '@/components/site-header';
import { SiteSidebar } from '@/components/site-sidebar';
import { Providers } from './providers';
import './globals.css';

export const metadata: Metadata = {
  title: 'Bothub — Curadoria & Estúdio',
  description: 'Um estúdio de curadoria: modelos, regras e saídas publicáveis para bots de música e podcasts.',
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="pt-BR" data-scroll-behavior="smooth">
      <body className="min-h-screen antialiased">
        <Providers>
          <CommandPaletteProvider>
            <div className="flex min-h-screen flex-col">
              <SiteHeader />
              <div className="flex min-h-0 flex-1">
                <SiteSidebar />
                <main
                  id="conteudo"
                  className="relative min-w-0 flex-1 px-5 py-8 sm:px-8 sm:py-10 lg:px-12 xl:px-16"
                >
                  <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-accent/25 to-transparent" />
                  <div className="mx-auto w-full max-w-[var(--page-max)] space-y-10">{children}</div>
                </main>
              </div>
              <SiteFooter />
            </div>
          </CommandPaletteProvider>
        </Providers>
      </body>
    </html>
  );
}
