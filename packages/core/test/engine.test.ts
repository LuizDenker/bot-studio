import type { CanonicalItem, TargetKind } from '@bothub/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  MemoryLockStore,
  MemoryQuotaBudget,
  asDiscoveryProvider,
  parseRuleInput,
  runRule,
  splitRuleInput,
  type DiscoveryProvider,
  type EngineDeps,
} from '../src';
import type { TargetAdapter } from '../src/adapters';
import type { RepositoryBundle } from '../src/repositories';
import { createInMemoryRepositories } from './in-memory';

function item(id: string): CanonicalItem {
  return {
    fingerprint: `fp-${id}`,
    provider: 'YOUTUBE',
    externalId: id,
    type: 'VIDEO',
    title: `Vídeo ${id}`,
    url: `https://www.youtube.com/watch?v=${id}`,
    durationSec: 180,
    publishedAt: new Date('2026-11-25T10:00:00Z'),
  };
}

function fakeProvider(items: CanonicalItem[]): DiscoveryProvider {
  return asDiscoveryProvider({
    id: 'YOUTUBE' as const,
    async discover(_params, context) {
      await context?.onQuota?.(100);
      await context?.onQuota?.(1);
      return items;
    },
  });
}

function adapter(
  kind: TargetKind,
  add: TargetAdapter['add'],
  quotaCost?: number,
): TargetAdapter {
  return { kind, quotaCost, add };
}

describe('runRule', () => {
  let repos: RepositoryBundle;
  let ruleId: string;
  let botId: string;
  let targetId: string;

  beforeEach(async () => {
    repos = createInMemoryRepositories();
    const bot = await repos.bots.create({ userId: 'usr_1', name: 'Bot' });
    botId = bot.id;
    const parsed = parseRuleInput({
      type: 'youtube.search',
      trigger: { type: 'CRON', cron: '0 9 * * 5' },
      params: { query: 'synthwave', maxResults: 10 },
    });
    const { type, trigger, config } = splitRuleInput(parsed);
    const rule = await repos.rules.create({ botId, type, trigger, config });
    ruleId = rule.id;
    const target = await repos.targets.create({
      botId,
      kind: 'M3U8',
      name: 'Playlist',
      config: { fileName: 'playlist.m3u8' },
    });
    targetId = target.id;
  });

  function deps(overrides: Partial<EngineDeps> = {}): EngineDeps {
    return {
      repositories: repos,
      providers: { 'youtube.search': fakeProvider([item('a'), item('b'), item('a')]) },
      adapters: {
        M3U8: adapter('M3U8', async (entry) => ({ status: 'ADDED', externalId: entry.externalId })),
      },
      locks: new MemoryLockStore(),
      quota: new MemoryQuotaBudget(),
      ...overrides,
    };
  }

  it('executa uma regra manual, deduplica e persiste Run, itens e occurrences', async () => {
    const result = await runRule({ ruleId, trigger: 'MANUAL' }, deps());
    const run = await repos.runs.listByBot(botId);

    expect(result.status).toBe('SUCCEEDED');
    expect(result.stats).toMatchObject({ found: 2, added: 2, skipped: 0, failed: 0, quotaUsed: 101 });
    expect(run).toHaveLength(1);
    expect(run[0]).toMatchObject({ status: 'SUCCEEDED', trigger: 'MANUAL', ruleId });
    expect(run[0]?.finishedAt).toBeInstanceOf(Date);
    expect((await repos.items.findByFingerprint('fp-a'))?.title).toBe('Vídeo a');
    expect(result.stats?.added).toBe(2);

    const firstItem = await repos.items.findByFingerprint('fp-a');
    const secondItem = await repos.items.findByFingerprint('fp-b');
    expect(firstItem?.id).toBeDefined();
    expect(secondItem?.id).toBeDefined();
    expect(await repos.occurrences.exists(firstItem!.id, targetId)).toBe(true);
    expect(await repos.occurrences.exists(secondItem!.id, targetId)).toBe(true);
    const rule = await repos.rules.findById(ruleId);
    expect(rule?.lastRunAt).toBeInstanceOf(Date);
  });

  it('emite a timeline em ordem, com runId e botId em cada evento', async () => {
    const run = await repos.runs.create({ botId, ruleId, trigger: 'MANUAL' });
    const seen: string[] = [];

    const result = await runRule(
      { ruleId, runId: run.id, trigger: 'MANUAL' },
      deps({
        onEvent: async (event, detail, options) => {
          seen.push(event);
          // O motor já persiste o evento final na transação; `persist: false`
          // evita duplicá-lo quando o observador também é writer.
          if (options?.persist === false) return;
          await repos.events.create({
            botId,
            runId: typeof detail.runId === 'string' ? detail.runId : null,
            ruleId: typeof detail.ruleId === 'string' ? detail.ruleId : null,
            kind: event,
            tone: 'info',
            message: event,
            details: detail,
          });
        },
      }),
    );

    expect(result.status).toBe('SUCCEEDED');
    expect(seen).toEqual([
      'rule.started',
      'rule.discovered',
      'rule.persisted',
      'rule.target',
      'rule.finished',
    ]);
    const stored = await repos.events.listByRun(run.id);
    expect(stored.map((event) => event.kind)).toEqual(seen);
    expect(stored.every((event) => event.botId === botId && event.ruleId === ruleId)).toBe(true);
  });

  it('não duplica occurrences ao rodar novamente', async () => {
    const engine = deps();
    const first = await runRule({ ruleId }, engine);
    const second = await runRule({ ruleId }, engine);

    expect(first.stats?.added).toBe(2);
    expect(second.status).toBe('SUCCEEDED');
    expect(second.stats).toMatchObject({ found: 2, added: 0, skipped: 2, failed: 0 });
    expect(await repos.runs.listByBot(botId)).toHaveLength(2);
    const itemA = await repos.items.findByFingerprint('fp-a');
    expect(await repos.occurrences.exists(itemA!.id, targetId)).toBe(true);
  });

  it('respeita a trava distribuída por ruleId', async () => {
    const locks = new MemoryLockStore();
    const lock = await locks.acquire(`rule:${ruleId}`, 60_000);
    expect(lock).not.toBeNull();

    const result = await runRule({ ruleId }, deps({ locks }));

    expect(result).toMatchObject({ skipped: 'LOCKED' });
    // Contenção agora é observável: um Run LOCKED é persistido para a timeline.
    expect(await repos.runs.listByBot(botId)).toMatchObject([
      { status: 'LOCKED', error: 'Regra já em execução' },
    ]);
  });

  it('finaliza como FAILED quando a regra salva é inválida (sem retry)', async () => {
    const row = await repos.rules.findById(ruleId);
    if (!row) throw new Error('regra não encontrada');
    // Config inválida gravada diretamente para simular dados antigos/corrompidos.
    await repos.rules.create({ botId, type: 'youtube.search', trigger: row.trigger, config: {}, id: 'regra-invalida' });

    const result = await runRule({ ruleId: 'regra-invalida' }, deps());
    const runs = await repos.runs.listByBot(botId);

    expect(result.status).toBe('FAILED');
    expect(runs[0]?.error).toContain('Regra inválida');
  });

  it('para no orçamento diário e pausa até o reset', async () => {
    const quota = new MemoryQuotaBudget(50);
    const engine = deps({ quota });
    const result = await runRule({ ruleId }, engine);

    expect(result.status).toBe('FAILED');
    expect(result.stats?.quotaUsed).toBe(0);
    expect(await quota.isPaused()).toBeInstanceOf(Date);
    expect(await runRule({ ruleId }, engine)).toMatchObject({ skipped: 'QUOTA_PAUSED' });
  });

  it('cobra 50 unidades por item em destinos do YouTube', async () => {
    const quota = new MemoryQuotaBudget();
    await runRule(
      { ruleId },
      deps({
        quota,
        adapters: {
          YOUTUBE_PLAYLIST: adapter('YOUTUBE_PLAYLIST', async () => ({ status: 'ADDED' }), 50),
        },
        repositories: {
          ...repos,
          targets: {
            ...repos.targets,
            async listByBot() {
              return [
                {
                  id: 'target-yt',
                  botId,
                  ownerUserId: 'user-1',
                  kind: 'YOUTUBE_PLAYLIST' as const,
                  name: 'Playlist',
                  config: { title: 'Teste' },
                  accountId: null,
                  createdAt: new Date(),
                },
              ];
            },
          },
        },
      }),
    );

    expect((await quota.usage()).used).toBe(101 + 100);
  });

  it('marca RUNNING e relança erro transitório para o retry do BullMQ', async () => {
    const statuses: string[] = [];
    const runsRepo = repos.runs;
    const runs = {
      ...repos.runs,
      async start(id: string) {
        statuses.push('RUNNING');
        return runsRepo.start(id);
      },
      async finish(
        id: string,
        status: 'SUCCEEDED' | 'PARTIAL' | 'FAILED',
        stats: Parameters<typeof runsRepo.finish>[2],
        error?: string | null,
      ) {
        statuses.push(status);
        return runsRepo.finish(id, status, stats, error);
      },
    };
    const repositories: RepositoryBundle = { ...repos, runs };
    // A finalização roda dentro de `transaction`; sem este override o bundle
    // original bypassaria o repositório instrumentado.
    repositories.transaction = async (fn) => fn(repositories);

    await expect(
      runRule(
        { ruleId },
        deps({
          repositories,
          providers: {
            'youtube.search': asDiscoveryProvider({
              id: 'YOUTUBE' as const,
              async discover() {
                throw new Error('upstream 503');
              },
            }),
          },
        }),
      ),
    ).rejects.toThrow('upstream 503');

    expect(statuses).toEqual(['RUNNING', 'FAILED']);
    expect((await repos.runs.listByBot(botId))[0]?.error).toBe('descoberta: upstream 503');
  });

  it('marca PARTIAL e reserva occurrence PENDING quando um destino falha', async () => {
    let calls = 0;
    const result = await runRule(
      { ruleId },
      deps({
        adapters: {
          M3U8: adapter('M3U8', async (entry) => {
            calls += 1;
            if (calls === 1) throw new Error('falha temporária');
            return { status: 'ADDED', externalId: entry.externalId };
          }),
        },
      }),
    );

    expect(result.status).toBe('PARTIAL');
    expect(result.stats).toMatchObject({ found: 2, added: 1, skipped: 0, failed: 1 });
    const retry = await runRule(
      { ruleId },
      deps({
        adapters: {
          M3U8: adapter('M3U8', async (entry) => ({ status: 'ADDED', externalId: entry.externalId })),
        },
      }),
    );
    // A reserva PENDING não é reenviada: a reconciliação decide o desfecho.
    expect(retry.stats).toMatchObject({ added: 0, skipped: 2, failed: 0 });
  });
});
