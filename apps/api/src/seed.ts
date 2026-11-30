import 'dotenv/config';
import { parseRuleInput, presets, splitRuleInput } from '@bothub/core';
import { Prisma, PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const SEED_EMAIL = 'seed@local.dev';

const json = (value: Record<string, unknown>): Prisma.InputJsonValue =>
  value as unknown as Prisma.InputJsonValue;

async function main(): Promise<void> {
  const user = await prisma.user.upsert({
    where: { email: SEED_EMAIL },
    update: { name: 'Seed Bot' },
    create: { email: SEED_EMAIL, name: 'Seed Bot' },
  });

  for (const preset of presets) {
    const data = {
      name: preset.name,
      description: preset.description ?? null,
      timezone: preset.timezone ?? 'America/Sao_Paulo',
    };
    await prisma.bot.upsert({
      where: { id: preset.id },
      update: data,
      create: { id: preset.id, userId: user.id, ...data },
    });

    for (const rule of preset.rules) {
      const parsed = parseRuleInput(rule.input);
      const { type, trigger, config } = splitRuleInput(parsed);
      const ruleData = {
        botId: preset.id,
        type,
        config: json(config),
        trigger: json(trigger as unknown as Record<string, unknown>),
      };
      await prisma.rule.upsert({
        where: { id: rule.id },
        update: ruleData,
        create: { id: rule.id, ...ruleData },
      });
    }

    for (const target of preset.targets) {
      const targetData = {
        botId: preset.id,
        kind: target.kind,
        name: target.name,
        // Mesma regra de `BotService.addTarget`: o dono vem do servidor, não do preset.
        config: json({ ...target.config, ownerUserId: user.id }),
      };
      await prisma.target.upsert({
        where: { id: target.id },
        update: targetData,
        create: { id: target.id, ...targetData },
      });
    }

    await prisma.subscription.upsert({
      where: { id: preset.subscription.id },
      update: {
        token: preset.subscription.token,
        format: preset.subscription.format,
      },
      create: {
        id: preset.subscription.id,
        botId: preset.id,
        token: preset.subscription.token,
        format: preset.subscription.format,
      },
    });
  }

  console.log(
    `Seed idempotente concluído: ${presets.length} bots, ${presets.reduce((total, preset) => total + preset.rules.length, 0)} regras, ${presets.reduce((total, preset) => total + preset.targets.length, 0)} destinos, ${presets.length} assinaturas.`,
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
