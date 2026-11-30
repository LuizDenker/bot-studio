import type {
  BotRepository,
  BotService,
  ItemRepository,
  RuleRepository,
  RunEventRepository,
  RunRepository,
  SubscriptionRepository,
  TargetRepository,
  UserRepository,
} from '@bothub/core';
import type { TriggerType } from '@bothub/shared';
import type { FastifyServerOptions } from 'fastify';
import type { Redis } from 'ioredis';
import type { OAuthClientFactory } from './oauth-client';
import type { OAuthNonceStore } from './oauth-nonce';
import type { WebhookReplayGuard } from '../routes/webhook-replay';
import type { OAuthAccountStore, SessionStore } from './stores';

export interface AppOptions {
  /** Ambiente injetado para permitir testar o comportamento de produção sem mutar process.env. */
  nodeEnv?: string;
  logger?: FastifyServerOptions['logger'];
  sessionStore?: SessionStore;
  oauthStore?: OAuthAccountStore;
  oauthClientFactory?: OAuthClientFactory;
  spotifyOAuthClientFactory?: () => import('./oauth-client').OAuthClient;
  getEncryptionKey?: () => Buffer;
  stateSecret?: string;
  publicBaseUrl?: string;
  cookieSecure?: boolean;
  /** Habilita explicitamente `/auth/dev-session`; nunca efetivo em produção. */
  allowDevSession?: boolean;
  /** Cliente Redis compartilhado; quando presente, viabiliza stores de nonce/jti entre instâncias. */
  redis?: Redis;
  /** Store de nonces anti-CSRF do login OAuth. */
  oauthNonceStore?: OAuthNonceStore;
  bots?: BotRepository;
  rules?: RuleRepository;
  runs?: RunRepository;
  events?: RunEventRepository;
  items?: ItemRepository;
  users?: UserRepository;
  subscriptions?: SubscriptionRepository;
  targets?: TargetRepository;
  botService?: BotService;
  enqueueManualRun?: (input: {
    runId: string;
    ruleId: string;
    trigger?: TriggerType;
  }) => Promise<void>;
  webhookSecret?: string;
  webhookRequireJti?: boolean;
  webhookReplayGuard?: WebhookReplayGuard;
  readinessProbes?: Record<string, () => Promise<boolean> | boolean>;
}
