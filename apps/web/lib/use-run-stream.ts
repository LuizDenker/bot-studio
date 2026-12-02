'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { API_BASE } from './api';
import type { RunDTO, RunEventDTO } from './types';

interface StreamSnapshot {
  runs: RunDTO[];
  events: RunEventDTO[];
  at: string;
}

export type RunStreamStatus = 'connecting' | 'live' | 'reconnecting' | 'offline';

export interface RunStreamOptions {
  botId: string;
  enabled: boolean;
  /** Ativa o polling de segurança quando o stream não está disponível. */
  fallbackRefetch?: () => void;
  fallbackIntervalMs?: number;
}

/**
 * Conecta ao fluxo SSE da ficha e hidrata os caches de runs/eventos.
 * Sem SSE (proxy, navegador antigo, servidor sem a rota) cai para polling.
 */
export function useRunStream({
  botId,
  enabled,
  fallbackRefetch,
  fallbackIntervalMs = 5_000,
}: RunStreamOptions): { status: RunStreamStatus } {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<RunStreamStatus>('connecting');
  const fallbackRef = useRef(fallbackRefetch);

  useEffect(() => {
    fallbackRef.current = fallbackRefetch;
  }, [fallbackRefetch]);

  const applySnapshot = useCallback(
    (snapshot: StreamSnapshot) => {
      queryClient.setQueryData(['runs', botId], { runs: snapshot.runs });
      queryClient.setQueryData(['events', botId], { events: snapshot.events });
    },
    [botId, queryClient],
  );

  useEffect(() => {
    if (!enabled || !botId) {
      setStatus('offline');
      return;
    }

    let disposed = false;
    let source: EventSource | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let poller: ReturnType<typeof setInterval> | undefined;
    let attempts = 0;

    function stopPoller() {
      if (poller !== undefined) {
        clearInterval(poller);
        poller = undefined;
      }
    }

    function scheduleRetry() {
      if (disposed) return;
      attempts += 1;
      const delay = Math.min(1_000 * 2 ** Math.min(attempts, 4), 15_000);
      retryTimer = setTimeout(connect, delay);
    }

    function connect() {
      if (disposed) return;
      stopPoller();
      source?.close();

      const current = new EventSource(
        `${API_BASE}/api/v1/bots/${encodeURIComponent(botId)}/runs/stream`,
        { withCredentials: true },
      );
      source = current;

      current.onopen = () => {
        attempts = 0;
        stopPoller();
        setStatus('live');
      };

      const apply = (event: MessageEvent<string>) => {
        try {
          applySnapshot(JSON.parse(event.data) as StreamSnapshot);
        } catch {
          // Payload inválido: mantém o estado atual até a próxima atualização.
        }
      };
      current.addEventListener('snapshot', apply as EventListener);
      current.addEventListener('update', apply as EventListener);

      current.onerror = () => {
        current.close();
        source = null;
        if (disposed) return;
        setStatus('reconnecting');

        // Polling de segurança enquanto o SSE se recupera.
        if (poller === undefined) {
          poller = setInterval(() => fallbackRef.current?.(), fallbackIntervalMs);
        }
        if (retryTimer === undefined) scheduleRetry();
      };
    }

    setStatus('connecting');
    connect();

    return () => {
      disposed = true;
      source?.close();
      source = null;
      stopPoller();
      if (retryTimer !== undefined) clearTimeout(retryTimer);
    };
  }, [applySnapshot, botId, enabled, fallbackIntervalMs]);

  return { status };
}
