'use client';

import type { RunStatus } from '@bothub/shared';
import { AlertTriangle } from 'lucide-react';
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

export function RunsPanel({ runs }: { runs: RunDTO[] }) {
  if (runs.length === 0) {
    return (
      <p className="empty-note">
        Nenhuma execução ainda.
      </p>
    );
  }

  return (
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
          <tr key={run.id}>
            <Td>
              <span className="whitespace-nowrap font-mono text-xs">{formatDate(run.startedAt)}</span>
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
  );
}
