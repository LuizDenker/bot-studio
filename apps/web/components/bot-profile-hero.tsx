'use client';

import { ArrowLeft, Loader2, Pause, Play } from 'lucide-react';
import Link from 'next/link';
import type { CSSProperties } from 'react';
import {
  SPHERE_PALETTE_LABELS,
  SPHERE_PALETTES,
  type SpherePersonality,
  type TargetKind,
} from '@bothub/shared';
import { BotAvatar } from './bot-avatar';
import { Badge } from './ui/badge';
import { Button, buttonVariants } from './ui/button';
import { botSignature, countLabel } from '@/lib/showcase';
import type { BotDTO, RuleDTO } from '@/lib/types';
import { formatDate, formatRelativeTime } from '@/lib/utils';

/**
 * Cabeçalho editorial da ficha: a mesma esfera, halo e voz da vitrine, agora
 * com as ações que operam o bot.
 */
export function BotProfileHero({
  bot,
  personality,
  rules,
  targets,
  runPending,
  togglePending,
  onRun,
  onToggle,
}: {
  bot: BotDTO;
  personality: SpherePersonality;
  rules: RuleDTO[];
  targets: readonly { kind: TargetKind }[];
  runPending: boolean;
  togglePending: boolean;
  onRun: () => void;
  onToggle: () => void;
}) {
  const palette = SPHERE_PALETTES[personality.palette];
  const paletteLabel = SPHERE_PALETTE_LABELS[personality.palette];
  const signature = botSignature(rules, targets);
  const style = {
    '--bot-glow': palette.glow,
    '--bot-rim': palette.rim,
    '--bot-light': palette.light,
  } as CSSProperties;

  return (
    <header className="bot-hero">
      <div className="bot-hero__grid">
        <div className="stage-orb-field bot-hero__orb" style={style}>
          <span className="stage-orb">
            <BotAvatar
              seed={bot.id}
              kind={bot.name}
              size="xl"
              active={runPending}
              personality={personality}
            />
          </span>
        </div>

        <div className="min-w-0">
          <p className="hero-kicker">Ficha do bot · esfera {paletteLabel}</p>
          <h1 className="stage-title wrap-anywhere">{bot.name}</h1>
          <p className="stage-copy wrap-anywhere">
            {bot.description ?? 'Sem descrição. A esfera ainda está calibrando.'}
          </p>
          <p className="stage-voice wrap-anywhere">{personality.voice}</p>

          <div className="stage-meta">
            <span>{paletteLabel}</span>
            <span aria-hidden="true">→</span>
            <span className="wrap-anywhere">{signature.rule}</span>
            <span aria-hidden="true">→</span>
            <span className="wrap-anywhere">{signature.output}</span>
          </div>

          <div className="bot-hero__actions">
            <Button onClick={onRun} disabled={rules.length === 0 || runPending}>
              {runPending ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <Play size={16} />
              )}
              Rodar agora
            </Button>
            <Button variant="outline" onClick={onToggle} disabled={togglePending}>
              {bot.enabled ? <Pause size={15} /> : <Play size={15} />}
              {bot.enabled ? 'Pausar' : 'Ativar'}
            </Button>
            <Link href="/bots" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
              <ArrowLeft size={14} /> índice
            </Link>
          </div>
        </div>
      </div>

      <div className="bot-hero__meta">
        <Badge tone={bot.enabled ? 'success' : 'default'}>
          {bot.enabled ? 'Ativo' : 'Pausado'}
        </Badge>
        <span className="meta-line">{bot.timezone}</span>
        <span className="meta-line">
          {countLabel(rules.length, 'regra', 'regras')} ·{' '}
          {countLabel(targets.length, 'destino', 'destinos')}
        </span>
        <time
          className="meta-line ml-auto"
          dateTime={bot.updatedAt}
          title={formatDate(bot.updatedAt)}
          suppressHydrationWarning
        >
          atualizado {formatRelativeTime(bot.updatedAt)}
        </time>
      </div>
    </header>
  );
}
