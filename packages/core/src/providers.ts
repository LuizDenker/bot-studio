import type { CanonicalItem, ProviderId } from '@bothub/shared';

export interface DiscoveryContext {
  since?: Date;
  max?: number;
  /** Chamado quando uma fonte parcial falha (ex.: um feed de um agregador). */
  onError?: (error: unknown, source?: string) => void;
  /** Unidades de cota consumidas na descoberta (YouTube search.list = 100). */
  onQuota?: (units: number) => void | Promise<void>;
}

/** Fonte de itens: YouTube, Podcast Index, RSS etc. */
export interface Provider<TParams = Record<string, unknown>> {
  readonly id: ProviderId;
  discover(params: TParams, context?: DiscoveryContext): Promise<CanonicalItem[]>;
}
