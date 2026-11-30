import { z } from 'zod';

/**
 * Schemas das regras aceitas pelo motor. Vivem em `shared` para que API e
 * frontend validem exatamente o mesmo JSON.
 */
export const triggerSchema = z
  .object({
    type: z.enum(['CRON', 'MANUAL', 'WEBHOOK']).default('CRON'),
    cron: z.string().regex(/^(\S+\s+){4}\S+$/, 'cron deve ter 5 campos').optional(),
    tz: z.string().min(1).default('America/Sao_Paulo'),
  })
  .superRefine((value, ctx) => {
    if (value.type === 'CRON' && !value.cron) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'cron é obrigatório quando type = CRON',
        path: ['cron'],
      });
    }
  });

const youtubeFiltersSchema = z
  .object({
    minDurationSec: z.number().int().nonnegative().optional(),
    maxDurationSec: z.number().int().positive().optional(),
    excludeTerms: z.array(z.string().min(1)).default([]),
    allowShorts: z.boolean().default(true),
  })
  .prefault({});

const youtubeSearchRule = z.object({
  type: z.literal('youtube.search'),
  trigger: triggerSchema,
  params: z.object({
    query: z.string().min(1),
    publishedAfter: z.string().optional(),
    regionCode: z.string().length(2).optional(),
    order: z
      .enum(['date', 'rating', 'relevance', 'title', 'videoCount', 'viewCount'])
      .default('date'),
    maxResults: z.number().int().min(1).max(50).default(25),
    filters: youtubeFiltersSchema,
  }),
});

const youtubeChannelRule = z.object({
  type: z.literal('youtube.channel'),
  trigger: triggerSchema,
  params: z
    .object({
      channelId: z.string().min(2).optional(),
      channelIds: z.array(z.string().min(2)).min(1).optional(),
      source: z.enum(['feed', 'api', 'auto']).default('feed'),
      publishedAfter: z.string().optional(),
      maxResults: z.number().int().min(1).max(50).default(25),
      enrichDurations: z.boolean().default(false),
      filters: youtubeFiltersSchema,
    })
    .refine((params) => Boolean(params.channelId || params.channelIds?.length), {
      message: 'channelId ou channelIds é obrigatório',
      path: ['channelId'],
    }),
});

const podcastWatchRule = z.object({
  type: z.literal('podcast.watch'),
  trigger: triggerSchema,
  params: z.object({
    feedUrl: z.string().url(),
    since: z.enum(['lastRun', 'all']).default('lastRun'),
    maxPerRun: z.number().int().min(1).max(100).default(10),
    filters: z
      .object({
        minDurationSec: z.number().int().nonnegative().optional(),
        requireEnclosure: z.boolean().default(true),
      })
      .prefault({}),
  }),
});

const podcastDiscoverRule = z.object({
  type: z.literal('podcast.discover'),
  trigger: triggerSchema,
  params: z.object({
    term: z.string().min(1),
    source: z.enum(['podcast_index', 'itunes', 'both']).default('both'),
    maxResults: z.number().int().min(1).max(50).default(25),
  }),
});

const rssAggregateRule = z.object({
  type: z.literal('rss.aggregate'),
  trigger: triggerSchema,
  params: z.object({
    feeds: z.array(z.string().url()).min(1),
    maxPerFeed: z.number().int().min(1).max(100).default(10),
  }),
});

const spotifySearchRule = z.object({
  type: z.literal('spotify.search'),
  trigger: triggerSchema,
  params: z.object({
    query: z.string().min(1),
    type: z.enum(['TRACK', 'EPISODE', 'BOTH']).default('BOTH'),
    market: z.string().length(2).default('BR'),
    maxResults: z.number().int().min(1).max(50).default(25),
    filters: z
      .object({
        minDurationSec: z.number().int().nonnegative().optional(),
        excludeTerms: z.array(z.string().min(1)).default([]),
      })
      .prefault({}),
  }),
});

export const ruleInputSchema = z.discriminatedUnion('type', [
  youtubeSearchRule,
  youtubeChannelRule,
  podcastWatchRule,
  podcastDiscoverRule,
  rssAggregateRule,
  spotifySearchRule,
]);

export type RuleInput = z.infer<typeof ruleInputSchema>;
export type RuleType = RuleInput['type'];

export const RULE_TYPES: RuleType[] = [
  'youtube.search',
  'youtube.channel',
  'podcast.watch',
  'podcast.discover',
  'rss.aggregate',
  'spotify.search',
];
