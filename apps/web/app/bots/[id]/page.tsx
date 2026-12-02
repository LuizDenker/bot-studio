'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Loader2, Play, Plus, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { resolveSpherePersonality } from '@bothub/shared';
import { BotPresetPicker } from '@/components/bot-preset-picker';
import { BotProfileHero } from '@/components/bot-profile-hero';
import { OutputsPanel } from '@/components/outputs-panel';
import { RuleEditor } from '@/components/rule-editor';
import { RunEventsTimeline } from '@/components/run-events-timeline';
import { RunsPanel } from '@/components/runs-panel';
import { SessionError } from '@/components/session-error';
import { SignInPanel } from '@/components/sign-in-panel';
import { TargetsPanel } from '@/components/targets-panel';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import type { BotPreset } from '@/lib/bot-presets';
import { useSession } from '@/lib/hooks';
import { useRunStream, type RunStreamStatus } from '@/lib/use-run-stream';
import { countLabel } from '@/lib/showcase';
import { formatDate, formatRelativeTime } from '@/lib/utils';

const SECTIONS = [
  { id: 'secao-regras', index: '01', label: 'Regras' },
  { id: 'secao-destinos', index: '02', label: 'Destinos' },
  { id: 'secao-execucoes', index: '03', label: 'Execuções' },
  { id: 'secao-saidas', index: '04', label: 'Saídas' },
] as const;

const RUN_STREAM_LABELS: Record<RunStreamStatus, string> = {
  connecting: 'Conectando',
  live: 'Ao vivo',
  reconnecting: 'Reconectando',
  offline: 'Offline',
};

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
  });
  const events = useQuery({
    queryKey: ['events', botId],
    queryFn: () => api.listRunEvents(botId),
    enabled: Boolean(botId),
  });

  const runStream = useRunStream({
    botId,
    enabled: Boolean(botId) && session.isSuccess,
    fallbackRefetch: () => {
      void runs.refetch();
      void events.refetch();
    },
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
  const targetList = targets.data?.targets ?? [];
  const runList = runs.data?.runs ?? [];
  const subscriptionList = subscriptions.data?.subscriptions ?? [];
  const personality = resolveSpherePersonality(record.id, record.name);
  const counts: Record<(typeof SECTIONS)[number]['id'], number> = {
    'secao-regras': ruleList.length,
    'secao-destinos': targetList.length,
    'secao-execucoes': runList.length,
    'secao-saidas': subscriptionList.length,
  };

  return (
    <div className="space-y-8">
      <BotProfileHero
        bot={record}
        personality={personality}
        rules={ruleList}
        targets={targetList}
        runPending={run.isPending}
        togglePending={toggle.isPending}
        onRun={() => run.mutate(ruleList[0]?.id)}
        onToggle={() => toggle.mutate()}
      />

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

      <div className="ficha-layout">
        <div className="min-w-0 space-y-8">
          <section id="secao-regras" className="scroll-mt-24 space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-line pb-3">
              <div className="flex min-w-0 flex-wrap items-baseline gap-3">
                <span className="index-no text-accent">01</span>
                <h2 className="section-title">Regras</h2>
                <span className="section-count">{counts['secao-regras']}</span>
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
                    {choosingTemplate
                      ? 'Escolha um modelo ou continue no modo manual.'
                      : 'Ajuste os campos e salve.'}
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
                    <div className="min-w-0">
                      <p className="font-mono text-sm text-accent wrap-anywhere">{rule.type}</p>
                      <p className="meta-line mt-1">
                        {rule.trigger.type === 'CRON'
                          ? `${rule.trigger.cron} · ${rule.trigger.tz}`
                          : rule.trigger.type}
                        {rule.lastRunAt ? (
                          <>
                            {' · último run '}
                            <time
                              dateTime={rule.lastRunAt}
                              title={formatDate(rule.lastRunAt)}
                              suppressHydrationWarning
                            >
                              {formatRelativeTime(rule.lastRunAt)}
                            </time>
                          </>
                        ) : null}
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
                        aria-label={`Rodar regra ${rule.type}`}
                        onClick={() => run.mutate(rule.id)}
                        disabled={run.isPending}
                        className="run-action"
                      >
                        <Play size={12} />
                        Rodar
                      </Button>
                    </div>
                  </div>
                ),
              )}
              {ruleList.length === 0 && editing !== 'new' && (
                <div className="empty-note space-y-3" role="status">
                  <p>Nenhuma regra. Crie uma para poder rodar o bot.</p>
                  <Button size="sm" variant="outline" onClick={startNewRule}>
                    <Plus size={15} /> Criar primeira regra
                  </Button>
                </div>
              )}
            </div>
          </section>

          <div id="secao-destinos" className="scroll-mt-24">
            <TargetsPanel botId={botId} targets={targetList} />
          </div>

          <section id="secao-execucoes" className="scroll-mt-24 space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-line pb-3">
              <div className="flex min-w-0 flex-wrap items-baseline gap-3">
                <span className="index-no text-accent">03</span>
                <h2 className="section-title">Execuções</h2>
                <span className="section-count">{counts['secao-execucoes']}</span>
                <span className={`run-stream run-stream--${runStream.status}`} role="status">
                  <span className="run-stream__dot" aria-hidden="true" />
                  {RUN_STREAM_LABELS[runStream.status]}
                </span>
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
            <RunsPanel runs={runList} />

            <div className="space-y-3 border-t border-line pt-5">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h3 className="font-mono text-micro uppercase tracking-[0.2em] text-accent">
                  Trilha de eventos
                </h3>
                <span className="meta-line">origem → regra → saída, passo a passo</span>
              </div>
              <RunEventsTimeline
                events={events.data?.events ?? []}
                runs={runList}
              />
            </div>
          </section>

          <div id="secao-saidas" className="scroll-mt-24">
            <OutputsPanel botId={botId} subscriptions={subscriptionList} />
          </div>

          <Link
            href="/connections"
            className="inline-flex items-center gap-2 border-b border-accent pb-1 font-mono text-micro uppercase tracking-widest text-accent hover:text-accent-hover"
          >
            Conectar YouTube antes de rodar regras do YouTube{' '}
            <ArrowLeft size={14} className="rotate-180" />
          </Link>
        </div>

        <aside className="bot-toc" aria-label="Mapa da ficha">
          <p className="bot-toc__title">Mapa</p>
          <ol className="bot-toc__list">
            {SECTIONS.map((section) => (
              <li key={section.id}>
                <a className="bot-toc__link" href={`#${section.id}`}>
                  <span>{section.index}</span>
                  <span className="wrap-anywhere">{section.label}</span>
                  <span className="bot-toc__count">{counts[section.id]}</span>
                </a>
              </li>
            ))}
          </ol>
          <p className="meta-line mt-4">
            {countLabel(ruleList.length, 'regra', 'regras')} ·{' '}
            {countLabel(targetList.length, 'destino', 'destinos')}
          </p>
        </aside>
      </div>

      <div className="bot-quickbar" role="group" aria-label="Ações rápidas do bot">
        <div className="bot-quickbar__status">
          <p className="meta-line" suppressHydrationWarning>
            {record.enabled ? 'Ativo' : 'Pausado'} · {formatRelativeTime(record.updatedAt)}
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={() => toggle.mutate()}
          disabled={toggle.isPending}
        >
          {record.enabled ? 'Pausar' : 'Ativar'}
        </Button>
        <Button
          size="sm"
          onClick={() => run.mutate(ruleList[0]?.id)}
          disabled={ruleList.length === 0 || run.isPending}
        >
          {run.isPending ? (
            <Loader2 size={15} className="animate-spin" />
          ) : (
            <Play size={15} />
          )}
          Rodar
        </Button>
      </div>
    </div>
  );
}
