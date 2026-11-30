'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { BotAvatar } from '@/components/bot-avatar';
import { BotPresetPicker } from '@/components/bot-preset-picker';
import { PageHero } from '@/components/page-hero';
import { SessionError } from '@/components/session-error';
import { SignInPanel } from '@/components/sign-in-panel';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { api } from '@/lib/api';
import {
  BOT_PRESET_CATEGORY_LABELS,
  applyPresetValues,
  buildPresetRule,
  findBotPreset,
  missingPresetFields,
  type BotPreset,
} from '@/lib/bot-presets';
import { useSession } from '@/lib/hooks';
import { formatDate } from '@/lib/utils';

const index = (value: number) => String(value).padStart(2, '0');

export default function BotsPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [presetId, setPresetId] = useState<string | null>(null);
  const [presetName, setPresetName] = useState('');
  const [presetValues, setPresetValues] = useState<Record<string, string>>({});
  const session = useSession();
  const bots = useQuery({ queryKey: ['bots'], queryFn: api.listBots });
  const preset = findBotPreset(presetId);
  const presetRule = preset ? applyPresetValues(preset, presetValues) : null;
  const pendingPresetFields = preset && presetRule ? missingPresetFields(preset, presetRule) : [];

  const create = useMutation({
    mutationFn: () => api.createBot({ name, timezone: 'America/Sao_Paulo' }),
    onSuccess: async ({ bot }) => {
      setName('');
      await queryClient.invalidateQueries({ queryKey: ['bots'] });
      router.push(`/bots/${bot.id}`);
    },
  });

  const createFromPreset = useMutation({
    mutationFn: async () => {
      if (!preset) throw new Error('Selecione um modelo');
      const rule = buildPresetRule(preset, presetValues);
      const { bot } = await api.createBot({
        name: presetName.trim() || preset.title,
        description: `Criado do modelo ${preset.title}`,
        timezone: rule.trigger.tz ?? 'America/Sao_Paulo',
      });
      await api.addRule(bot.id, rule);
      return bot;
    },
    onSuccess: async (bot) => {
      setPresetId(null);
      setPresetName('');
      setPresetValues({});
      await queryClient.invalidateQueries({ queryKey: ['bots'] });
      router.push(`/bots/${bot.id}`);
    },
  });

  const selectPreset = (selected: BotPreset | null) => {
    setPresetId(selected?.id ?? null);
    setPresetName('');
    setPresetValues({});
  };

  if (session.isUnauthorized) return <SignInPanel />;
  if (session.isError) {
    return (
      <SessionError
        message={(session.error as Error).message}
        onRetry={() => void session.refetch()}
      />
    );
  }

  return (
    <div className="space-y-8">
      <PageHero
        eyebrow="Bots / Registro local"
        title="Meus bots"
        description="Bots clonados do catálogo ou montados do zero. Cada registro guarda suas regras, destinos e execuções."
        meta={
          <>
            <span>
              {bots.isPending ? '— registros' : `${index(bots.data?.bots.length ?? 0)} registros`}
            </span>
            <span>America/Sao_Paulo</span>
          </>
        }
      >
        <Button
          variant="secondary"
          size="sm"
          onClick={() => document.getElementById('nome')?.focus()}
        >
          Criar do zero
        </Button>
        <Link href="/" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
          Modelos
        </Link>
      </PageHero>

      <section className="space-y-4">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-2 border-b border-line pb-4">
          <span className="index-no">01</span>
          <h2 className="section-title">Criação direta</h2>
          <span className="meta-line">nome → bot vazio</span>
        </div>
        <div className="control-deck">
          <div className="deck-field space-y-2">
            <Label htmlFor="nome">Nome do bot</Label>
            <Input
              id="nome"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Ex.: Minha seleção semanal"
            />
          </div>
          <Button onClick={() => create.mutate()} disabled={!name.trim() || create.isPending}>
            {create.isPending ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}
            Criar bot
          </Button>
        </div>
        {create.isError && (
          <p className="border-l-2 border-danger pl-3 font-mono text-xs text-danger">
            Falha ao criar: {(create.error as Error).message}
          </p>
        )}
      </section>

      <section className="space-y-4">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-2 border-b border-line pb-4">
          <span className="index-no">02</span>
          <h2 className="section-title">Modelos prontos</h2>
          <span className="meta-line">escolha → preencha → publica</span>
        </div>

        <BotPresetPicker selectedId={presetId} onSelect={selectPreset} showManual={false} />

        {preset && (
          <div className="border-l-2 border-accent py-1 pl-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-mono text-xs uppercase tracking-widest text-accent">
                {preset.title} / {BOT_PRESET_CATEGORY_LABELS[preset.category]}
              </p>
              <Button size="sm" variant="ghost" onClick={() => selectPreset(null)}>
                Cancelar
              </Button>
            </div>
            <div className="control-deck mt-5">
              <div className="deck-field space-y-2">
                <Label htmlFor="preset-nome">Nome do bot</Label>
                <Input
                  id="preset-nome"
                  value={presetName}
                  onChange={(event) => setPresetName(event.target.value)}
                  placeholder={preset.title}
                />
              </div>
              {preset.requiredFields.map((field) => (
                <div key={field.key} className="deck-field space-y-2">
                  <Label htmlFor={`preset-${field.key}`}>{field.label} *</Label>
                  <Input
                    id={`preset-${field.key}`}
                    value={presetValues[field.key] ?? ''}
                    onChange={(event) =>
                      setPresetValues((current) => ({
                        ...current,
                        [field.key]: event.target.value,
                      }))
                    }
                    placeholder={field.placeholder}
                  />
                </div>
              ))}
            </div>
            {pendingPresetFields.length > 0 && (
              <p className="mt-4 border-l-2 border-warning pl-3 font-mono text-xs text-warning">
                Pendente: {pendingPresetFields.map((field) => field.label.toLowerCase()).join(', ')}
              </p>
            )}
            {createFromPreset.isError && (
              <p className="mt-3 border-l-2 border-danger pl-3 font-mono text-xs text-danger">
                {(createFromPreset.error as Error).message}
              </p>
            )}
            <Button
              className="mt-4"
              onClick={() => createFromPreset.mutate()}
              disabled={createFromPreset.isPending || pendingPresetFields.length > 0}
            >
              {createFromPreset.isPending ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <Plus size={16} />
              )}
              Criar bot com modelo
            </Button>
          </div>
        )}
      </section>

      <section className="space-y-4">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-2 border-b border-line pb-4">
          <span className="index-no">03</span>
          <h2 className="section-title">Índice de bots</h2>
          <span className="meta-line">registro / regras / saídas</span>
        </div>

        {bots.isPending && (
          <p className="flex items-center gap-2 font-mono text-xs uppercase tracking-widest text-muted">
            <span className="inline-block h-1.5 w-1.5 animate-pulse bg-accent" />
            carregando registros…
          </p>
        )}
        {bots.isError && (
          <p className="border-l-2 border-danger pl-3 font-mono text-xs text-danger">
            Falha ao carregar: {(bots.error as Error).message}
          </p>
        )}

        {(bots.data?.bots.length ?? 0) > 0 && (
          <ol className="min-w-0">
            {bots.data?.bots.map((bot, position) => (
              <li key={bot.id} className="vitrine-row group min-w-0">
                <div className="grid min-w-0 grid-cols-[auto_auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1 px-1 py-5 sm:gap-x-5 md:grid-cols-[3rem_3.5rem_minmax(0,1fr)_auto] md:gap-x-6">
                  <span className="vitrine-index col-start-1 row-start-1">{index(position + 1)}</span>
                  <span className="col-start-2 row-start-1">
                    <BotAvatar seed={bot.id} kind={bot.name} size="sm" />
                  </span>
                  <div className="col-span-3 row-start-2 min-w-0 space-y-1 md:col-span-1 md:col-start-3 md:row-start-1">
                    <h3 className="vitrine-name wrap-anywhere transition-colors group-hover:text-accent">
                      {bot.name}
                    </h3>
                    <p className="text-sm leading-relaxed text-muted wrap-anywhere">
                      {bot.description ?? '—'}
                    </p>
                    <p className="meta-line wrap-anywhere">
                      {bot.timezone} · {formatDate(bot.createdAt)} ·{' '}
                      <span className={bot.enabled ? 'text-success' : 'text-muted'}>
                        {bot.enabled ? 'ativo' : 'pausado'}
                      </span>
                    </p>
                  </div>
                  <Link
                    href={`/bots/${bot.id}`}
                    className="clone-cta col-start-4 row-start-1 hidden items-center gap-1 md:inline-flex"
                  >
                    abrir <span aria-hidden="true">→</span>
                  </Link>
                  <Link
                    href={`/bots/${bot.id}`}
                    className="clone-cta col-span-3 row-start-3 mt-1 inline-flex items-center gap-1 md:hidden"
                  >
                    abrir <span aria-hidden="true">→</span>
                  </Link>
                </div>
              </li>
            ))}
          </ol>
        )}

        {bots.data?.bots.length === 0 && (
          <p className="empty-note">Nenhum bot no índice. Clone um modelo ou crie um bot acima.</p>
        )}
      </section>
    </div>
  );
}
