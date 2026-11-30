import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  classifyAlerts,
  emitAlert,
  isTelemetryEnabled,
  onAlert,
  recordRunEvent,
  type Alert,
} from '../src/telemetry';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('telemetria e alertas do motor', () => {
  it('classifica falhas, pausa por cota e sucesso', () => {
    expect(
      classifyAlerts('rule.failed', {
        ruleId: 'rule-1',
        runId: 'run-1',
        error: 'rede indisponível',
        phase: 'discovery',
      }),
    ).toEqual([
      {
        kind: 'run_failed',
        severity: 'critical',
        reason: 'rede indisponível',
        phase: 'discovery',
        ruleId: 'rule-1',
        runId: 'run-1',
      },
    ]);

    expect(
      classifyAlerts('rule.failed', {
        error: 'Quota exceeded for quota metric youtube.search',
      }),
    ).toMatchObject([{ kind: 'quota_exceeded', severity: 'warning' }]);

    expect(
      classifyAlerts('rule.skipped', { reason: 'QUOTA_PAUSED', ruleId: 'rule-1' }),
    ).toMatchObject([{ kind: 'quota_exceeded', severity: 'warning', ruleId: 'rule-1' }]);

    expect(classifyAlerts('rule.finished', { status: 'FAILED' })).toMatchObject([
      { kind: 'run_failed', severity: 'critical' },
    ]);
    expect(classifyAlerts('rule.finished', { status: 'SUCCEEDED' })).toEqual([]);
  });

  it('notifica sinks sem deixar que um consumidor quebre o despacho', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const received: Alert[] = [];
    const unsubscribe = onAlert((alert) => {
      received.push(alert);
      throw new Error('sink indisponível');
    });

    emitAlert({ kind: 'run_failed', severity: 'critical', reason: 'boom', runId: 'run-1' });
    expect(received).toHaveLength(1);
    expect(error).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledWith(
      JSON.stringify({ event: 'alert', kind: 'run_failed', severity: 'critical', reason: 'boom', runId: 'run-1' }),
    );

    unsubscribe();
    emitAlert({ kind: 'quota_exceeded', severity: 'warning', reason: 'cota' });
    expect(received).toHaveLength(1);
  });

  it('emite alerta ao registrar um evento do motor sem exigir SDK', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const received: Alert[] = [];
    const unsubscribe = onAlert((alert) => received.push(alert));

    recordRunEvent('rule.skipped', { ruleId: 'rule-1', reason: 'QUOTA_PAUSED' });

    expect(received).toMatchObject([
      { kind: 'quota_exceeded', severity: 'warning', ruleId: 'rule-1' },
    ]);
    unsubscribe();
  });

  it('não duplica o alerta quando failed e finished chegam para o mesmo run', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const received: Alert[] = [];
    const unsubscribe = onAlert((alert) => received.push(alert));

    recordRunEvent('rule.failed', { runId: 'run-dedupe', error: 'boom' });
    recordRunEvent('rule.finished', { runId: 'run-dedupe', status: 'FAILED' });

    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({ kind: 'run_failed', reason: 'boom' });
    unsubscribe();
  });

  it('só inicializa o SDK quando um exportador OTLP é configurado', () => {
    expect(isTelemetryEnabled({})).toBe(false);
    expect(isTelemetryEnabled({ OTEL_EXPORTER_OTLP_ENDPOINT: '' })).toBe(false);
    expect(isTelemetryEnabled({ OTEL_EXPORTER_OTLP_ENDPOINT: 'http://localhost:4318' })).toBe(true);
    expect(
      isTelemetryEnabled({
        OTEL_EXPORTER_OTLP_ENDPOINT: 'http://localhost:4318',
        OTEL_TRACES_EXPORTER: 'none',
        OTEL_METRICS_EXPORTER: 'none',
      }),
    ).toBe(false);
  });
});
