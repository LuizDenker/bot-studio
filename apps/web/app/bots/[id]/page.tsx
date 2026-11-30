'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Loader2, Play, Plus, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { BotAvatar } from '@/components/bot-avatar';
import { BotPresetPicker } from '@/components/bot-preset-picker';
import { OutputsPanel } from '@/components/outputs-panel';
import { PageHero } from '@/components/page-hero';
import { RuleEditor } from '@/components/rule-editor';
import { RunEventsTimeline } from '@/components/run-events-timeline';
import { RunsPanel } from '@/components/runs-panel';
import { SessionError } from '@/components/session-error';
import { SignInPanel } from '@/components/sign-in-panel';
import { TargetsPanel } from '@/components/targets-panel';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { api } from '@/lib/api';
import type { BotPreset } from '@/lib/bot-presets';
import { useSession } from '@/lib/hooks';
import { formatDate } from '@/lib/utils';

export default function BotPage() {
  const params = useParams<{ id: string }>();
  const botId = params?.id ?? '';
  const queryClient = useQueryClient();
  const session = useSession();
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [newRulePreset, setNewRulePreset] = useState<BotPreset | null>(null);
  const [choosingTemplate, setChoosingTemplate] = useState(false);

  function startNewRule() {
    setEditing('new');
    setNewRulePreset(null);
    setChoosingTemplate(true);
  }

  function closeEditor() {
    setEditing(null);
    setNewRulePreset(null);
    setChoosingTemplate(false);
  }

  const bot = useQuery({
    queryKey: ['bot', botId],
    queryFn: () => api.getBot(botId),
    enabled: Boolean(botId),
  });
  const rules = useQuery({
    queryKey: ['rules', botId],
    queryFn: () => api.listRules(botId),
    enabled: Boolean(botId),
  });
  const targets = useQuery({
    queryKey: ['targets', botId],
    queryFn: () => api.listTargets(botId),
    enabled: Boolean(botId),
  });
  const runs = useQuery({
    queryKey: ['runs', botId],
    queryFn: () => api.listRuns(botId),
    enabled: Boolean(botId),
    refetchInterval: 5_000,
  });
  const events = useQuery({
    queryKey: ['events', botId],
    queryFn: () => api.listRunEvents(botId),
    enabled: Boolean(botId),
    refetchInterval: 5_000,
  });
  const subscriptions = useQuery({
    queryKey: ['subscriptions', botId],
    queryFn: () => api.listSubscriptions(botId),
    enabled: Boolean(botId),
  });

  const run = useMutation({
    mutationFn: (ruleId?: string) => api.runBot(botId, ruleId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['runs', botId] });
      await queryClient.invalidateQueries({ queryKey: ['events', botId] });
    },
  });

  const toggle = useMutation({
    mutationFn: () => api.updateBot(botId, { enabled: !bot.data?.bot.enabled }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['bot', botId] });
      await queryClient.invalidateQueries({ queryKey: ['bots'] });
    },
  });

  if (session.isUnauthorized) return <SignInPanel />;
  if (session.isError) {
    return (
      <SessionError
        message={(session.error as Error).message}
        onRetry={() => void session.refetch()}
      />
    );
  }

  if (bot.isPending) {
    return (
      <p className="flex items-center gap-2 text-muted">
        <Loader2 className="animate-spin" size={18} /> Carregando bot...
      </p>
    );
  }
  if (bot.isError) {
    return <p className="text-danger">{(bot.error as Error).message}</p>;
  }

  const record = bot.data.bot;
  const ruleList = rules.data?.rules ?? [];

  return (
    <div className="space-y-8">
      <PageHero
        eyebrow="Ficha do bot"
        title={record.name}
        description={record.description ?? 'Sem descrição'}
        icon={<BotAvatar seed={record.id} kind={record.name} size="md" />}
        meta={
          <>
            <span>
              {record.timezone} · atualizado em {formatDate(record.updatedAt)}
            </span>
            <Badge tone={record.enabled ? 'success' : 'default'}>
              {record.enabled ? 'Ativo' : 'Pausado'}
            </Badge>
          </>
        }
      >
        <Link href="/bots" className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
          <ArrowLeft size={14} /> índice
        </Link>
        <Button variant="outline" onClick={() => toggle.mutate()} disabled={toggle.isPending}>
          {record.enabled ? 'Pausar' : 'Ativar'}
        </Button>
        <Button
          onClick={() => run.mutate(ruleList[0]?.id)}
          disabled={ruleList.length === 0 || run.isPending}
        >
          {run.isPending ? (
            <Loader2 size={16} className="animate-spin" />
          ) : (
            <Play size={16} />
          )}
          Rodar agora
        </Button>
      </PageHero>

      <div className="space-y-2" aria-live="polite">
        {run.isError && (
          <p className="border-l-2 border-danger pl-3 font-mono text-xs text-danger">
            {(run.error as Error).message}
          </p>
        )}
        {run.isSuccess && (
          <p className="border-l-2 border-success pl-3 font-mono text-xs text-success">
            Execução enfileirada ({run.data.status}). Acompanhe a trilha abaixo.
          </p>
        )}
      </div>

      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-line pb-3">
          <div className="flex flex-wrap items-baseline gap-3">
            <span className="index-no text-accent">01</span>
            <h2 className="section-title">Regras</h2>
            <span className="meta-line">origem → gatilho → parâmetros</span>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => (editing === 'new' ? closeEditor() : startNewRule())}
          >
            <Plus size={15} /> Nova regra
          </Button>
        </div>
        <div className="space-y-3">
          {editing === 'new' && (
            <div className="space-y-4">
              <p className="meta-line">
                {choosingTemplate ? 'Escolha um modelo ou continue no modo manual.' : 'Ajuste os campos e salve.'}
              </p>
              {choosingTemplate ? (
                <BotPresetPicker
                  selectedId={newRulePreset?.id}
                  onSelect={(selected) => {
                    setNewRulePreset(selected);
                    setChoosingTemplate(false);
                  }}
                />
              ) : (
                <RuleEditor
                  key={newRulePreset?.id ?? 'manual'}
                  botId={botId}
                  initialRule={newRulePreset?.rule}
                  preset={newRulePreset}
                  onBack={() => setChoosingTemplate(true)}
                  onDone={closeEditor}
                />
              )}
            </div>
          )}
          {rules.isPending && (
            <p className="flex items-center gap-2 font-mono text-xs uppercase tracking-widest text-muted">
              <span className="inline-block h-1.5 w-1.5 animate-pulse bg-accent" />
              lendo regras…
            </p>
          )}
          {ruleList.map((rule) =>
            editing === rule.id ? (
              <RuleEditor
                key={rule.id}
                botId={botId}
                rule={rule}
                onDone={() => setEditing(null)}
              />
            ) : (
              <div
                key={rule.id}
                className="flex flex-wrap items-center justify-between gap-3 border-b border-line py-4 last:border-b-0"
              >
                <div>
                  <p className="font-mono text-sm text-accent wrap-anywhere">{rule.type}</p>
                  <p className="meta-line mt-1">
                    {rule.trigger.type === 'CRON'
                      ? `${rule.trigger.cron} · ${rule.trigger.tz}`
                      : rule.trigger.type}
                    {rule.lastRunAt ? ` · último run ${formatDate(rule.lastRunAt)}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={rule.enabled ? 'success' : 'default'}>
                    {rule.enabled ? 'Ativa' : 'Inativa'}
                  </Badge>
                  <Button size="sm" variant="ghost" onClick={() => setEditing(rule.id)}>
                    Editar
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    title="Rodar esta regra"
                    onClick={() => run.mutate(rule.id)}
                  >
                    <Play size={14} />
                  </Button>
                </div>
              </div>
            ),
          )}
          {ruleList.length === 0 && editing !== 'new' && (
            <p className="empty-note">Nenhuma regra. Crie uma para poder rodar o bot.</p>
          )}
        </div>
      </section>

      <TargetsPanel botId={botId} targets={targets.data?.targets ?? []} />

      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-line pb-3">
          <div className="flex flex-wrap items-baseline gap-3">
            <span className="index-no text-accent">03</span>
            <h2 className="section-title">Execuções</h2>
            <span className="meta-line">histórico recente</span>
          </div>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              void runs.refetch();
              void events.refetch();
              void queryClient.invalidateQueries({ queryKey: ['events', botId] });
            }}
            title="Atualizar histórico e trilha"
          >
            <RefreshCw size={15} /> Atualizar
          </Button>
        </div>
        <RunsPanel runs={runs.data?.runs ?? []} />

        <div className="space-y-3 border-t border-line pt-5">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h3 className="font-mono text-[11px] uppercase tracking-[0.2em] text-accent">
              Trilha de eventos
            </h3>
            <span className="meta-line">origem → regra → saída, passo a passo</span>
          </div>
          <RunEventsTimeline
            events={events.data?.events ?? []}
            runs={runs.data?.runs ?? []}
          />
        </div>
      </section>

      <OutputsPanel botId={botId} subscriptions={subscriptions.data?.subscriptions ?? []} />

      <Link
        href="/connections"
        className="inline-flex items-center gap-2 border-b border-accent pb-1 font-mono text-[11px] uppercase tracking-widest text-accent hover:text-accent-hover"
      >
        Conectar YouTube antes de rodar regras do YouTube <ArrowLeft size={14} className="rotate-180" />
      </Link>
    </div>
  );
}
