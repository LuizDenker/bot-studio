'use client';

import { ArrowRight, ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { BotAvatar } from './bot-avatar';
import { Button, buttonVariants } from './ui/button';
import { cn } from '@/lib/utils';
import { CATEGORY_LABELS, FORMAT_LABELS, type PresetDTO } from '@/lib/types';

const index = (value: number) => String(value).padStart(2, '0');

/**
 * Palco da vitrine: um modelo em foco, cercado por uma faixa de esferas
 * selecionáveis. A ação de clonar dispara a mesma API de sempre.
 */
export function BotShowcase({
  presets,
  onClone,
  pendingSlug,
  disabled = false,
}: {
  presets: PresetDTO[];
  onClone: (slug: string) => void;
  pendingSlug?: string | null;
  disabled?: boolean;
}) {
  const [activeIndex, setActiveIndex] = useState(0);
  const bubbles = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    setActiveIndex((current) => (current < presets.length ? current : 0));
  }, [presets.length]);

  const select = useCallback(
    (next: number) => {
      if (next < 0 || next >= presets.length) return;
      setActiveIndex(next);
      bubbles.current[next]?.focus();
      if (typeof window !== 'undefined') {
        const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        bubbles.current[next]?.scrollIntoView({
          behavior: reduce ? 'auto' : 'smooth',
          block: 'nearest',
          inline: 'nearest',
        });
      }
    },
    [presets.length],
  );

  function onBubbleKeyDown(event: KeyboardEvent<HTMLButtonElement>, position: number) {
    let next: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      next = (position + 1) % presets.length;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      next = (position - 1 + presets.length) % presets.length;
    } else if (event.key === 'Home') {
      next = 0;
    } else if (event.key === 'End') {
      next = presets.length - 1;
    }
    if (next !== null) {
      event.preventDefault();
      select(next);
    }
  }

  const active = presets[activeIndex] ?? presets[0];
  if (!active) return null;

  const pending = pendingSlug === active.slug;
  const outputs = active.formats.map((format) => FORMAT_LABELS[format]).join(' · ') || '—';
  const ruleTypes = active.ruleTypes.join(', ') || '—';

  return (
    <div className="flex min-w-0 flex-col gap-5">
      {/* A faixa vem primeiro na árvore (tablist → tabpanel); CSS mantém o palco acima. */}
      <div
        className="bubble-rail order-2"
        role="tablist"
        aria-label="Selecionar modelo da vitrine"
      >
        {presets.map((preset, position) => {
          const isActive = preset.id === active.id;
          return (
            <button
              key={preset.id}
              id={`bubble-${preset.id}`}
              ref={(node) => {
                bubbles.current[position] = node;
              }}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-controls="stage-panel"
              aria-label={`Ver modelo ${preset.name}`}
              tabIndex={isActive ? 0 : -1}
              onClick={() => select(position)}
              onKeyDown={(event) => onBubbleKeyDown(event, position)}
              className={cn('bubble group', isActive && 'bubble--active')}
            >
              <span className="bubble-code">{index(position + 1)}</span>
              <BotAvatar
                seed={preset.slug}
                kind={preset.ruleTypes[0] ?? preset.category}
                size="sm"
                active={isActive}
                personality={preset.personality}
              />
              <span className="bubble-label wrap-anywhere">{preset.name}</span>
            </button>
          );
        })}
      </div>

      <section
        id="stage-panel"
        role="tabpanel"
        aria-labelledby={`bubble-${active.id}`}
        aria-busy={pending}
        className="bot-stage order-1"
      >
        <p className="sr-only" aria-live="polite" aria-atomic="true">
          {pending
            ? `Clonando ${active.name}`
            : `Modelo em destaque: ${active.name} · ${CATEGORY_LABELS[active.category]}`}
        </p>
        <div className="stage-orb-field">
          <span className="stage-orb">
            <BotAvatar
              seed={active.slug}
              kind={active.ruleTypes[0] ?? active.category}
              size="xl"
              active={pending}
              personality={active.personality}
            />
          </span>
        </div>

        <div className="stage-info min-w-0">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <p className="stage-kicker">
              Modelo {index(presets.indexOf(active) + 1)} / {index(presets.length)}
            </p>
            <div className="ml-auto flex items-center gap-1">
              <Button
                variant="ghost"
                size="icon"
                aria-label="Modelo anterior"
                onClick={() => select((activeIndex - 1 + presets.length) % presets.length)}
                disabled={presets.length < 2}
              >
                <ChevronLeft size={17} />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Próximo modelo"
                onClick={() => select((activeIndex + 1) % presets.length)}
                disabled={presets.length < 2}
              >
                <ChevronRight size={17} />
              </Button>
            </div>
          </div>

          <h3 className="stage-title wrap-anywhere">{active.name}</h3>
          <p className="stage-copy wrap-anywhere">
            {active.description ?? 'Um ponto de partida pronto para ajustar e publicar.'}
          </p>

          <div className="stage-meta">
            <span>{CATEGORY_LABELS[active.category]}</span>
            <span className="text-accent/70" aria-hidden="true">→</span>
            <span className="wrap-anywhere">{ruleTypes}</span>
            <span className="text-accent/70" aria-hidden="true">→</span>
            <span className="wrap-anywhere">{outputs}</span>
          </div>

          <button
            type="button"
            onClick={() => onClone(active.slug)}
            disabled={disabled || Boolean(pendingSlug)}
            aria-busy={pending}
            aria-label={`Clonar modelo ${active.name}`}
            className={cn(buttonVariants(), 'mt-1 self-start')}
          >
            {pending ? (
              <>
                <Loader2 size={15} className="animate-spin" /> clonando…
              </>
            ) : (
              <>
                clonar modelo <ArrowRight size={15} />
              </>
            )}
          </button>
        </div>
      </section>
    </div>
  );
}
