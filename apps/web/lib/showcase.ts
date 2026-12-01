import { resolveSpherePersonality, type TargetKind } from '@bothub/shared';
import { CATEGORY_LABELS, FORMAT_LABELS, type PresetDTO } from './types';

/** Quantos itens `PageUp`/`PageDown` avançam na faixa de esferas. */
export const SHOWCASE_PAGE_STEP = 3;

/**
 * Índice alvo de uma tecla no padrão WAI-ARIA de tabs.
 * Setas circulam; Home/End e PageUp/PageDown limitam-se à faixa.
 */
export function tabKeyIndex(key: string, position: number, count: number): number | null {
  if (count <= 0 || position < 0 || position >= count) return null;

  switch (key) {
    case 'ArrowRight':
    case 'ArrowDown':
      return (position + 1) % count;
    case 'ArrowLeft':
    case 'ArrowUp':
      return (position - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    case 'PageDown':
      return Math.min(count - 1, position + SHOWCASE_PAGE_STEP);
    case 'PageUp':
      return Math.max(0, position - SHOWCASE_PAGE_STEP);
    default:
      return null;
  }
}

/** Voz da personalidade assinada, com o mesmo fallback determinístico do avatar. */
export function showcaseVoice(preset: PresetDTO): string {
  return (
    preset.personality?.voice ??
    resolveSpherePersonality(preset.slug, preset.ruleTypes[0] ?? preset.category).voice
  );
}

/** Assinatura `origem → regra → saída` do palco, sem depender de React. */
export function stageSignature(preset: PresetDTO): {
  category: string;
  rule: string;
  output: string;
} {
  return {
    category: CATEGORY_LABELS[preset.category],
    rule: preset.ruleTypes.join(', ') || '—',
    output: preset.formats.map((format) => FORMAT_LABELS[format]).join(' · ') || '—',
  };
}

/** Lista legível com fallback único para estados vazios. */
export function listLabel(values: readonly string[], empty = '—'): string {
  return values.length > 0 ? values.join(', ') : empty;
}

/** Contagem com plural correto para cabeçalhos de seção. */
export function countLabel(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

/** Assinatura viva da ficha: regra(s) configurada(s) → destino(s) declarado(s). */
export function botSignature(
  rules: readonly { type: string }[],
  targets: readonly { kind: TargetKind }[],
): { rule: string; output: string } {
  return {
    rule: listLabel(rules.map((rule) => rule.type)),
    output: listLabel(targets.map((target) => FORMAT_LABELS[target.kind] ?? target.kind)),
  };
}
