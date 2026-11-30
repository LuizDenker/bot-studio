import type { BotService } from '@bothub/core';
import { findPreset, listPresets } from '@bothub/core';
import { CATALOG_FORMATS } from '@bothub/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { HttpError } from '../auth/errors';
import type { SessionStore } from '../auth/stores';
import { requireSession } from './auth';

export interface CatalogRoutesOptions {
  sessionStore: SessionStore;
  botService: BotService;
}

const querySchema = z.object({
  q: z.string().max(120).optional(),
  type: z.enum(['YOUTUBE', 'PODCAST', 'RSS']).optional(),
  format: z.enum(CATALOG_FORMATS).optional(),
});

interface SlugParams {
  slug?: string;
}

export async function catalogRoutes(app: FastifyInstance, options: CatalogRoutesOptions) {
  app.get('/catalog', async (request) => {
    const query = querySchema.safeParse(request.query);
    if (!query.success) throw new HttpError(400, 'Filtros inválidos');

    const presets = listPresets(query.data).map((preset) => ({
      id: preset.id,
      slug: preset.slug,
      name: preset.name,
      description: preset.description ?? null,
      category: preset.category,
      timezone: preset.timezone ?? 'America/Sao_Paulo',
      personality: preset.personality,
      formats: [...new Set(preset.targets.map((target) => target.kind))],
      ruleTypes: preset.rules.map(
        (rule) => (rule.input as { type?: string } | undefined)?.type ?? 'unknown',
      ),
      ruleCount: preset.rules.length,
      targetCount: preset.targets.length,
    }));

    return { presets };
  });

  app.post('/catalog/:slug/clone', async (request, reply) => {
    const session = await requireSession(request, options.sessionStore);
    const { slug } = request.params as SlugParams;
    if (!slug) throw new HttpError(400, 'slug obrigatório');
    const preset = findPreset(slug);
    if (!preset) throw new HttpError(404, 'Preset não encontrado');

    const bot = await options.botService.clonePreset(session.userId, preset);
    return reply.code(201).send({ bot });
  });
}
