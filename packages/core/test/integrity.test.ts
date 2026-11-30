import type { CanonicalItem, TargetKind } from '@bothub/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TargetAdapter } from '../src/adapters';
import {
  BotService,
  ForbiddenError,
  MemoryLockStore,
  MemoryQuotaBudget,
  RunService,
  asDiscoveryProvider,
  emptyStats,
  parseRuleInput,
  reconcilePendingOccurrences,
  runRule,
  splitRuleInput,
  type EngineDeps,
} from '../src';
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
  };
}

function adapter(
  kind: TargetKind,
  add: TargetAdapter['add'],
  check?: TargetAdapter['check'],
): TargetAdapter {
  return { kind, add, ...(check ? { check } : {}) };
}

async function setup() {
  const repositories = createInMemoryRepositories();
  const bot = await repositories.bots.create({ userId: 'usr_1', name: 'Bot' });
  const parsed = parseRuleInput({
    type: 'youtube.search',
    trigger: { type: 'CRON', cron: '0 9 * * 5' },
    params: { query: 'synthwave', maxResults: 10 },
  });
  const { type, trigger, config } = splitRuleInput(parsed);
  const rule = await repositories.rules.create({ botId: bot.id, type, trigger, config });
  return { repositories, bot, rule };
}

function baseDeps(repositories: RepositoryBundle, items: CanonicalItem[]): EngineDeps {
  return {
    repositories,
    providers: {
      'youtube.search': asDiscoveryProvider({
        id: 'YOUTUBE' as const,
        async discover() {
          return items;
        },
      }),
    },
    locks: new MemoryLockStore(),
    quota: new MemoryQuotaBudget(),
    lockTtlMs: 5_000,
    adapters: {},
  };
}

describe('integridade e concorrência', () => {
  let repositories: RepositoryBundle;

  beforeEach(() => {
    repositories = createInMemoryRepositories();
  });

  it('aplica a máquina de estados do Run e bloqueia transições inválidas', async () => {
    const created = await repositories.runs.create({ botId: 'bot-1', ruleId: 'rule-1' });
    expect(created).toMatchObject({
      status: 'QUEUED',
      queuedAt: expect.any(Date),
      startedAt: null,
      finishedAt: null,
    });

    const started = await repositories.runs.start(created.id);
    expect(started).toMatchObject({ status: 'RUNNING', startedAt: expect.any(Date) });
    const finished = await repositories.runs.finish(created.id, 'SUCCEEDED', emptyStats());
    expect(finished).toMatchObject({ status: 'SUCCEEDED', finishedAt: expect.any(Date) });

    await expect(repositories.runs.start(created.id)).rejects.toThrow(/transição inválida/i);
    await expect(repositories.runs.finish(created.id, 'FAILED', emptyStats())).rejects.toThrow(
      /transição inválida/i,
    );

    const skipped = await repositories.runs.create({ botId: 'bot-1', ruleId: 'rule-1' });
    expect(await repositories.runs.skip!(skipped.id, 'LOCKED', 'Regra já em execução')).toMatchObject({
      status: 'LOCKED',
      error: 'Regra já em execução',
    });
    // LOCKED é reentrável: um retry permitido volta a RUNNING e limpa o erro.
    expect(await repositories.runs.start(skipped.id)).toMatchObject({
      status: 'RUNNING',
      error: null,
    });
  });

  it('reserva occurrence antes do efeito externo e não duplica em execuções concorrentes', async () => {
    const { repositories: repos, rule } = await setup();
    const target = await repos.targets.create({
      botId: rule.botId,
      kind: 'M3U8',
      name: 'Playlist',
      config: { fileName: 'playlist.m3u8' },
    });
    let adapterCalls = 0;
    const targetAdapter = adapter('M3U8', async () => {
      adapterCalls += 1;
      await new Promise((resolve) => setImmediate(resolve));
      return { status: 'ADDED', externalId: 'ext-1' };
    });

    const input = item('race');
    const base = baseDeps(repos, [input]);
    const [first, second] = await Promise.all([
      runRule(
        { ruleId: rule.id, trigger: 'MANUAL' },
        { ...base, locks: new MemoryLockStore(), adapters: { M3U8: targetAdapter } },
      ),
      runRule(
        { ruleId: rule.id, trigger: 'MANUAL' },
        { ...base, locks: new MemoryLockStore(), adapters: { M3U8: targetAdapter } },
      ),
    ]);

    expect(adapterCalls).toBe(1);
    expect([first.stats?.added, second.stats?.added].filter((value) => value === 1)).toHaveLength(1);
    expect([first.stats?.skipped, second.stats?.skipped].filter((value) => value === 1)).toHaveLength(
      1,
    );

    const stored = await repos.items.findByScope!('usr_1:fp-race');
    expect(stored).not.toBeNull();
    expect(await repos.occurrences.exists(stored!.id, target.id)).toBe(true);
    expect(await repos.occurrences.listPending!()).toHaveLength(0);
  });

  it('renova a trava durante execuções longas', async () => {
    const { repositories: repos, rule } = await setup();
    await repos.targets.create({
      botId: rule.botId,
      kind: 'M3U8',
      name: 'Playlist',
      config: { fileName: 'playlist.m3u8' },
    });
    const locks = new MemoryLockStore();
    const extend = vi.spyOn(locks, 'extend');

    await runRule(
      { ruleId: rule.id },
      {
        ...baseDeps(repos, [item('long')]),
        locks,
        lockRenewIntervalMs: 5,
        adapters: {
          M3U8: adapter('M3U8', async () => {
            await new Promise((resolve) => setTimeout(resolve, 35));
            return { status: 'ADDED' };
          }),
        },
      },
    );

    expect(extend.mock.calls.length).toBeGreaterThan(0);
  });

  it('reconcilia PENDING sem reenviar efeitos indeterminados', async () => {
    const { repositories: repos, rule } = await setup();
    const kinds = ['M3U8', 'XSPF', 'RSS_FEED'] as const;
    const targets = [];
    for (const kind of kinds) {
      targets.push(
        await repos.targets.create({
          botId: rule.botId,
          kind,
          name: kind,
          config: { fileName: `test.${kind.toLowerCase()}` },
        }),
      );
    }
    const stored = await repos.items.upsert({
      scopeKey: 'usr_1:fp-reconcile',
      fingerprint: 'fp-reconcile',
      provider: 'YOUTUBE',
      type: 'VIDEO',
      title: 'Vídeo',
      url: 'https://www.youtube.com/watch?v=reconcile',
      payload: {},
    });
    for (const target of targets) {
      await repos.occurrences.record({
        itemId: stored.id,
        targetId: target.id,
        status: 'PENDING',
        message: 'Reservada; aguardando efeito externo',
      });
    }

    const result = await reconcilePendingOccurrences({
      repositories: repos,
      adapters: {
        M3U8: adapter('M3U8', async () => ({ status: 'ADDED' }), async () => true),
        XSPF: adapter('XSPF', async () => ({ status: 'ADDED' }), async () => false),
        // RSS_FEED sem `check`: reconciliação conservadora, sem reenvio.
        RSS_FEED: adapter('RSS_FEED', async () => ({ status: 'ADDED' })),
      },
      now: () => new Date(Date.now() + 120_000),
    });

    expect(result).toMatchObject({ inspected: 3, confirmed: 1, failed: 2, skipped: 0 });
    expect(await repos.occurrences.listPending!()).toHaveLength(0);
  });

  it('escopa itens por dono para impedir sobrescrita cross-tenant', async () => {
    const service = new RunService({
      runs: repositories.runs,
      items: repositories.items,
      occurrences: repositories.occurrences,
      rules: repositories.rules,
    });
    const input = {
      provider: 'YOUTUBE' as const,
      externalId: 'mesmo-id',
      type: 'VIDEO',
      title: 'Mesmo vídeo',
      url: 'https://www.youtube.com/watch?v=mesmo-id',
      payload: {},
    };

    const first = await service.addItem(input, 'user-a');
    const second = await service.addItem(input, 'user-b');

    expect(first.id).not.toBe(second.id);
    expect(first.scopeKey).toBe(`user-a:${first.fingerprint}`);
    expect(second.scopeKey).toBe(`user-b:${second.fingerprint}`);
    expect(await repositories.items.findByScope!(first.scopeKey)).toMatchObject({ id: first.id });
    expect(await repositories.items.findByScope!(second.scopeKey)).toMatchObject({ id: second.id });
  });

  it('faz rollback do clone inteiro quando o preset copia conta de outro dono', async () => {
    const service = new BotService({
      users: repositories.users,
      bots: repositories.bots,
      rules: repositories.rules,
      targets: repositories.targets,
      runs: repositories.runs,
      transaction: repositories.transaction,
    });

    await expect(
      service.clonePreset('user-1', {
        name: 'Clone inválido',
        rules: [
          {
            type: 'youtube.search',
            trigger: { type: 'CRON', cron: '0 9 * * 5' },
            params: { query: 'x', maxResults: 1 },
          },
        ],
        targets: [
          {
            kind: 'YOUTUBE_PLAYLIST',
            name: 'Playlist',
            config: { accountId: 'conta-de-outro', ownerUserId: 'outro-user' },
          },
        ],
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);

    expect(await repositories.bots.listByUser('user-1')).toHaveLength(0);
    expect(await repositories.rules.listAll()).toHaveLength(0);
  });
});
