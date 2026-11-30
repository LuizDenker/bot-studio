import type { CanonicalItem, TargetKind } from '@bothub/shared';

export interface AddResult {
  status: 'ADDED' | 'SKIPPED' | 'FAILED';
  externalId?: string;
  message?: string;
}

/** Destino dos itens: playlist do YouTube, M3U, XSPF, RSS, OPML. */
export interface TargetAdapter<TConfig = Record<string, unknown>> {
  readonly kind: TargetKind;
  /** Unidades de cota cobradas por item (ex.: playlistItems.insert = 50). */
  readonly quotaCost?: number;
  add(item: CanonicalItem, config: TConfig): Promise<AddResult>;
  /** Usado pela reconciliação: verifica se o efeito externo chegou a acontecer. */
  check?(item: CanonicalItem, config: TConfig): Promise<boolean>;
  commit?(config: TConfig): Promise<void>;
}
