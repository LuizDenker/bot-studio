'use client';

import { SPHERE_PALETTES, resolveSpherePersonality } from '@bothub/shared';
import { ArrowRight, ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react';
import { BotAvatar } from './bot-avatar';
import { Button, buttonVariants } from './ui/button';
import { showcaseVoice, stageSignature, tabKeyIndex } from '@/lib/showcase';
import { type PresetDTO } from '@/lib/types';
import { cn } from '@/lib/utils';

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
    const next = tabKeyIndex(event.key, position, presets.length);
    if (next !== null) {
      event.preventDefault();
      select(next);
    }
  }

  const active = presets[activeIndex] ?? presets[0];
  if (!active) return null;

  // O clone é global: trocar de esfera durante a mutação não esconde o estado.
  const pendingPreset = pendingSlug ? presets.find((preset) => preset.slug === pendingSlug) : undefined;
  const pending = Boolean(pendingSlug);
  const pendingHere = pendingPreset?.id === active.id;
  const voice = showcaseVoice(active);
  const signature = stageSignature(active);
  const personality =
    active.personality ?? resolveSpherePersonality(active.slug, active.ruleTypes[0] ?? active.category);
  const palette = SPHERE_PALETTES[personality.palette];
  const stageOrbStyle = {
    '--bot-glow': palette.glow,
    '--bot-rim': palette.rim,
    '--bot-light': palette.light,
  } as CSSProperties;

  return (
    <div className="flex min-w-0 flex-col gap-5">
      {/* A faixa vem primeiro na árvore (tablist → tabpanel); CSS mantém o palco acima. */}
      <div className="bubble-rail-wrap order-2">
        <div
          className="bubble-rail"
          role="tablist"
          aria-orientation="horizontal"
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
        <p className="bubble-rail-hint" aria-hidden="true">
          deslize para explorar <ArrowRight size={12} />
        </p>
      </div>

      <section
        id="stage-panel"
        role="tabpanel"
        aria-labelledby={`bubble-${active.id}`}
        aria-describedby="stage-voice"
        aria-busy={pending}
        className="bot-stage order-1"
      >
        <p className="sr-only" aria-live="polite" aria-atomic="true">
          {pendingPreset
            ? `Clonando ${pendingPreset.name}`
            : `Modelo em destaque: ${active.name} · ${signature.category}. ${voice}`}
        </p>
        <div className="stage-orb-field">
          <span className="stage-orb" style={stageOrbStyle}>
            <BotAvatar
              seed={active.slug}
              kind={active.ruleTypes[0] ?? active.category}
              size="xl"
              active={pendingHere}
              personality={active.personality}
            />
          </span>
        </div>

        <div className="stage-info min-w-0">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <p className="stage-kicker">
              Modelo {index(presets.indexOf(active) + 1)} / {index(presets.length)}
            </p>
            {pendingPreset && !pendingHere && (
              <p className="stage-kicker stage-kicker--pending wrap-anywhere">
                clonando {pendingPreset.name}…
              </p>
            )}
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
          <p id="stage-voice" className="stage-voice wrap-anywhere">
            {voice}
          </p>

          <div className="stage-meta">
            <span>{signature.category}</span>
            <span className="text-accent/70" aria-hidden="true">→</span>
            <span className="wrap-anywhere">{signature.rule}</span>
            <span className="text-accent/70" aria-hidden="true">→</span>
            <span className="wrap-anywhere">{signature.output}</span>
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
