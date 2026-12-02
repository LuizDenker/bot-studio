'use client';

import type { RunStatus } from '@bothub/shared';
import { Activity, AlertTriangle } from 'lucide-react';
import { Badge } from './ui/badge';
import { Table, Td, Th } from './ui/table';
import type { RunDTO } from '@/lib/types';
import { formatDate } from '@/lib/utils';

const TONES: Record<RunStatus, 'default' | 'success' | 'warning' | 'danger' | 'info'> = {
  QUEUED: 'default',
  RUNNING: 'info',
  SUCCEEDED: 'success',
  PARTIAL: 'warning',
  FAILED: 'danger',
  LOCKED: 'info',
  DISABLED: 'default',
  QUOTA_PAUSED: 'warning',
};

const LABELS: Record<RunStatus, string> = {
  QUEUED: 'Na fila',
  RUNNING: 'Executando',
  SUCCEEDED: 'Concluído',
  PARTIAL: 'Parcial',
  FAILED: 'Falhou',
  LOCKED: 'Travado',
  DISABLED: 'Desativado',
  QUOTA_PAUSED: 'Cota pausada',
};

const ATTENTION: ReadonlySet<RunStatus> = new Set([
  'PARTIAL',
  'FAILED',
  'LOCKED',
  'DISABLED',
  'QUOTA_PAUSED',
]);

export function RunsPanel({ runs }: { runs: RunDTO[] }) {
  if (runs.length === 0) {
    return (
      <div className="run-empty" role="status">
        <Activity size={18} className="text-accent" aria-hidden="true" />
        <p className="run-empty__title">Nenhuma execução ainda</p>
        <p className="run-empty__hint">
          Rode o bot para acender a mesa de execuções e a trilha de eventos.
        </p>
      </div>
    );
  }

  const summary = [
    { label: 'Na fila', value: runs.filter((run) => run.status === 'QUEUED').length },
    { label: 'Executando', value: runs.filter((run) => run.status === 'RUNNING').length },
    { label: 'Concluídas', value: runs.filter((run) => run.status === 'SUCCEEDED').length },
    { label: 'Atenção', value: runs.filter((run) => ATTENTION.has(run.status)).length },
  ];

  return (
    <div className="run-stack">
      <ul className="run-summary" aria-label="Resumo das execuções recentes">
        {summary.map((item) => (
          <li key={item.label} className="run-summary__item">
            <span className="run-summary__value">{String(item.value).padStart(2, '0')}</span>
            <span className="run-summary__label">{item.label}</span>
          </li>
        ))}
      </ul>

      <div className="run-table-shell">
        <Table>
          <thead>
            <tr>
              <Th>Quando</Th>
              <Th>Status</Th>
              <Th>Encontrados</Th>
              <Th>Adicionados</Th>
              <Th>Ignorados</Th>
              <Th>Falhas</Th>
              <Th>Cota</Th>
            </tr>
          </thead>
          <tbody>
            {runs.map((run) => (
              <tr key={run.id} data-status={run.status}>
                <Td>
                  <span className="whitespace-nowrap font-mono text-xs">
                    {formatDate(run.startedAt)}
                  </span>
                  {run.error && (
                    <span className="mt-1 flex items-start gap-1 text-xs text-danger">
                      <AlertTriangle size={12} className="mt-0.5 shrink-0" />
                      {run.error}
                    </span>
                  )}
                </Td>
                <Td>
                  <Badge tone={TONES[run.status]}>{LABELS[run.status]}</Badge>
                </Td>
                <Td className="font-mono">{run.stats.found}</Td>
                <Td className="font-mono text-success">{run.stats.added}</Td>
                <Td className="font-mono">{run.stats.skipped}</Td>
                <Td className={run.stats.failed ? 'font-mono text-danger' : 'font-mono'}>
                  {run.stats.failed}
                </Td>
                <Td className="font-mono">{run.stats.quotaUsed}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </div>
    </div>
  );
}
