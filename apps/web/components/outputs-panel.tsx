'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, Download, Loader2, Rss, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { SUBSCRIPTION_FORMATS, type SubscriptionFormat } from '@bothub/formats';
import { api, feedUrl } from '@/lib/api';
import { FORMAT_LABELS, type SubscriptionDTO } from '@/lib/types';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Label } from './ui/input';
import { Select } from './ui/select';

const KINDS = SUBSCRIPTION_FORMATS;

export function OutputsPanel({
  botId,
  subscriptions,
}: {
  botId: string;
  subscriptions: SubscriptionDTO[];
}) {
  const queryClient = useQueryClient();
  const [format, setFormat] = useState<SubscriptionFormat>('RSS_FEED');
  const [copied, setCopied] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: () => api.createSubscription(botId, format),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['subscriptions', botId] });
    },
  });

  const revoke = useMutation({
    mutationFn: (id: string) => api.revokeSubscription(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['subscriptions', botId] });
    },
  });

  async function copy(token: string) {
    const url = `${window.location.origin}${feedUrl(token, 'RSS_FEED')}`;
    await navigator.clipboard.writeText(url);
    setCopied(token);
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-line pb-3">
        <div className="flex flex-wrap items-baseline gap-3">
          <span className="index-no text-accent">04</span>
          <h2 className="section-title">Saídas e assinaturas</h2>
          <span className="section-count">{subscriptions.length}</span>
          <span className="meta-line">token → feed / playlist</span>
        </div>
      </div>
      <p className="meta-line max-w-2xl">
        Cada token é uma credencial pública: quem tiver a URL pode assinar ou baixar os arquivos.
      </p>

      {subscriptions.length === 0 && (
        <p className="empty-note">
          Gere um link para poder baixar playlists ou assinar o feed.
        </p>
      )}

      {subscriptions.length > 0 && (
        <div className="border-t border-line">
          {subscriptions.map((subscription) => (
            <div key={subscription.id} className="space-y-3 border-b border-line py-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-baseline gap-3">
                  <Badge tone={subscription.revoked ? 'danger' : 'success'}>
                    {subscription.revoked ? 'Revogado' : 'Ativo'}
                  </Badge>
                  <code className="font-mono text-xs text-muted wrap-anywhere">
                    {subscription.token}
                  </code>
                </div>
                {!subscription.revoked && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => revoke.mutate(subscription.id)}
                    disabled={revoke.isPending}
                  >
                    <Trash2 size={14} /> Revogar
                  </Button>
                )}
              </div>
              {!subscription.revoked && (
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                  {(['RSS_FEED', 'M3U8', 'XSPF', 'OPML'] as SubscriptionFormat[]).map((kind) => (
                    <a
                      key={kind}
                      href={feedUrl(subscription.token, kind)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 border-b border-line pb-0.5 font-mono text-micro uppercase tracking-widest text-ink transition-colors hover:border-accent hover:text-accent"
                    >
                      <Download size={13} />
                      {kind === 'RSS_FEED' ? <Rss size={13} /> : null}
                      {FORMAT_LABELS[kind]}
                    </a>
                  ))}
                  <Button variant="ghost" size="sm" onClick={() => copy(subscription.token)}>
                    {copied === subscription.token ? (
                      <Check size={14} className="text-success" />
                    ) : (
                      <Copy size={14} />
                    )}
                    Copiar RSS
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="control-deck py-2">
        <div className="min-w-0 space-y-2">
          <Label htmlFor="subscription-format">Novo link</Label>
          <Select
            id="subscription-format"
            value={format}
            onChange={(event) => setFormat(event.target.value as SubscriptionFormat)}
          >
            {KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {FORMAT_LABELS[kind]}
              </option>
            ))}
          </Select>
        </div>
        <Button onClick={() => create.mutate()} disabled={create.isPending}>
          {create.isPending ? (
            <Loader2 size={16} className="animate-spin" />
          ) : (
            <Rss size={16} />
          )}
          Gerar link
        </Button>
      </div>
      {create.isError && (
        <p className="border-l-2 border-danger pl-3 font-mono text-xs text-danger">
          {(create.error as Error).message}
        </p>
      )}
    </section>
  );
}
