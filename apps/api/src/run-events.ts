import type { RuleRepository, RunEventRepository, RunEventTone } from '@bothub/core';

/**
 * Ponte entre `onEvent` do motor e a timeline persistida.
 *
 * O evento continua indo para o log estruturado; agora ele também vira uma
 * linha legível no banco. Falha de persistência nunca derruba o job.
 */

type EventDetail = Record<string, unknown>;

/**
 * O BullMQ pode reprocessar o mesmo job (attempts + backoff) com o mesmo runId.
 * A timeline deve mostrar cada marco uma única vez; `rule.target` é o único
 * evento legítimo por destino e por isso fica fora deste conjunto.
 */
const SINGLETON_KINDS = new Set([
  'rule.queued',
  'rule.locked',
  'rule.skipped',
  'rule.started',
  'rule.discovered',
  'rule.persisted',
  'rule.finished',
  'rule.failed',
]);

function asText(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function asNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : typeof value === 'string' && value.trim() !== ''
      ? Number(value) || 0
      : 0;
}

function clip(text: string, max = 240): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function description(event: string, detail: EventDetail): { tone: RunEventTone; message: string } {
  const count = asNumber(detail.count);
  const errors = asNumber(detail.errors);
  const target = asText(detail.target) ?? 'destino';
  const error = clip(asText(detail.error) ?? 'erro desconhecido');

  switch (event) {
    case 'rule.queued':
      return { tone: 'info', message: 'Execução enfileirada pelo painel' };
    case 'rule.locked':
      return { tone: 'warning', message: 'Regra já em execução; disparo ignorado' };
    case 'rule.skipped':
      return {
        tone: 'warning',
        message:
          detail.reason === 'QUOTA_PAUSED'
            ? 'Cota diária pausada; execução ignorada'
            : 'Regra desativada; execução ignorada',
      };
    case 'rule.started':
      return {
        tone: 'info',
        message: `Execução iniciada${asText(detail.trigger) ? ` · ${detail.trigger}` : ''}`,
      };
    case 'rule.discovered':
      return {
        tone: errors > 0 ? 'warning' : 'info',
        message: `${count} ${count === 1 ? 'item descoberto' : 'itens descobertos'}${
          errors > 0 ? ` · ${errors} avisos` : ''
        }`,
      };
    case 'rule.persisted':
      return {
        tone: 'info',
        message: `${count} ${count === 1 ? 'item registrado' : 'itens registrados'} no acervo`,
      };
    case 'rule.target': {
      const failed = asNumber(detail.failed);
      return {
        tone: failed > 0 ? 'warning' : 'success',
        message: `${target}: ${asNumber(detail.added)} adicionados · ${asNumber(detail.skipped)} ignorados · ${failed} falhas`,
      };
    }
    case 'rule.finished': {
      const status = asText(detail.status);
      if (status === 'PARTIAL') return { tone: 'warning', message: 'Execução concluída com avisos' };
      if (status === 'FAILED') return { tone: 'error', message: `Execução falhou: ${error}` };
      return { tone: 'success', message: 'Execução concluída' };
    }
    case 'rule.failed':
      return { tone: 'error', message: `Falha: ${error}` };
    default:
      return { tone: 'info', message: `Evento: ${event}` };
  }
}

function sanitize(detail: EventDetail): EventDetail {
  try {
    return JSON.parse(
      JSON.stringify(detail, (_key, value) => {
        if (value instanceof Date) return value.toISOString();
        if (typeof value === 'bigint') return value.toString();
        if (value instanceof Error) return value.message;
        return value;
      }),
    ) as EventDetail;
  } catch {
    return {};
  }
}

export interface RunEventWriterOptions {
  /** Observabilidade: chamado depois da deduplicação, antes da persistência. */
  observer?: (event: string, detail: EventDetail) => void;
}

export function createRunEventWriter(
  events: RunEventRepository,
  rules: RuleRepository,
  options: RunEventWriterOptions = {},
) {
  return async function recordRunEvent(
    event: string,
    detail: EventDetail,
    eventOptions: { persist?: boolean } = {},
  ): Promise<void> {
    try {
      if (eventOptions.persist === false) {
        options.observer?.(event, detail);
        console.log(JSON.stringify({ event, ...detail }));
        return;
      }
      const ruleId = asText(detail.ruleId);
      const runId = asText(detail.runId);
      const botId =
        asText(detail.botId) ?? (ruleId ? ((await rules.findById(ruleId))?.botId ?? null) : null);

      if (!botId) {
        console.warn(
          JSON.stringify({ event: 'run_event.skipped', source: event, reason: 'missing_bot' }),
        );
        return;
      }

      if (runId && SINGLETON_KINDS.has(event)) {
        const existing = await events.listByRun(runId, 200);
        if (existing.some((entry) => entry.kind === event)) {
          console.log(JSON.stringify({ event: 'run_event.deduplicated', source: event, runId }));
          return;
        }
      }

      options.observer?.(event, detail);

      const { tone, message } = description(event, detail);
      await events.create({
        botId,
        runId,
        ruleId,
        kind: event,
        tone,
        message,
        details: sanitize(detail),
      });

      console.log(JSON.stringify({ event, ...detail }));
    } catch (error) {
      console.error(
        JSON.stringify({
          event: 'run_event.persist_error',
          source: event,
          error: error instanceof Error ? error.message : String(error),
        }),
      );
    }
  };
}
