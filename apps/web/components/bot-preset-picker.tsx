'use client';

import {
  BOT_PRESETS,
  BOT_PRESET_CATEGORY_LABELS,
  type BotPreset,
} from '@/lib/bot-presets';
import { PERSONALITIES } from '@/lib/studio-tokens';
import { FORMAT_LABELS } from '@/lib/types';
import { cn } from '@/lib/utils';
import { BotAvatar } from './bot-avatar';

/** Seleção de modelos por esfera: a escolha é um feixe de luz, não uma caixa. */
export function BotPresetPicker({
  onSelect,
  selectedId,
  showManual = true,
}: {
  onSelect: (preset: BotPreset | null) => void;
  selectedId?: string | null;
  showManual?: boolean;
}) {
  const optionClass =
    'group relative flex min-w-0 flex-1 basis-56 flex-col items-center gap-3 px-3 pb-5 pt-4 text-center outline-none transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';

  const indicator = (selected: boolean) => (
    <span
      aria-hidden="true"
      className={cn(
        'absolute inset-x-4 bottom-0 h-px transition-all duration-300',
        selected
          ? 'bg-gradient-to-r from-transparent via-accent to-transparent shadow-[0_0_12px_rgba(91,157,255,0.7)]'
          : 'bg-gradient-to-r from-transparent via-line to-transparent group-hover:via-accent/60',
      )}
    />
  );

  return (
    <div className="flex min-w-0 flex-wrap justify-center gap-x-6 gap-y-8 sm:justify-start">
      {showManual && (
        <button
          type="button"
          aria-pressed={selectedId === null}
          onClick={() => onSelect(null)}
          className={optionClass}
        >
          {indicator(selectedId === null)}
          <BotAvatar
            seed="manual"
            kind="manual"
            size="md"
            active={selectedId === null}
            personality={PERSONALITIES.maker}
          />
          <span className="min-w-0">
            <span className="block text-base font-semibold leading-tight text-ink transition-colors group-hover:text-accent">
              Montar do zero
            </span>
            <span className="mt-1 block text-sm text-muted wrap-anywhere">
              Defina a regra direto no editor, sem modelo aplicado.
            </span>
            <span className="meta-line mt-2 block wrap-anywhere">manual → editor</span>
          </span>
          <span
            className={cn(
              'font-mono text-[10px] uppercase tracking-widest text-muted transition-colors group-hover:text-accent',
              selectedId === null && 'text-accent',
            )}
          >
            {selectedId === null ? 'selecionado' : 'selecionar →'}
          </span>
        </button>
      )}

      {BOT_PRESETS.map((preset, position) => {
        const selected = selectedId === preset.id;
        return (
          <button
            key={preset.id}
            type="button"
            aria-pressed={selected}
            onClick={() => onSelect(preset)}
            className={optionClass}
          >
            {indicator(selected)}
            <span className="index-no absolute left-2 top-2 text-accent/80">
              {String(position + 1).padStart(2, '0')}
            </span>
            <BotAvatar
              seed={preset.id}
              kind={preset.rule.type}
              size="md"
              active={selected}
              personality={preset.personality}
            />
            <span className="min-w-0">
              <span className="block text-base font-semibold leading-tight text-ink transition-colors group-hover:text-accent wrap-anywhere">
                {preset.title}
              </span>
              <span className="mt-1 block text-sm text-muted wrap-anywhere">
                {preset.description}
              </span>
              <span className="meta-line mt-2 block wrap-anywhere">
                {BOT_PRESET_CATEGORY_LABELS[preset.category]} · {preset.rule.type} →{' '}
                {preset.formats.map((format) => FORMAT_LABELS[format]).join(' · ')}
              </span>
            </span>
            <span
              className={cn(
                'font-mono text-[10px] uppercase tracking-widest text-muted transition-colors group-hover:text-accent',
                selected && 'text-accent',
              )}
            >
              {selected ? 'selecionado' : 'selecionar →'}
            </span>
          </button>
        );
      })}
    </div>
  );
}
