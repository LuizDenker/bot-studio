import type { FastifyInstance } from 'fastify';

/** Espelho legível da especificação servida pela Swagger UI em `/docs/json`. */
export async function openApiRoutes(app: FastifyInstance): Promise<void> {
  app.get('/openapi.json', async (_request, reply) =>
    reply.type('application/json; charset=utf-8').send(app.swagger()),
  );
}
