import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { resetMetrics } from '../src/metrics';
import { recordRunEvent } from '../src/telemetry';

describe('observabilidade HTTP e métricas locais', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    resetMetrics();
    app = await buildApp({ logger: false, readinessProbes: {} });
  });

  afterEach(async () => {
    await app.close();
    resetMetrics();
  });

  it('expõe contador e histograma HTTP sem vazar a query string', async () => {
    const health = await app.inject({ method: 'GET', url: '/health?token=SEGREDO_OAUTH' });
    expect(health.statusCode).toBe(200);

    const response = await app.inject({ method: 'GET', url: '/metrics' });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('text/plain');
    expect(response.body).toContain('# TYPE bothub_http_requests_total counter');
    expect(response.body).toContain(
      'bothub_http_requests_total{method="GET",route="/health",status="200"} 1',
    );
    expect(response.body).toContain(
      'bothub_http_request_duration_ms_count{method="GET",route="/health",status="200"} 1',
    );
    expect(response.body).toContain(
      'bothub_http_request_duration_ms_sum{method="GET",route="/health",status="200"}',
    );
    expect(response.body).not.toContain('SEGREDO_OAUTH');
    expect(response.body).not.toContain('token=');
  });

  it('espelha eventos do motor no scrape local', async () => {
    recordRunEvent('rule.finished', { status: 'SUCCEEDED', ruleId: 'rule-1' });

    const response = await app.inject({ method: 'GET', url: '/metrics' });
    expect(response.body).toContain(
      'bothub_run_events_total{event="rule.finished",status="SUCCEEDED"} 1',
    );
  });

  it('limitou o rótulo de pausa por cota a baixa cardinalidade', async () => {
    recordRunEvent('rule.skipped', {
      ruleId: 'rule-1',
      reason: 'QUOTA_PAUSED',
      error: 'postgres://bot:SENHA@db.interna/bothub',
    });

    const response = await app.inject({ method: 'GET', url: '/metrics' });
    expect(response.body).toContain('bothub_run_alerts_total{kind="quota_exceeded",severity="warning"} 1');
    expect(response.body).toContain('bothub_run_quota_pauses_total{phase="engine"} 1');
    expect(response.body).not.toContain('SENHA');
    expect(response.body).not.toContain('db.interna');
  });
});
