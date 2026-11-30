import { randomUUID } from 'node:crypto';
import { emptyStats, type RepositoryBundle } from '@bothub/core';
import type { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const databaseUrl = process.env.DATABASE_URL;
/** Teste opt-in: nunca toca um banco não explicitamente informado. */
const enabled = process.env.RUN_INTEGRATION_TESTS === '1' && Boolean(databaseUrl);

describe.skipIf(!enabled)('Prisma (integração local)', () => {
  let prisma: PrismaClient;
  let repositories: RepositoryBundle;
  const suffix = randomUUID().replace(/-/g, '').slice(0, 12);
  const email = `itest-${suffix}@local.dev`;
  const scopeKey = `itest:${suffix}:fp`;

  beforeAll(async () => {
    const { PrismaClient: Client } = await import('@prisma/client');
    const { createRepositories } = await import('../src/repositories');
    prisma = new Client({ datasources: { db: { url: databaseUrl! } } });
    repositories = createRepositories(prisma);
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.user.deleteMany({ where: { email: { startsWith: 'itest-' } } });
    await prisma.item.deleteMany({ where: { scopeKey: { startsWith: 'itest:' } } });
    await prisma.$disconnect();
  });

  it('desfaz todas as escritas quando a transação lança', async () => {
    await expect(
      repositories.transaction!(async (tx) => {
        await tx.users.findOrCreate(email, 'Rollback');
        throw new Error('falha proposital');
      }),
    ).rejects.toThrow('falha proposital');
    expect(await prisma.user.findUnique({ where: { email } })).toBeNull();
  });

  it('persiste dono canônico do destino e item escopado', async () => {
    const user = await repositories.users.findOrCreate(email, 'Dono');
    const bot = await repositories.bots.create({
      id: `itest_bot_${suffix}`,
      userId: user.id,
      name: 'Bot de teste',
    });
    const target = await repositories.targets.create({
      id: `itest_target_${suffix}`,
      botId: bot.id,
      kind: 'M3U8',
      name: 'Playlist',
      config: { fileName: 'playlist.m3u8' },
    });
    const row = await prisma.target.findUniqueOrThrow({ where: { id: target.id } });
    expect(row.ownerUserId).toBe(user.id);
    expect((row.config as { ownerUserId?: string }).ownerUserId).toBe(user.id);

    const item = await repositories.items.upsert({
      scopeKey,
      fingerprint: `fp-${suffix}`,
      provider: 'YOUTUBE',
      type: 'VIDEO',
      title: 'Vídeo',
      url: `https://www.youtube.com/watch?v=${suffix}`,
      payload: {},
    });
    expect((await repositories.items.findByScope!(scopeKey))?.id).toBe(item.id);
  });

  it('protege transições de Run e publica a outbox uma única vez', async () => {
    const user = await repositories.users.findOrCreate(email, 'Dono');
    const bot = await repositories.bots.create({
      id: `itest_bot_run_${suffix}`,
      userId: user.id,
      name: 'Bot de runs',
    });
    const created = await repositories.runs.create({
      id: `itest_run_${suffix}`,
      botId: bot.id,
      trigger: 'MANUAL',
    });
    expect(created.queuedAt).toBeInstanceOf(Date);
    expect(created.startedAt).toBeNull();

    // finish fora de RUNNING não altera o estado registrado.
    expect((await repositories.runs.finish(created.id, 'SUCCEEDED', emptyStats())).status).toBe(
      'QUEUED',
    );
    expect((await repositories.runs.start(created.id)).status).toBe('RUNNING');
    expect((await repositories.runs.finish(created.id, 'SUCCEEDED', emptyStats())).status).toBe(
      'SUCCEEDED',
    );
    expect((await repositories.runs.finish(created.id, 'FAILED', emptyStats())).status).toBe(
      'SUCCEEDED',
    );

    const pending = await repositories.outbox!.createPending({
      id: `itest_outbox_${suffix}`,
      runId: created.id,
      ruleId: `itest_rule_${suffix}`,
      trigger: 'MANUAL',
    });
    expect(await repositories.outbox!.claim(pending.id)).toBe(true);
    expect(await repositories.outbox!.claim(pending.id)).toBe(false);
    await repositories.outbox!.markPublished(pending.id);
    expect((await prisma.runOutbox.findUniqueOrThrow({ where: { id: pending.id } })).status).toBe(
      'PUBLISHED',
    );
  });

  it('reserva occurrence uma única vez com PostgreSQL real', async () => {
    const user = await repositories.users.findOrCreate(email, 'Dono');
    const bot = await repositories.bots.create({
      id: `itest_bot_occ_${suffix}`,
      userId: user.id,
      name: 'Bot de occurrences',
    });
    const target = await repositories.targets.create({
      id: `itest_target_occ_${suffix}`,
      botId: bot.id,
      kind: 'XSPF',
      name: 'Arquivo',
      config: { fileName: 'test.xspf' },
    });
    const item = await repositories.items.upsert({
      scopeKey: `${scopeKey}:occ`,
      fingerprint: `fp-${suffix}-occ`,
      provider: 'YOUTUBE',
      type: 'VIDEO',
      title: 'Vídeo',
      url: `https://www.youtube.com/watch?v=${suffix}occ`,
      payload: {},
    });

    const [first, second] = await Promise.all([
      repositories.occurrences.reserve!(item.id, target.id),
      repositories.occurrences.reserve!(item.id, target.id),
    ]);
    expect([first.acquired, second.acquired].filter(Boolean)).toHaveLength(1);

    await repositories.occurrences.complete!({
      itemId: item.id,
      targetId: target.id,
      status: 'ADDED',
      externalId: 'ext-local',
    });
    const pending = await repositories.occurrences.listPending?.(200);
    expect(pending?.some((entry) => entry.itemId === item.id)).toBe(false);
    expect(await repositories.occurrences.exists(item.id, target.id)).toBe(true);
  });
});
