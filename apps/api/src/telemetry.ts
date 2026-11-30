import { metrics, SpanStatusCode, trace, type Attributes } from '@opentelemetry/api';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { metrics as localMetrics } from './metrics';

/**
 * Observabilidade do motor sem exigir coletor: sem `OTEL_EXPORTER_OTLP_ENDPOINT`
 * a API do OpenTelemetry permanece no-op. Quando a variável é definida, o SDK
 * é iniciado com a configuração padrão das variáveis `OTEL_*`.
 */

export type AlertKind = 'run_failed' | 'quota_exceeded';
export type AlertSeverity = 'critical' | 'warning';

export interface Alert {
  kind: AlertKind;
  severity: AlertSeverity;
  reason: string;
  ruleId?: string;
  runId?: string;
  botId?: string;
  phase?: string;
}

export type AlertSink = (alert: Alert) => void;

type EnvSource = Record<string, string | undefined>;
type EventDetail = Record<string, unknown>;

let sdk: NodeSDK | undefined;
const sinks = new Set<AlertSink>();
/** Evita dois alertas críticos para o mesmo run (`rule.failed` + `rule.finished`). */
const failedRuns = new Set<string>();
const MAX_FAILED_RUNS = 1_000;

const meter = metrics.getMeter('bothub.api');
const tracer = trace.getTracer('bothub.api');
const eventCounter = meter.createCounter('bothub.run.events', {
  description: 'Eventos do ciclo de vida de uma execução.',
});
const alertCounter = meter.createCounter('bothub.run.alerts', {
  description: 'Alertas de falha e de cota emitidos pelo motor.',
});
const quotaCounter = meter.createCounter('bothub.run.quota_pauses', {
  description: 'Execuções ignoradas porque a cota diária foi pausada.',
});
const httpRequestCounter = meter.createCounter('bothub.http.requests', {
  description: 'Requisições HTTP atendidas pela API.',
});
const httpDurationHistogram = meter.createHistogram('bothub.http.request_duration', {
  description: 'Duração das requisições HTTP.',
  unit: 'ms',
});

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

export function isTelemetryEnabled(source: EnvSource = process.env): boolean {
  if (!source.OTEL_EXPORTER_OTLP_ENDPOINT?.trim()) return false;
  const traces = (source.OTEL_TRACES_EXPORTER ?? 'otlp').trim().toLowerCase();
  const metricsExporter = (source.OTEL_METRICS_EXPORTER ?? 'otlp').trim().toLowerCase();
  return traces !== 'none' || metricsExporter !== 'none';
}

export function initTelemetry(source: EnvSource = process.env): void {
  if (sdk || !isTelemetryEnabled(source)) return;

  try {
    sdk = new NodeSDK({
      serviceName: text(source.OTEL_SERVICE_NAME) ?? 'bothub-api',
    });
    sdk.start();
    console.log(JSON.stringify({ event: 'telemetry.ready' }));
  } catch (error) {
    sdk = undefined;
    console.error(
      JSON.stringify({
        event: 'telemetry.init_error',
        error: error instanceof Error ? error.message : String(error),
      }),
    );
  }
}

export async function shutdownTelemetry(): Promise<void> {
  const current = sdk;
  sdk = undefined;
  if (!current) return;
  await current.shutdown();
}

/** Classificação pura para permitir testar as regras sem iniciar o SDK. */
export function classifyAlerts(event: string, detail: EventDetail): Alert[] {
  const ids = {
    ...(text(detail.ruleId) ? { ruleId: text(detail.ruleId) } : {}),
    ...(text(detail.runId) ? { runId: text(detail.runId) } : {}),
    ...(text(detail.botId) ? { botId: text(detail.botId) } : {}),
  };

  if (event === 'rule.skipped' && detail.reason === 'QUOTA_PAUSED') {
    return [
      {
        kind: 'quota_exceeded',
        severity: 'warning',
        reason: 'Cota diária pausada até a mitigação do provider',
        ...ids,
      },
    ];
  }

  if (event === 'rule.failed') {
    const reason = text(detail.error) ?? 'Falha sem detalhes';
    const quota = /quota|cota|rate.?limit/i.test(reason);
    return [
      {
        kind: quota ? 'quota_exceeded' : 'run_failed',
        severity: quota ? 'warning' : 'critical',
        reason,
        ...(text(detail.phase) ? { phase: text(detail.phase) } : {}),
        ...ids,
      },
    ];
  }

  if (event === 'rule.finished' && detail.status === 'FAILED') {
    return [
      {
        kind: 'run_failed',
        severity: 'critical',
        reason: text(detail.error) ?? 'Execução finalizada com falha',
        ...ids,
      },
    ];
  }

  return [];
}

/** Registra um sink opcional (por exemplo, um teste); devolve o unsubscribe. */
export function onAlert(sink: AlertSink): () => void {
  sinks.add(sink);
  return () => sinks.delete(sink);
}

export function emitAlert(alert: Alert): void {
  alertCounter.add(1, { kind: alert.kind, severity: alert.severity });
  localMetrics.increment('bothub_run_alerts_total', {
    kind: alert.kind,
    severity: alert.severity,
  });
  if (alert.kind === 'quota_exceeded') {
    quotaCounter.add(1, { reason: alert.reason });
    // Rótulo de baixa cardinalidade: a mensagem completa continua no alerta estruturado.
    localMetrics.increment('bothub_run_quota_pauses_total', {
      phase: alert.phase ?? 'engine',
    });
  }

  console.warn(JSON.stringify({ event: 'alert', ...alert }));
  trace.getActiveSpan()?.addEvent('alert', {
    kind: alert.kind,
    severity: alert.severity,
    reason: alert.reason,
  });

  for (const sink of sinks) {
    try {
      sink(alert);
    } catch (error) {
      console.error(
        JSON.stringify({
          event: 'alert.sink_error',
          error: error instanceof Error ? error.message : String(error),
        }),
      );
    }
  }
}

/** Chamado pela ponte `onEvent`: cria o span, a métrica e os alertas do evento. */
export function recordRunEvent(event: string, detail: EventDetail): void {
  const attributes: Attributes = {
    'bothub.event': event,
    ...(text(detail.ruleId) ? { 'bothub.rule_id': text(detail.ruleId) } : {}),
    ...(text(detail.runId) ? { 'bothub.run_id': text(detail.runId) } : {}),
    ...(text(detail.botId) ? { 'bothub.bot_id': text(detail.botId) } : {}),
    ...(text(detail.trigger) ? { 'bothub.trigger': text(detail.trigger) } : {}),
    ...(text(detail.status) ? { 'bothub.status': text(detail.status) } : {}),
    ...(text(detail.reason) ? { 'bothub.reason': text(detail.reason) } : {}),
  };

  tracer.startActiveSpan(`engine.${event}`, { attributes }, (span) => {
    span.addEvent(event, attributes);
    if (event === 'rule.failed' || (event === 'rule.finished' && detail.status === 'FAILED')) {
      span.setStatus({
        code: SpanStatusCode.ERROR,
        message: text(detail.error) ?? 'Execução falhou',
      });
    }
    try {
      for (const alert of classifyAlerts(event, detail)) {
        if (event === 'rule.failed' && alert.runId) {
          failedRuns.add(alert.runId);
          if (failedRuns.size > MAX_FAILED_RUNS) {
            const oldest = failedRuns.values().next().value;
            if (oldest) failedRuns.delete(oldest);
          }
        }
        if (event === 'rule.finished' && alert.runId && failedRuns.has(alert.runId)) {
          failedRuns.delete(alert.runId);
          continue;
        }
        emitAlert(alert);
      }
    } finally {
      span.end();
    }
  });

  eventCounter.add(1, {
    event,
    ...(text(detail.status) ? { status: text(detail.status) } : {}),
  });
  localMetrics.increment('bothub_run_events_total', {
    event,
    ...(text(detail.status) ? { status: text(detail.status) } : {}),
  });
}

export interface HttpRequestTelemetry {
  method: string;
  /** Template da rota (`/api/v1/bots/:id`), nunca a URL com query string. */
  route: string;
  status: number;
  durationMs: number;
  /** Tupla de `process.hrtime()`, aceita como `TimeInput` pelo OpenTelemetry. */
  startedAt?: [number, number];
  requestId?: string;
}

/** Span e métricas HTTP; o tempo de início veio do hook `onRequest`. */
export function recordHttpRequest(input: HttpRequestTelemetry): void {
  const attributes: Attributes = {
    'http.request.method': input.method,
    'http.route': input.route,
    'http.response.status_code': input.status,
    ...(input.requestId ? { 'bothub.request_id': input.requestId } : {}),
  };

  const span = tracer.startSpan(`http ${input.method} ${input.route}`, {
    attributes,
    ...(input.startedAt !== undefined ? { startTime: input.startedAt } : {}),
  });
  if (input.status >= 500) {
    span.setStatus({ code: SpanStatusCode.ERROR, message: `HTTP ${input.status}` });
  } else {
    span.setStatus({ code: SpanStatusCode.OK });
  }
  span.end();

  httpRequestCounter.add(1, attributes);
  httpDurationHistogram.record(input.durationMs, attributes);
}
