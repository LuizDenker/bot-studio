import { describe, expect, it } from 'vitest';
import { BotService, ForbiddenError, RunService, emptyStats } from '../src';
import { createInMemoryRepositories } from './in-memory';

const synthwaveRule = {
  type: 'youtube.search',
  trigger: { type: 'CRON', cron: '0 9 * * 5', tz: 'America/Sao_Paulo' },
  params: { query: 'synthwave new release', maxResults: 25 },
};

const podcastRule = {
  type: 'podcast.watch',
  trigger: { type: 'CRON', cron: '*/30 * * * *' },
  params: { feedUrl: 'https://example.com/feeds/tech.xml' },
};

describe('BotService', () => {
  it('cria bot, normaliza o nome e adiciona uma regra válida', async () => {
    const deps = createInMemoryRepositories();
    const service = new BotService(deps);
    const user = await deps.users.findOrCreate('ana@example.com', 'Ana');

    const bot = await service.createForUser('ana@example.com', { name: ' Synthwave Semanal ' });
    const rule = await service.addRule(user.id, bot.id, synthwaveRule);

    expect(bot.name).toBe('Synthwave Semanal');
    expect(bot.timezone).toBe('America/Sao_Paulo');
    expect(rule.type).toBe('youtube.search');
    expect(rule.config).toMatchObject({ query: 'synthwave new release', maxResults: 25 });
  });

  it('impede que outro usuário altere o bot', async () => {
    const deps = createInMemoryRepositories();
    const service = new BotService(deps);
    const owner = await deps.users.findOrCreate('dono@example.com', 'Dono');
    const bot = await service.createForUser('dono@example.com', { name: 'Bot do Dono' });

    await expect(service.addRule(owner.id, bot.id, podcastRule)).resolves.toBeDefined();
    await expect(service.addRule('outro-usuario', bot.id, podcastRule)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });

  it('clona um preset com regras e destinos', async () => {
    const deps = createInMemoryRepositories();
    const service = new BotService(deps);
    const user = await deps.users.findOrCreate('bob@example.com', 'Bob');

    const bot = await service.clonePreset(user.id, {
      name: 'Podcast Tech Diário',
      description: 'Episódios novos de tecnologia',
      rules: [podcastRule],
      targets: [{ kind: 'RSS_FEED', name: 'Feed RSS', config: { slug: 'podcast-tech' } }],
    });

    expect(await deps.rules.listByBot(bot.id)).toHaveLength(1);
    const targets = await deps.targets.listByBot(bot.id);
    expect(targets).toHaveLength(1);
    expect(targets[0]?.config).toMatchObject({ ownerUserId: user.id });
    expect((await service.listRuns(user.id, bot.id))).toEqual([]);
  });
});

describe('RunService', () => {
  it('reaproveita item pelo fingerprint e não duplica occurrence', async () => {
    const deps = createInMemoryRepositories();
    const service = new RunService(deps);
    const bot = await deps.bots.create({ userId: 'usr_1', name: 'Bot' });
    const target = await deps.targets.create({
      botId: bot.id,
      kind: 'YOUTUBE_PLAYLIST',
      name: 'Playlist',
      config: { playlistId: 'PL123' },
    });

    const run = await service.start(bot.id, undefined, 'MANUAL');
    expect(run.status).toBe('QUEUED');
    // O motor faz a transição QUEUED → RUNNING antes de persistir efeitos.
    await deps.runs.start(run.id);
    const input = {
      provider: 'YOUTUBE' as const,
      externalId: 'dQw4w9WgXcQ',
      type: 'VIDEO' as const,
      title: 'Vídeo de teste',
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    };

    const first = await service.addItem(input);
    const second = await service.addItem(input);
    expect(second.id).toBe(first.id);

    await service.mark(first.id, target.id, { status: 'ADDED', externalId: 'item-1' });
    expect(await service.alreadyAdded(first.id, target.id)).toBe(true);

    const finished = await service.finish(run.id, 'SUCCEEDED', { ...emptyStats(), added: 1 });
    expect(finished.status).toBe('SUCCEEDED');
    expect(finished.stats.added).toBe(1);
  });
});
