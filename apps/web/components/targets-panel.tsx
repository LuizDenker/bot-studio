'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/lib/api';
import { FORMAT_LABELS, type TargetDTO } from '@/lib/types';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Input, Label, Textarea } from './ui/input';
import { Select } from './ui/select';

const KINDS = Object.keys(FORMAT_LABELS) as Array<keyof typeof FORMAT_LABELS>;

export function TargetsPanel({ botId, targets }: { botId: string; targets: TargetDTO[] }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<(typeof KINDS)[number]>('M3U8');
  const [config, setConfig] = useState('{\n  "fileName": "playlist.m3u8"\n}');
  const [accountId, setAccountId] = useState('');
  const [error, setError] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: () => {
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(config) as Record<string, unknown>;
      } catch {
        throw new Error('Config JSON inválido');
      }
      return api.addTarget(botId, {
        name,
        kind,
        config: parsed,
        accountId: accountId.trim() || null,
      });
    },
    onSuccess: async () => {
      setName('');
      setAccountId('');
      setError(null);
      await queryClient.invalidateQueries({ queryKey: ['targets', botId] });
    },
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.deleteTarget(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['targets', botId] });
    },
  });

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-line pb-3">
        <div className="flex flex-wrap items-baseline gap-3">
          <span className="index-no text-accent">02</span>
          <h2 className="section-title">Destinos</h2>
          <span className="section-count">{targets.length}</span>
          <span className="meta-line">formato → configuração</span>
        </div>
      </div>

      {targets.length === 0 && (
        <p className="empty-note">
          Nenhum destino configurado. Adicione um formato abaixo para publicar a saída.
        </p>
      )}

      {targets.length > 0 && (
        <div className="border-t border-line">
          {targets.map((target) => (
            <div
              key={target.id}
              className="flex flex-wrap items-center justify-between gap-3 border-b border-line py-4"
            >
              <div className="space-y-1">
                <p className="text-base font-semibold">{target.name}</p>
                <p className="font-mono text-xs text-muted wrap-anywhere">
                  {JSON.stringify(target.config)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Badge tone="info">{FORMAT_LABELS[target.kind]}</Badge>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Excluir destino ${target.name}`}
                  onClick={() => remove.mutate(target.id)}
                  disabled={remove.isPending}
                >
                  <Trash2 size={15} className="text-danger" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="control-deck py-2">
        <div className="min-w-0 space-y-2">
          <Label htmlFor="target-name">Nome</Label>
          <Input
            id="target-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Playlist semanal"
          />
        </div>
        <div className="min-w-0 space-y-2">
          <Label htmlFor="target-kind">Formato</Label>
          <Select
            id="target-kind"
            value={kind}
            onChange={(event) => setKind(event.target.value as (typeof KINDS)[number])}
          >
            {KINDS.map((value) => (
              <option key={value} value={value}>
                {FORMAT_LABELS[value]}
              </option>
            ))}
          </Select>
        </div>
        <div className="min-w-0 space-y-2">
          <Label htmlFor="target-account">Conta conectada (ID, opcional)</Label>
          <Input
            id="target-account"
            value={accountId}
            onChange={(event) => setAccountId(event.target.value)}
            placeholder="Deixe vazio para usar a padrão"
          />
        </div>
        <div className="min-w-0 space-y-2 sm:col-span-2">
          <Label htmlFor="target-config">Configuração (JSON)</Label>
          <Textarea
            id="target-config"
            value={config}
            onChange={(event) => setConfig(event.target.value)}
            rows={4}
            spellCheck={false}
          />
        </div>
        <div className="sm:col-span-2">
          <Button
            onClick={() => {
              setError(null);
              create.mutate();
            }}
            disabled={!name.trim() || create.isPending}
          >
            {create.isPending ? (
              <Loader2 size={16} className="animate-spin" />
            ) : (
              <Plus size={16} />
            )}
            Adicionar destino
          </Button>
          {(error ?? create.isError) && (
            <p className="mt-2 border-l-2 border-danger pl-3 font-mono text-xs text-danger">
              {error ?? (create.error as Error).message}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
