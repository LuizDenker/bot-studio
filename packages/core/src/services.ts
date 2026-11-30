import { randomBytes } from 'node:crypto';
import type { AddResult } from './adapters';
import { ForbiddenError, NotFoundError, ValidationError } from './errors';
import { itemFingerprint } from './fingerprint';
import type {
  BotPatch,
  BotRecord,
  ItemRecord,
  NewBot,
  NewItem,
  NewTarget,
  RuleRecord,
  RunRecord,
  SubscriptionRecord,
  TargetRecord,
} from './models';
import { parseRuleInput, splitRuleInput } from './rules';
import type {
  BotRepository,
  ItemRepository,
  OccurrenceRepository,
  RunRepository,
  RuleRepository,
  SubscriptionRepository,
  TargetRepository,
  UserRepository,
} from './repositories';
import type { RunStats, TargetKind, TriggerType } from '@bothub/shared';

export interface BotPreset {
  name: string;
  description?: string | null;
  timezone?: string;
  rules: unknown[];
  targets: Array<Omit<NewTarget, 'botId'>>;
}

export interface BotServiceDeps {
  users: UserRepository;
  bots: BotRepository;
  rules: RuleRepository;
  targets: TargetRepository;
  runs: RunRepository;
  /** Presente no Prisma e nos doubles: clonePreset falha inteiro se não houver transação. */
  transaction?: <T>(fn: (repositories: BotServiceDeps) => Promise<T>) => Promise<T>;
}

export class BotService {
  constructor(private readonly deps: BotServiceDeps) {}

  async createForUser(
    email: string,
    input: Omit<NewBot, 'userId'> & { ownerName?: string | null },
  ): Promise<BotRecord> {
    const name = input.name?.trim();
    if (!name) throw new ValidationError('Nome do bot é obrigatório');

    const user = await this.deps.users.findOrCreate(email, input.ownerName ?? null);
    return this.deps.bots.create({ ...input, name, userId: user.id });
  }

  async createForUserId(userId: string, input: Omit<NewBot, 'userId'>): Promise<BotRecord> {
    const name = input.name?.trim();
    if (!name) throw new ValidationError('Nome do bot é obrigatório');
    return this.deps.bots.create({ ...input, name, userId });
  }

  async ensureOwned(botId: string, userId: string): Promise<BotRecord> {
    const bot = await this.deps.bots.findById(botId);
    if (!bot) throw new NotFoundError('Bot não encontrado');
    if (bot.userId !== userId) throw new ForbiddenError('Bot não pertence ao usuário');
    return bot;
  }

  async update(userId: string, botId: string, patch: BotPatch): Promise<BotRecord> {
    await this.ensureOwned(botId, userId);
    return this.deps.bots.update(botId, patch);
  }

  async addRule(userId: string, botId: string, input: unknown): Promise<RuleRecord> {
    const bot = await this.ensureOwned(botId, userId);
    const parsed = parseRuleInput(input);
    const { type, trigger, config } = splitRuleInput(parsed);
    return this.deps.rules.create({ botId: bot.id, type, trigger, config });
  }

  async listRules(userId: string, botId: string): Promise<RuleRecord[]> {
    await this.ensureOwned(botId, userId);
    return this.deps.rules.listByBot(botId);
  }

  async addTarget(
    userId: string,
    botId: string,
    input: Omit<NewTarget, 'botId'>,
  ): Promise<TargetRecord> {
    const bot = await this.ensureOwned(botId, userId);
    const name = input.name?.trim();
    if (!name) throw new ValidationError('Nome do destino é obrigatório');
    // Dono gravado pelo servidor: o worker usa este valor para limitar contas OAuth.
    const config = { ...input.config, ownerUserId: userId };
    return this.deps.targets.create({ ...input, botId: bot.id, ownerUserId: userId, name, config });
  }

  async listTargets(userId: string, botId: string): Promise<TargetRecord[]> {
    await this.ensureOwned(botId, userId);
    return this.deps.targets.listByBot(botId);
  }

  async clonePreset(userId: string, preset: BotPreset): Promise<BotRecord> {
    const clone = async (deps: BotServiceDeps): Promise<BotRecord> => {
      const bot = await deps.bots.create({
        userId,
        name: preset.name,
        description: preset.description ?? null,
        timezone: preset.timezone ?? 'America/Sao_Paulo',
      });

      for (const entry of preset.rules) {
        // Presets do seed guardam `{ id, input }`; presets ad hoc usam o JSON direto.
        const rule =
          entry && typeof entry === 'object' && 'input' in entry
            ? (entry as { input: unknown }).input
            : entry;
        const parsed = parseRuleInput(rule);
        const { type, trigger, config } = splitRuleInput(parsed);
        await deps.rules.create({ botId: bot.id, type, trigger, config });
      }
      for (const target of preset.targets) {
        // IDs do catálogo pertencem ao seed; o clone precisa de IDs próprios.
        const config: Record<string, unknown> = { ...target.config, ownerUserId: userId };
        const accountId = target.accountId ?? (config.accountId as string | undefined);
        if (accountId && target.config.ownerUserId !== userId) {
          throw new ForbiddenError('Preset não pode copiar conta OAuth de outro usuário');
        }
        await deps.targets.create({
          botId: bot.id,
          kind: target.kind,
          name: target.name,
          config,
          ...(accountId ? { accountId } : {}),
          ownerUserId: userId,
        });
      }

      return bot;
    };

    return this.deps.transaction ? this.deps.transaction(clone) : clone(this.deps);
  }

  async listForUser(userId: string): Promise<BotRecord[]> {
    return this.deps.bots.listByUser(userId);
  }

  async getOwned(userId: string, botId: string): Promise<BotRecord> {
    return this.ensureOwned(botId, userId);
  }

  async updateBot(userId: string, botId: string, patch: BotPatch): Promise<BotRecord> {
    await this.ensureOwned(botId, userId);
    return this.deps.bots.update(botId, patch);
  }

  async deleteBot(userId: string, botId: string): Promise<void> {
    await this.ensureOwned(botId, userId);
    await this.deps.bots.delete(botId);
  }

  async updateRule(userId: string, ruleId: string, input: unknown): Promise<RuleRecord> {
    const rule = await this.deps.rules.findById(ruleId);
    if (!rule) throw new NotFoundError('Regra não encontrada');
    await this.ensureOwned(rule.botId, userId);
    const parsed = parseRuleInput(input);
    const { type, trigger, config } = splitRuleInput(parsed);
    return this.deps.rules.update(ruleId, { type, trigger, config });
  }

  async setRuleEnabled(userId: string, ruleId: string, enabled: boolean): Promise<RuleRecord> {
    const rule = await this.deps.rules.findById(ruleId);
    if (!rule) throw new NotFoundError('Regra não encontrada');
    await this.ensureOwned(rule.botId, userId);
    return this.deps.rules.update(ruleId, { enabled });
  }

  async removeRule(userId: string, ruleId: string): Promise<void> {
    const rule = await this.deps.rules.findById(ruleId);
    if (!rule) throw new NotFoundError('Regra não encontrada');
    await this.ensureOwned(rule.botId, userId);
    await this.deps.rules.delete(ruleId);
  }

  async removeTarget(userId: string, targetId: string): Promise<void> {
    const target = await this.deps.targets.findById(targetId);
    if (!target) throw new NotFoundError('Destino não encontrado');
    await this.ensureOwned(target.botId, userId);
    await this.deps.targets.delete(targetId);
  }

  async listRuns(userId: string, botId: string, limit = 50): Promise<RunRecord[]> {
    await this.ensureOwned(botId, userId);
    return this.deps.runs.listByBot(botId, limit);
  }
}

export interface SubscriptionServiceDeps {
  subscriptions: SubscriptionRepository;
  bots: BotRepository;
}

/** Emite e revoga tokens públicos que dão acesso às saídas de um bot. */
export class SubscriptionService {
  constructor(private readonly deps: SubscriptionServiceDeps) {}

  async issue(botId: string, format: TargetKind): Promise<SubscriptionRecord> {
    const bot = await this.deps.bots.findById(botId);
    if (!bot) throw new NotFoundError('Bot não encontrado');
    const token = randomBytes(24).toString('base64url');
    return this.deps.subscriptions.create({ botId, token, format });
  }

  async issueWithToken(botId: string, format: TargetKind, token: string): Promise<SubscriptionRecord> {
    const bot = await this.deps.bots.findById(botId);
    if (!bot) throw new NotFoundError('Bot não encontrado');
    return this.deps.subscriptions.create({ botId, token, format });
  }

  async listForUser(userId: string): Promise<SubscriptionRecord[]> {
    return this.deps.subscriptions.listByUser(userId);
  }

  async listForBot(botId: string): Promise<SubscriptionRecord[]> {
    return this.deps.subscriptions.listByBot(botId);
  }

  async findActive(token: string): Promise<SubscriptionRecord | null> {
    const subscription = await this.deps.subscriptions.findByToken(token);
    return subscription && !subscription.revoked ? subscription : null;
  }

  async revoke(id: string): Promise<SubscriptionRecord> {
    return this.deps.subscriptions.revoke(id);
  }
}

export interface RunServiceDeps {
  runs: RunRepository;
  items: ItemRepository;
  occurrences: OccurrenceRepository;
  rules: RuleRepository;
}

export const emptyStats = (): RunStats => ({
  found: 0,
  added: 0,
  skipped: 0,
  failed: 0,
  quotaUsed: 0,
});

export class RunService {
  constructor(private readonly deps: RunServiceDeps) {}

  async start(botId: string, ruleId?: string, trigger: TriggerType = 'MANUAL'): Promise<RunRecord> {
    return this.deps.runs.create({ botId, ruleId: ruleId ?? null, trigger });
  }

  async addItem(input: NewItem, ownerUserId?: string): Promise<ItemRecord> {
    const fingerprint =
      input.fingerprint ??
      itemFingerprint({
        provider: input.provider,
        externalId: input.externalId ?? undefined,
        url: input.url,
      });
    const scopeKey = ownerUserId ? `${ownerUserId}:${fingerprint}` : fingerprint;
    return this.deps.items.upsert({ ...input, fingerprint, scopeKey });
  }

  async alreadyAdded(itemId: string, targetId: string): Promise<boolean> {
    return this.deps.occurrences.exists(itemId, targetId);
  }

  async mark(itemId: string, targetId: string, result: AddResult): Promise<void> {
    await this.deps.occurrences.record({
      itemId,
      targetId,
      status: result.status,
      externalId: result.externalId ?? null,
      message: result.message ?? null,
    });
  }

  async finish(
    runId: string,
    status: 'SUCCEEDED' | 'PARTIAL' | 'FAILED',
    stats: RunStats,
    error?: string,
  ): Promise<RunRecord> {
    return this.deps.runs.finish(runId, status, stats, error ?? null);
  }

  async touchRule(ruleId: string, at: Date): Promise<void> {
    await this.deps.rules.updateLastRun(ruleId, at);
  }
}
