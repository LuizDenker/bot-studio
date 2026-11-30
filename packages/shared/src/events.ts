/** Vocabulário dos eventos de execução exibidos na timeline do estúdio. */

export const RUN_EVENT_TONES = ['info', 'success', 'warning', 'error'] as const;
export type RunEventTone = (typeof RUN_EVENT_TONES)[number];

/**
 * Eventos conhecidos do motor. O repositório aceita `string` para preservar
 * compatibilidade com eventos futuros adicionados sem atualizar o frontend.
 */
export const RUN_EVENT_KINDS = [
  'rule.queued',
  'rule.started',
  'rule.discovered',
  'rule.persisted',
  'rule.target',
  'rule.finished',
  'rule.failed',
  'rule.locked',
  'rule.skipped',
] as const;
export type RunEventKind = (typeof RUN_EVENT_KINDS)[number];
