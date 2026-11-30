'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ruleInputSchema, type RuleInput } from '@bothub/shared';
import { ArrowLeft, Braces, ClipboardList, Loader2, Save, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { missingPresetFields, type BotPreset } from '@/lib/bot-presets';
import type { RuleDTO } from '@/lib/types';
import { Button } from './ui/button';
import { Input, Label, Textarea } from './ui/input';
import { Select } from './ui/select';

const PARAMS_TEMPLATES: Record<string, Record<string, unknown>> = {
  'youtube.search': { query: 'synthwave new release', maxResults: 25 },
  'youtube.channel': { channelId: 'UCexample12345', source: 'feed', maxResults: 25 },
  'podcast.watch': { feedUrl: 'https://example.com/feed.xml', maxPerRun: 10 },
  'podcast.discover': { term: 'tecnologia', maxResults: 25 },
  'rss.aggregate': { feeds: ['https://example.com/feed.xml'], maxPerFeed: 10 },
  'spotify.search': { query: 'synthwave', type: 'BOTH', market: 'BR', maxResults: 25 },
};

const TEMPLATE = {
  type: 'youtube.search',
  trigger: { type: 'CRON', cron: '0 9 * * 5', tz: 'America/Sao_Paulo' },
  params: PARAMS_TEMPLATES['youtube.search']!,
};

const RULE_TYPES = [
  'youtube.search',
  'youtube.channel',
  'podcast.watch',
  'podcast.discover',
  'rss.aggregate',
  'spotify.search',
] as const;

type JsonObject = Record<string, unknown>;

function readPath(value: unknown, path: string[]): unknown {
  return path.reduce<unknown>(
    (current, key) =>
      current && typeof current === 'object' ? (current as JsonObject)[key] : undefined,
    value,
  );
}

function writePath(value: JsonObject, path: string[], next: unknown): JsonObject {
  const output: JsonObject = { ...value };
  let cursor = output;
  for (const key of path.slice(0, -1)) {
    const child = cursor[key];
    cursor[key] = child && typeof child === 'object' ? { ...(child as JsonObject) } : {};
    cursor = cursor[key] as JsonObject;
  }
  cursor[path[path.length - 1]!] = next;
  return output;
}

export function RuleEditor({
  botId,
  rule,
  initialRule,
  preset,
  onBack,
  onDone,
}: {
  botId: string;
  rule?: RuleDTO;
  /** Valores iniciais de um modelo (aplicados somente ao criar uma regra). */
  initialRule?: RuleInput;
  preset?: BotPreset | null;
  onBack?: () => void;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const serialize = (value: unknown) => JSON.stringify(value, null, 2);
  const initial = rule
    ? { type: rule.type, trigger: rule.trigger, params: rule.config }
    : (initialRule ?? TEMPLATE);
  const [text, setText] = useState(() => serialize(initial));
  const [mode, setMode] = useState<'form' | 'json'>('form');

  useEffect(() => {
    setText(serialize(rule ? { type: rule.type, trigger: rule.trigger, params: rule.config } : (initialRule ?? TEMPLATE)));
  }, [rule, initialRule]);

  let current: JsonObject = TEMPLATE as JsonObject;
  try {
    const parsed = JSON.parse(text) as JsonObject;
    if (parsed && typeof parsed === 'object') current = parsed;
  } catch {
    // JSON inválido: o modo formulário usa o template até o texto ser corrigido.
  }

  const field = (path: string[]) => readPath(current, path);
  const update = (path: string[], value: unknown) => setText(serialize(writePath(current, path, value)));
  const stringValue = (path: string[]) => {
    const value = field(path);
    return typeof value === 'string' ? value : '';
  };
  const pendingFields = preset && !rule ? missingPresetFields(preset, current) : [];

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: ['rules', botId] });
    await queryClient.invalidateQueries({ queryKey: ['bot', botId] });
  }

  const save = useMutation({
    mutationFn: () => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new Error('JSON inválido');
      }
      const result = ruleInputSchema.safeParse(parsed);
      if (!result.success) {
        throw new Error(
          result.error.issues
            .map((issue) => `${issue.path.join('.') || 'raiz'}: ${issue.message}`)
            .join('; '),
        );
      }
      return rule ? api.updateRule(rule.id, result.data) : api.addRule(botId, result.data);
    },
    onSuccess: async () => {
      await refresh();
      onDone();
    },
  });

  const remove = useMutation({
    mutationFn: () => api.deleteRule(rule!.id),
    onSuccess: async () => {
      await refresh();
      onDone();
    },
  });

  return (
    <section className="surface-panel min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-4 sm:px-5">
        <div>
          <p className="index-no text-accent">Ficha técnica / {rule ? 'edição' : 'nova'}</p>
          <h2 className="mt-1 text-lg font-semibold sm:text-xl">
            {rule ? 'Editar regra' : 'Nova regra'}
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {onBack && (
            <Button size="sm" variant="ghost" onClick={onBack}>
              <ArrowLeft size={14} /> Trocar modelo
            </Button>
          )}
          <div className="flex border border-line font-mono text-[10px] uppercase tracking-widest">
            <button
              className={`flex items-center gap-1 px-2.5 py-2 sm:px-3 ${mode === 'form' ? 'bg-ink text-paper' : 'text-muted hover:text-accent'}`}
              onClick={() => setMode('form')}
            >
              <ClipboardList size={13} /> Formulário
            </button>
            <button
              className={`flex items-center gap-1 border-l border-line px-2.5 py-2 sm:px-3 ${mode === 'json' ? 'bg-ink text-paper' : 'text-muted hover:text-accent'}`}
              onClick={() => setMode('json')}
            >
              <Braces size={13} /> JSON
            </button>
          </div>
        </div>
      </div>
      <div className="min-w-0 space-y-5 p-4 sm:p-5">
        {preset && !rule && (
          <div className="border-l-2 border-warning bg-warning/5 px-4 py-3 text-sm">
            <p className="font-mono text-xs uppercase tracking-widest text-warning">
              Modelo: {preset.title}
            </p>
            {pendingFields.length > 0 ? (
              <>
                <p className="mt-1 text-xs text-muted">Preencha antes de salvar:</p>
                <ul className="mt-1 space-y-1">
                  {pendingFields.map((item) => (
                    <li key={item.key} className="text-warning wrap-anywhere">
                      • {item.label}
                      {item.placeholder ? ` — ex.: ${item.placeholder}` : ''}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="mt-1 text-xs text-success">Campos necessários preenchidos.</p>
            )}
          </div>
        )}
        {mode === 'form' ? (
          <div className="grid min-w-0 gap-x-6 gap-y-4 sm:grid-cols-2">
            <div className="min-w-0 space-y-1">
              <Label htmlFor={`tipo-${rule?.id ?? 'nova'}`}>Tipo de regra</Label>
              <Select
                id={`tipo-${rule?.id ?? 'nova'}`}
                value={stringValue(['type'])}
                onChange={(event) => {
                  const type = event.target.value;
                  setText(serialize({ ...current, type, params: PARAMS_TEMPLATES[type] ?? {} }));
                }}
              >
                {RULE_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </Select>
            </div>
            <div className="min-w-0 space-y-1">
              <Label htmlFor={`trigger-${rule?.id ?? 'nova'}`}>Gatilho</Label>
              <Select
                id={`trigger-${rule?.id ?? 'nova'}`}
                value={stringValue(['trigger', 'type'])}
                onChange={(event) => update(['trigger', 'type'], event.target.value)}
              >
                <option value="CRON">Agendado (CRON)</option>
                <option value="MANUAL">Manual</option>
                <option value="WEBHOOK">Webhook</option>
              </Select>
            </div>
            {field(['trigger', 'type']) === 'CRON' && (
              <>
                <div className="min-w-0 space-y-1">
                  <Label htmlFor={`cron-${rule?.id ?? 'nova'}`}>Cron</Label>
                  <Input
                    id={`cron-${rule?.id ?? 'nova'}`}
                    value={stringValue(['trigger', 'cron'])}
                    onChange={(event) => update(['trigger', 'cron'], event.target.value)}
                    placeholder="0 9 * * 5"
                  />
                </div>
                <div className="min-w-0 space-y-1">
                  <Label htmlFor={`tz-${rule?.id ?? 'nova'}`}>Timezone</Label>
                  <Input
                    id={`tz-${rule?.id ?? 'nova'}`}
                    value={stringValue(['trigger', 'tz'])}
                    onChange={(event) => update(['trigger', 'tz'], event.target.value)}
                    placeholder="America/Sao_Paulo"
                  />
                </div>
              </>
            )}
            <div className="min-w-0 space-y-1 sm:col-span-2">
              <Label htmlFor={`query-${rule?.id ?? 'nova'}`}>
                {String(field(['type']) ?? '') === 'youtube.channel'
                  ? 'Channel ID do YouTube'
                  : String(field(['type']) ?? '').startsWith('youtube.')
                    ? 'Termo de busca'
                    : 'URL do feed / termo'}
              </Label>
              <Input
                id={`query-${rule?.id ?? 'nova'}`}
                value={
                  stringValue(['params', 'channelId']) ||
                  stringValue(['params', 'query']) ||
                  stringValue(['params', 'feedUrl']) ||
                  (Array.isArray(field(['params', 'feeds']))
                    ? (field(['params', 'feeds']) as string[])[0] ?? ''
                    : '')
                }
                onChange={(event) => {
                  const type = String(field(['type']) ?? '');
                  const key =
                    type === 'youtube.channel'
                      ? 'channelId'
                      : type === 'rss.aggregate'
                        ? 'feeds'
                        : type === 'podcast.watch'
                          ? 'feedUrl'
                          : 'query';
                  update(['params', key], key === 'feeds' ? [event.target.value] : event.target.value);
                }}
                placeholder={
                  preset?.requiredFields[0]?.placeholder ??
                  (String(field(['type']) ?? '') === 'youtube.channel'
                    ? 'Ex.: UCUzXy12345'
                    : 'Ex.: synthwave new release')
                }
              />
            </div>
            {String(field(['type']) ?? '') === 'youtube.channel' && (
              <div className="min-w-0 space-y-1">
                <Label htmlFor={`source-${rule?.id ?? 'nova'}`}>Fonte do canal</Label>
                <Select
                  id={`source-${rule?.id ?? 'nova'}`}
                  value={stringValue(['params', 'source']) || 'feed'}
                  onChange={(event) => update(['params', 'source'], event.target.value)}
                >
                  <option value="feed">Feed XML público</option>
                  <option value="api">YouTube Data API v3</option>
                  <option value="auto">Automático (API se disponível)</option>
                </Select>
              </div>
            )}
            <div className="min-w-0 space-y-1">
              <Label htmlFor={`max-${rule?.id ?? 'nova'}`}>Máximo por execução</Label>
              <Input
                id={`max-${rule?.id ?? 'nova'}`}
                type="number"
                min={1}
                value={String(field(['params', 'maxResults']) ?? field(['params', 'maxPerRun']) ?? 25)}
                onChange={(event) => {
                  const type = String(field(['type']) ?? '');
                  const key = type === 'podcast.watch' ? 'maxPerRun' : 'maxResults';
                  update(['params', key], Number(event.target.value));
                }}
              />
            </div>
          </div>
        ) : (
          <div className="min-w-0 space-y-1 sm:col-span-2">
            <Label htmlFor={`regra-${rule?.id ?? 'nova'}`}>JSON da regra</Label>
            <Textarea
              id={`regra-${rule?.id ?? 'nova'}`}
              value={text}
              onChange={(event) => setText(event.target.value)}
              spellCheck={false}
              rows={14}
            />
            <p className="meta-line wrap-anywhere">
              Tipos: {RULE_TYPES.join(', ')}. Validado com o mesmo schema Zod da API.
            </p>
          </div>
        )}
        {save.isError && (
          <p className="border-l-2 border-danger pl-3 font-mono text-xs text-danger">
            {(save.error as Error).message}
          </p>
        )}
        <div className="flex flex-wrap gap-2 border-t border-line pt-4">
          <Button onClick={() => save.mutate()} disabled={save.isPending}>
            {save.isPending ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
            Salvar regra
          </Button>
          <Button variant="ghost" onClick={onDone}>
            <X size={16} /> Cancelar
          </Button>
          {rule && (
            <Button
              variant="destructive"
              onClick={() => remove.mutate()}
              disabled={remove.isPending}
            >
              <Trash2 size={16} /> Excluir
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}
