import { feedPath, type SubscriptionFormat } from '@bothub/formats';
import type { TargetKind } from '@bothub/shared';
import type {
  BotDTO,
  ConnectionDTO,
  PresetDTO,
  RuleDTO,
  RunDTO,
  RunEventDTO,
  SubscriptionDTO,
  TargetDTO,
} from './types';

/** Origem da API. Vazio = mesma origem (rewrites do Next para localhost:3001). */
export const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? '';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export const DEFAULT_API_TIMEOUT_MS = 10_000;

export type ApiFetchInit = Omit<RequestInit, 'signal'> & {
  /** `0` usa o padrão. Um sinal externo é repassado ao `fetch`. */
  timeoutMs?: number;
  signal?: AbortSignal | null;
};

export async function apiFetch<T>(
  path: string,
  { timeoutMs, ...init }: ApiFetchInit = {},
): Promise<T> {
  const timeout = timeoutMs && timeoutMs > 0 ? timeoutMs : DEFAULT_API_TIMEOUT_MS;
  const controller = new AbortController();
  const externalSignal = init.signal ?? null;
  const timeoutError = new ApiError('Tempo limite da API excedido', 408);

  let timer: ReturnType<typeof setTimeout> | undefined;
  let forwardAbort: (() => void) | undefined;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort(timeoutError);
      reject(timeoutError);
    }, timeout);
  });

  const abortPromise = externalSignal
    ? new Promise<never>((_, reject) => {
        forwardAbort = () => {
          const reason =
            externalSignal.reason ?? new ApiError('Requisição cancelada', 499);
          controller.abort(reason);
          reject(reason);
        };
        if (externalSignal.aborted) forwardAbort();
        else externalSignal.addEventListener('abort', forwardAbort, { once: true });
      })
    : null;

  try {
    const candidates: Promise<Response>[] = [
      fetch(`${API_BASE}${path}`, {
        ...init,
        credentials: 'include',
        signal: controller.signal,
        headers: {
          ...(init.body ? { 'Content-Type': 'application/json' } : {}),
          ...init.headers,
        },
      }),
      timeoutPromise,
    ];
    if (abortPromise) candidates.push(abortPromise);

    const response = await Promise.race(candidates);

    if (!response.ok) {
      let message = `Erro HTTP ${response.status}`;
      try {
        const body = (await response.json()) as { error?: string };
        if (body.error) message = body.error;
      } catch {
        // respostas 304/204 ou HTML inesperado
      }
      throw new ApiError(message, response.status);
    }

    if (response.status === 204) return undefined as T;
    const text = await response.text();
    return (text ? JSON.parse(text) : undefined) as T;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    if (externalSignal && forwardAbort) {
      externalSignal.removeEventListener('abort', forwardAbort);
    }
  }
}

function query(params: Record<string, string | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) search.set(key, value);
  }
  const encoded = search.toString();
  return encoded ? `?${encoded}` : '';
}

export const api = {
  catalog: (filters: { q?: string; type?: string; format?: string } = {}) =>
    apiFetch<{ presets: PresetDTO[] }>(`/api/v1/catalog${query(filters)}`),

  clonePreset: (slug: string) =>
    apiFetch<{ bot: BotDTO }>(`/api/v1/catalog/${encodeURIComponent(slug)}/clone`, {
      method: 'POST',
    }),

  listBots: () => apiFetch<{ bots: BotDTO[] }>('/api/v1/bots'),
  getBot: (botId: string) =>
    apiFetch<{ bot: BotDTO }>(`/api/v1/bots/${encodeURIComponent(botId)}`),
  createBot: (input: { name: string; description?: string; timezone?: string }) =>
    apiFetch<{ bot: BotDTO }>('/api/v1/bots', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateBot: (botId: string, patch: Partial<BotDTO>) =>
    apiFetch<{ bot: BotDTO }>(`/api/v1/bots/${encodeURIComponent(botId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteBot: (botId: string) =>
    apiFetch<{ ok: boolean }>(`/api/v1/bots/${encodeURIComponent(botId)}`, { method: 'DELETE' }),

  listRules: (botId: string) =>
    apiFetch<{ rules: RuleDTO[] }>(`/api/v1/bots/${encodeURIComponent(botId)}/rules`),
  addRule: (botId: string, input: unknown) =>
    apiFetch<{ rule: RuleDTO }>(`/api/v1/bots/${encodeURIComponent(botId)}/rules`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateRule: (ruleId: string, input: unknown) =>
    apiFetch<{ rule: RuleDTO }>(`/api/v1/rules/${encodeURIComponent(ruleId)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    }),
  setRuleEnabled: (ruleId: string, enabled: boolean) =>
    apiFetch<{ rule: RuleDTO }>(`/api/v1/rules/${encodeURIComponent(ruleId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    }),
  deleteRule: (ruleId: string) =>
    apiFetch<{ ok: boolean }>(`/api/v1/rules/${encodeURIComponent(ruleId)}`, {
      method: 'DELETE',
    }),

  listTargets: (botId: string) =>
    apiFetch<{ targets: TargetDTO[] }>(`/api/v1/bots/${encodeURIComponent(botId)}/targets`),
  addTarget: (
    botId: string,
    input: {
      kind: TargetKind;
      name: string;
      config: Record<string, unknown>;
      accountId?: string | null;
    },
  ) =>
    apiFetch<{ target: TargetDTO }>(`/api/v1/bots/${encodeURIComponent(botId)}/targets`, {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  deleteTarget: (targetId: string) =>
    apiFetch<{ ok: boolean }>(`/api/v1/targets/${encodeURIComponent(targetId)}`, {
      method: 'DELETE',
    }),

  runBot: (botId: string, ruleId?: string) =>
    apiFetch<{ runId: string; status: string }>(`/api/v1/bots/${encodeURIComponent(botId)}/run`, {
      method: 'POST',
      body: JSON.stringify(ruleId ? { ruleId } : {}),
    }),
  runRule: (ruleId: string) =>
    apiFetch<{ runId: string; status: string }>(`/api/v1/rules/${encodeURIComponent(ruleId)}/run`, {
      method: 'POST',
    }),
  listRuns: (botId: string) =>
    apiFetch<{ runs: RunDTO[] }>(`/api/v1/bots/${encodeURIComponent(botId)}/runs`),
  listRunEvents: (botId: string, limit = 200) =>
    apiFetch<{ events: RunEventDTO[] }>(
      `/api/v1/bots/${encodeURIComponent(botId)}/events${query({ limit: String(limit) })}`,
    ),

  listSubscriptions: (botId: string) =>
    apiFetch<{ subscriptions: SubscriptionDTO[] }>(
      `/api/v1/bots/${encodeURIComponent(botId)}/subscriptions`,
    ),
  createSubscription: (botId: string, format: SubscriptionFormat) =>
    apiFetch<{ id: string; token: string; format: SubscriptionFormat; url: string }>(
      `/api/v1/bots/${encodeURIComponent(botId)}/subscriptions`,
      { method: 'POST', body: JSON.stringify({ format }) },
    ),
  revokeSubscription: (id: string) =>
    apiFetch<{ revoked: boolean }>(`/api/v1/subscriptions/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  listConnections: () =>
    apiFetch<{ connections: ConnectionDTO[] }>('/api/v1/connections'),
  disconnect: (provider: string) =>
    apiFetch<void>(`/api/v1/connections/${encodeURIComponent(provider)}`, { method: 'DELETE' }),

  devSession: (email: string) =>
    apiFetch<{ ok: boolean }>('/api/v1/auth/dev-session', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
};

export function feedUrl(token: string, format: SubscriptionFormat): string {
  return feedPath(format, token);
}
