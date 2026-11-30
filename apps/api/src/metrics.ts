export type MetricLabels = Record<string, string | number | boolean | undefined>;

type MetricDefinition =
  | { type: 'counter'; help: string }
  | { type: 'histogram'; help: string; buckets: readonly number[] };

interface CounterEntry {
  labels: Record<string, string>;
  value: number;
}

interface HistogramEntry {
  labels: Record<string, string>;
  buckets: number[];
  sum: number;
  count: number;
}

const HISTOGRAM_BUCKETS = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000] as const;

/** Definições explícitas evitam séries arbitrárias e documentam o HELP/TYPE do scrape. */
const definitions: Record<string, MetricDefinition> = {
  bothub_http_requests_total: {
    type: 'counter',
    help: 'Requisições HTTP atendidas pela API.',
  },
  bothub_http_request_duration_ms: {
    type: 'histogram',
    help: 'Duração das requisições HTTP em milissegundos.',
    buckets: HISTOGRAM_BUCKETS,
  },
  bothub_run_events_total: {
    type: 'counter',
    help: 'Eventos do ciclo de vida das execuções do motor.',
  },
  bothub_run_alerts_total: {
    type: 'counter',
    help: 'Alertas de falha e de cota emitidos pelo motor.',
  },
  bothub_run_quota_pauses_total: {
    type: 'counter',
    help: 'Execuções ignoradas por pausa da cota diária.',
  },
};

function normalizeLabels(labels: MetricLabels): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(labels)) {
    if (value === undefined || value === null) continue;
    result[key] = String(value);
  }
  return result;
}

function entryKey(name: string, labels: Record<string, string>): string {
  const sorted = Object.keys(labels)
    .sort()
    .map((key) => [key, labels[key]]);
  return `${name}|${JSON.stringify(sorted)}`;
}

function escapeLabel(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
}

function labelText(labels: Record<string, string>): string {
  const entries = Object.keys(labels)
    .sort()
    .map((key) => `${key}="${escapeLabel(labels[key] ?? '')}"`);
  return entries.length ? `{${entries.join(',')}}` : '';
}

/**
 * Registry mínimo em memória. Ele complementa (não substitui) os instrumentos
 * do OpenTelemetry: permite scrape local sem exigir um coletor OTLP.
 */
export class MetricsRegistry {
  private readonly counters = new Map<string, CounterEntry>();
  private readonly histograms = new Map<string, HistogramEntry>();

  increment(name: string, labels: MetricLabels = {}, value = 1): void {
    const definition = definitions[name];
    if (!definition || definition.type !== 'counter' || value <= 0) return;
    const normalized = normalizeLabels(labels);
    const key = entryKey(name, normalized);
    const entry = this.counters.get(key);
    if (entry) entry.value += value;
    else this.counters.set(key, { labels: normalized, value });
  }

  observe(name: string, labels: MetricLabels = {}, value: number): void {
    const definition = definitions[name];
    if (!definition || definition.type !== 'histogram' || !Number.isFinite(value)) return;
    const normalized = normalizeLabels(labels);
    const key = entryKey(name, normalized);
    let entry = this.histograms.get(key);
    if (!entry) {
      entry = { labels: normalized, buckets: definition.buckets.map(() => 0), sum: 0, count: 0 };
      this.histograms.set(key, entry);
    }
    const histogram = entry;
    histogram.sum += value;
    histogram.count += 1;
    definition.buckets.forEach((boundary, index) => {
      if (value <= boundary) {
        histogram.buckets[index] = (histogram.buckets[index] ?? 0) + 1;
      }
    });
  }

  reset(): void {
    this.counters.clear();
    this.histograms.clear();
  }

  render(): string {
    const lines: string[] = [];

    for (const name of Object.keys(definitions).sort()) {
      const definition = definitions[name]!;
      lines.push(`# HELP ${name} ${definition.help}`, `# TYPE ${name} ${definition.type}`);

      if (definition.type === 'counter') {
        const entries = [...this.counters.values()]
          .filter((entry) => entryKey(name, entry.labels).startsWith(`${name}|`))
          .sort((a, b) => labelText(a.labels).localeCompare(labelText(b.labels)));
        for (const entry of entries) {
          lines.push(`${name}${labelText(entry.labels)} ${entry.value}`);
        }
        continue;
      }

      const entries = [...this.histograms.values()]
        .filter((entry) => entryKey(name, entry.labels).startsWith(`${name}|`))
        .sort((a, b) => labelText(a.labels).localeCompare(labelText(b.labels)));
      for (const entry of entries) {
        definition.buckets.forEach((boundary, index) => {
          lines.push(
            `${name}_bucket${labelText({ ...entry.labels, le: String(boundary) })} ${entry.buckets[index]}`,
          );
        });
        lines.push(
          `${name}_bucket${labelText({ ...entry.labels, le: '+Inf' })} ${entry.count}`,
          `${name}_sum${labelText(entry.labels)} ${entry.sum}`,
          `${name}_count${labelText(entry.labels)} ${entry.count}`,
        );
      }
    }

    return `${lines.join('\n')}\n`;
  }
}

export const metrics = new MetricsRegistry();

/** Facilita testes isolados sem afetar o singleton usado pela aplicação. */
export function resetMetrics(): void {
  metrics.reset();
}
