'use client';

import type { RunEventTone, RunStatus } from '@bothub/shared';
import { useMemo } from 'react';
import { Badge } from './ui/badge';
import type { RunDTO, RunEventDTO } from '@/lib/types';
import { STATUS_LABELS } from '@/lib/types';
import { formatDate } from '@/lib/utils';

const KIND_LABELS: Record<string, string> = {
  'rule.queued': 'fila',
  'rule.started': 'início',
  'rule.discovered': 'descoberta',
  'rule.persisted': 'acervo',
  'rule.target': 'destino',
  'rule.finished': 'resultado',
  'rule.failed': 'falha',
  'rule.locked': 'bloqueio',
  'rule.skipped': 'ignorado',
};

const TONE_LABELS: Record<RunEventTone, string> = {
  info: 'sinal',
  success: 'ok',
  warning: 'aviso',
  error: 'erro',
};

const STATUS_TONES: Record<RunStatus, 'default' | 'success' | 'warning' | 'danger' | 'info'> = {
  QUEUED: 'default',
  RUNNING: 'info',
  SUCCEEDED: 'success',
  PARTIAL: 'warning',
  FAILED: 'danger',
  LOCKED: 'info',
  DISABLED: 'default',
  QUOTA_PAUSED: 'warning',
};

const SKIP_DETAILS = new Set([
  'ruleId',
  'runId',
  'botId',
  'trigger',
  'error',
  'message',
  'scheduledAt',
]);

function detailLine(details: Record<string, unknown>): string | null {
  const parts = Object.entries(details)
    .filter(([key, value]) => !SKIP_DETAILS.has(key) && value !== null && typeof value !== 'object')
    .slice(0, 5)
    .map(([key, value]) => `${key}: ${String(value)}`);
  if (parts.length === 0) return null;
  const line = parts.join(' · ');
  return line.length > 180 ? `${line.slice(0, 179)}…` : line;
}

interface RunGroup {
  key: string;
  runId: string | null;
  events: RunEventDTO[];
}

function byTimeAscending(a: RunEventDTO, b: RunEventDTO): number {
  return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
}

export function RunEventsTimeline({ events, runs }: { events: RunEventDTO[]; runs: RunDTO[] }) {
  const groups = useMemo<RunGroup[]>(() => {
    const byRun = new Map<string, RunEventDTO[]>();
    const loose: RunEventDTO[] = [];

    for (const event of events) {
      if (!event.runId) {
        loose.push(event);
        continue;
      }
      const list = byRun.get(event.runId) ?? [];
      list.push(event);
      byRun.set(event.runId, list);
    }

    const ordered: RunGroup[] = [...byRun.entries()]
      .map(([runId, list]) => ({
        key: runId,
        runId,
        events: [...list].sort(byTimeAscending),
      }))
      .sort((a, b) => {
        const aLast = a.events[a.events.length - 1]?.createdAt ?? '';
        const bLast = b.events[b.events.length - 1]?.createdAt ?? '';
        return new Date(bLast).getTime() - new Date(aLast).getTime();
      });

    if (loose.length > 0) {
      ordered.push({
        key: 'sem-run',
        runId: null,
        events: [...loose].sort(byTimeAscending),
      });
    }
    return ordered;
  }, [events]);

  if (events.length === 0) {
    return (
      <p className="empty-note">Ainda sem eventos. Rode o bot para acender a trilha.</p>
    );
  }

  const runById = new Map(runs.map((run) => [run.id, run]));
  const visible = groups.slice(0, 3);
  const hidden = groups.length - visible.length;

  return (
    <div className="space-y-6" aria-label="Trilha de eventos da execução">
      {visible.map((group, index) => {
        const run = group.runId ? runById.get(group.runId) : undefined;
        return (
          <section key={group.key} className="min-w-0 space-y-2">
            <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-line pb-2">
              <span className="index-no text-accent">{String(index + 1).padStart(2, '0')}</span>
              <span className="font-mono text-xs text-foreground wrap-anywhere">
                {group.runId ? `run ${group.runId.slice(-8)}` : 'eventos sem run'}
              </span>
              {run && <Badge tone={STATUS_TONES[run.status]}>{STATUS_LABELS[run.status]}</Badge>}
              <span className="meta-line ml-auto">
                {group.events.length} {group.events.length === 1 ? 'evento' : 'eventos'}
              </span>
            </header>

            <ol className="event-timeline">
              {group.events.map((event) => {
                const detail = detailLine(event.details);
                return (
                  <li key={event.id} className="event-entry min-w-0">
                    <span className="event-dot" data-tone={event.tone} aria-hidden="true" />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-accent">
                          {KIND_LABELS[event.kind] ?? event.kind} · {TONE_LABELS[event.tone]}
                        </span>
                        <span className="text-sm text-foreground wrap-anywhere">{event.message}</span>
                        <time className="meta-line ml-auto" dateTime={event.createdAt}>
                          {formatDate(event.createdAt)}
                        </time>
                      </div>
                      {detail && <p className="meta-line mt-1 wrap-anywhere">{detail}</p>}
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        );
      })}
      {hidden > 0 && (
        <p className="meta-line border-t border-line pt-3">
          + {hidden} {hidden === 1 ? 'execução anterior omitida' : 'execuções anteriores omitidas'} ·
          limite de 200 eventos por consulta
        </p>
      )}
    </div>
  );
}
