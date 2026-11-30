import type { FastifyInstance, FastifyReply } from 'fastify';
import Redis from 'ioredis';
import { prisma } from '../db';
import { env } from '../env';

export type ReadinessProbe = () => Promise<boolean> | boolean;

export interface ReadinessCheck {
  status: 'ok' | 'error';
  latencyMs: number;
  error?: string;
}

interface HealthOptions {
  /** Permite testar a rota sem Postgres/Redis reais. */
  readinessProbes?: Record<string, ReadinessProbe>;
}

async function databaseProbe(): Promise<boolean> {
  await prisma.$queryRaw`SELECT 1`;
  return true;
}

async function redisProbe(): Promise<boolean> {
  const client = new Redis(env.redisUrl, {
    lazyConnect: true,
    connectTimeout: 1000,
    maxRetriesPerRequest: 1,
    retryStrategy: () => null,
  });

  try {
    await client.connect();
    return (await client.ping()) === 'PONG';
  } finally {
    client.disconnect();
  }
}

export async function healthRoutes(
  app: FastifyInstance,
  options: HealthOptions = {},
): Promise<void> {
  // Liveness: responde mesmo se dependências estiverem instáveis.
  app.get('/health', async () => ({
    status: 'ok',
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
  }));

  const probes = options.readinessProbes ?? {
    database: databaseProbe,
    redis: redisProbe,
  };

  // Readiness: usada pelo Compose/orquestrador antes de liberar tráfego.
  app.get('/health/ready', async (_request, reply: FastifyReply) => {
    const checks: Record<string, ReadinessCheck> = {};

    await Promise.all(
      Object.entries(probes).map(async ([name, probe]) => {
        const startedAt = Date.now();
        try {
          const ok = await probe();
          checks[name] = ok
            ? { status: 'ok', latencyMs: Date.now() - startedAt }
            : {
                status: 'error',
                latencyMs: Date.now() - startedAt,
                error: 'dependência indisponível',
              };
        } catch (error) {
          // Detalhes ficam apenas no log interno: a rota é pública e não deve
          // revelar hosts, portas ou mensagens do Prisma/ioredis.
          app.log.error({ err: error, probe: name }, 'readiness probe falhou');
          checks[name] = {
            status: 'error',
            latencyMs: Date.now() - startedAt,
            error: 'dependência indisponível',
          };
        }
      }),
    );

    const ready = Object.values(checks).every((check) => check.status === 'ok');
    return reply.code(ready ? 200 : 503).send({
      status: ready ? 'ok' : 'degraded',
      checks,
    });
  });
}
