# Hub de Bots — Música & Podcasts

Plataforma para criar, publicar e executar bots de curadoria que adicionam músicas e episódios a playlists, arquivos e feeds.

## O que está aqui

- [`docs/ESPECIFICACAO_TECNICA.md`](docs/ESPECIFICACAO_TECNICA.md) — especificação completa: stack, domínio, schema Prisma, contratos de API, pipeline de workers, integrações (YouTube Data API v3, Podcast Index, iTunes, RSS/OPML, M3U/XSPF), segurança, estrutura do monorepo e 9 prompts prontos para executar no OpenCode.
- [`docs/FASE_0_SEGURANCA.md`](docs/FASE_0_SEGURANCA.md) — mudanças arquiteturais da Fase 0 (login OAuth real, isolamento cross-tenant, cookies e hardening de dependências).
- [`docs/CHECKLIST_PRODUCAO.md`](docs/CHECKLIST_PRODUCAO.md) — auditoria final e checklist de release (Etapa 3): pré-deploy, smoke tests, monitoramento e rollback.
- `.env.example` — variáveis de ambiente necessárias.
- **Fases 1 a 9, Fase 0 de segurança e Etapas 1 a 9 de auditoria/design** implementadas: monorepo pnpm, Fastify 5, Prisma, BullMQ, Next.js, Docker Compose, Vitest, domínio, OAuth YouTube/Spotify, providers de descoberta, workers, formatos de saída, frontend do hub, estúdio visual, timeline de execuções, documentação OpenAPI/Swagger UI, contenção de segurança, integridade/concorrência, checklist de release, observabilidade com `/metrics`, checagem de release local, vitrine com halo/voz por personalidade, ficha de bot com sumário, barra rápida e tokens de forma/elevação, paleta de comandos `Ctrl/⌘+K` e execuções ao vivo por SSE com fallback para polling.

## Começando

```powershell
cp .env.example .env
corepack pnpm install
corepack pnpm test
corepack pnpm typecheck
docker compose up -d
curl http://localhost:3001/health
```

Os scripts do `package.json` já usam `corepack pnpm`, então funcionam mesmo sem `pnpm` instalado globalmente. Se preferir digitar apenas `pnpm`, rode `corepack enable` uma vez (pode exigir permissão de administrador no Windows).

Abra a especificação e execute os prompts da **seção 10** no OpenCode, um por vez. Fases 1 a 9 e a Fase 0 de segurança já estão prontas. Banco e seed:

```powershell
corepack pnpm db:generate
corepack pnpm db:migrate --name init
corepack pnpm db:seed
```

Para OAuth, preencha `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, `YOUTUBE_REDIRECT_URI`, `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET`, `SPOTIFY_REDIRECT_URI`, `SESSION_SECRET`, `TOKEN_ENCRYPTION_KEY` (32 bytes em base64, ex.: `openssl rand -base64 32`) e `PUBLIC_BASE_URL` no `.env`. Para **entrar** use `GET /api/v1/auth/login/youtube` ou `GET /api/v1/auth/login/spotify`; o callback cria a sessão e redireciona para `/bots`. Para apenas **conectar** uma conta ao usuário já autenticado, use `GET /api/v1/oauth/youtube/start`, `/oauth/youtube/callback`, `POST /oauth/youtube/refresh` e, para a Spotify, `GET /api/v1/auth/spotify`, `/auth/spotify/callback`, `POST /auth/spotify/refresh` — todos com PKCE S256, state HMAC e tokens criptografados. `GET /connections` lista as contas e `DELETE /connections/{provider}` aceita `youtube` ou `spotify` (revogação remota best-effort apenas no YouTube). A descoberta usa `GET https://api.spotify.com/v1/search?type=track,episode` com client credentials; a escrita usa `POST /v1/playlists/{id}/items` com URIs `spotify:track:*`/`spotify:episode:*`. Configure também `YOUTUBE_API_KEY` (opcional), `PODCAST_INDEX_API_KEY`/`PODCAST_INDEX_API_SECRET` e `REDIS_URL` (sem Redis, o cache usa memória). Regras `spotify.search` e destinos `SPOTIFY_PLAYLIST` são reconhecidos pelo motor e pelo worker. Para monitorar canais, use a regra `youtube.channel` com `channelId` (ou `channelIds`) e `source: 'feed'` (padrão, sem cota) ou `'api'`/`'auto'` com `YOUTUBE_API_KEY`; os vídeos do feed `videos.xml` ou de `channels.list`/`playlistItems.list` viram `CanonicalItem` e seguem para os mesmos destinos.

Ajuste `DATABASE_URL` em `.env` para o seu Postgres (o valor de `.env.example` é apenas um exemplo). O fluxo fica completo: clonar preset → conectar player → executar bot → baixar playlist ou assinar feed. A UI também oferece modelos rápidos (`Radar de Lançamentos`, `Digest de Podcasts` e `Espelho para Playlist`) em `apps/web/lib/bot-presets.ts`: o usuário escolhe o modelo, preenche só o campo essencial (termo, URL do feed ou channel ID) e o bot é criado com a regra já configurada; o modo manual/avançado continua disponível.

## Documentação da API (Swagger)

Com a API rodando na porta 3001:

| Recurso                     | URL                                  |
| --------------------------- | ------------------------------------ |
| Swagger UI interativa       | `http://localhost:3001/docs`         |
| Especificação usada pela UI | `http://localhost:3001/docs/json`    |
| Especificação OpenAPI 3.1.0 | `http://localhost:3001/openapi.json` |

A especificação cobre health, auth/OAuth e conexões, webhooks assinados, catálogo, bots/regras/targets, execuções, assinaturas e feeds. Para disparar uma regra com trigger `WEBHOOK`, use `POST /webhooks/{provider}` com `x-bothub-timestamp` e `x-bothub-signature: sha256=<hmac>` calculado sobre o corpo bruto com `webhook:${WEBHOOK_SECRET}`; o payload mínimo é `{ "ruleId": "...", "jti": "<id-unico>" }` (`jti` obrigatório em produção, opcional em dev; entregas repetidas são rejeitadas via Redis compartilhado entre instâncias). Rotas autenticadas usam o cookie `bothub_session`; em desenvolvimento você pode obter um com `POST /api/v1/auth/dev-session` **apenas quando** `DEV_SESSION_ENABLED=true` (rota sempre indisponível em produção). Os assets da UI são servidos pelos plugins `@fastify/swagger`/`@fastify/swagger-ui`, sem CDN. Os rewrites do Next.js cobrem `/api/v1/*`, `/feeds/*`, `/health` e `/health/ready`; para a documentação use a porta 3001 diretamente.

A telemetria é opcional: cada evento do motor gera um span com `ruleId`/`runId`/`botId` e contadores de execuções, alertas e pausas por cota. Requisições HTTP também viram spans `http.request` com método, template da rota, status, duração e `requestId` — sem registrar a query string. Falhas (`FAILED`) e cota excedida aparecem como logs estruturados `{"event":"alert",...}`. Para exportar via OTLP/HTTP, defina `OTEL_EXPORTER_OTLP_ENDPOINT` (por exemplo, `http://localhost:4318`); sem ela a aplicação roda sem exportador. Independentemente do coletor, `GET /metrics` expõe contadores e histogramas em formato Prometheus (`bothub_http_requests_total`, `bothub_http_request_duration_ms`, `bothub_run_events_total`, `bothub_run_alerts_total`, `bothub_run_quota_pauses_total`).

## Verificação e CI

```powershell
corepack pnpm verify
```

O comando roda `typecheck`, `lint`, `test` e `build` em sequência. Para incluir a auditoria de dependências, use `corepack pnpm verify:release`. Para validar a preparação de release local, use `corepack pnpm release:check`: ele confere variáveis obrigatórias (sem exibir valores), `.dockerignore`, Dockerfiles do Compose, `docker compose config` quando o Docker existir, `prisma migrate status` contra o Postgres local e depois roda `verify:release`. O smoke HTTP é opcional via `RELEASE_SMOKE_URL` e aceita somente `localhost`/`127.0.0.1`. O mesmo conjunto de verificação (com `pnpm audit --audit-level moderate`) é executado por `.github/workflows/ci.yml` em Node 22 + pnpm 12.23.0, com `prisma generate` antes do typecheck e `pnpm test:ci` para saída verbosa dos testes.

### Etapa 2 — integridade e concorrência

As migrações locais `20261129233000_integridade_concorrencia` e `20261130003000_run_started_at_without_default` adicionaram `Target.ownerUserId`, `Item.scopeKey`, `Run.queuedAt`/`startedAt`, os status `LOCKED`/`DISABLED`/`QUOTA_PAUSED`, a tabela `RunOutbox` e índices compostos — sem remover linhas. O motor reserva a `occurrence` como `PENDING` antes do efeito externo, renova a trava por token e usa transação/outbox para gravar Run + evento + publicação atomicamente. A reconciliação de `PENDING` é conservadora: só confirma quando o adaptador consegue verificar o efeito; nunca reenvia automaticamente. Itens são deduplicados por `ownerUserId:fingerprint`, e feeds/assinaturas têm limite explícito de itens. Listagens de runs/events aceitam `limit` e `cursor`.

Para validar contra os serviços locais (nada é executado contra produção):

```powershell
corepack pnpm --filter @bothub/api exec dotenv -e ../../.env -- prisma migrate deploy
$env:DATABASE_URL = 'postgresql://bot:bot@localhost:5432/bothub'
$env:REDIS_URL = 'redis://localhost:6379'
$env:RUN_INTEGRATION_TESTS = '1'
corepack pnpm exec vitest run apps/api/test/prisma-integration.test.ts apps/api/test/redis-integration.test.ts
```

Sem `RUN_INTEGRATION_TESTS=1` e `DATABASE_URL`, o teste Prisma permanece pulado; o teste Redis permanece pulado sem `REDIS_URL`. Nenhum segredo ou banco de produção é necessário.

## Saúde e produção

- `GET /health` é o **liveness** da API (processo vivo, sem depender de banco).
- `GET /health/ready` é o **readiness**: consulta Postgres e Redis e responde `503` com o detalhe de cada dependência quando algo falha. O healthcheck do Compose usa essa rota, e o Next a expõe pelo mesmo rewrite.
- Com `NODE_ENV=production`, a API e o worker falham no boot se `DATABASE_URL`, `REDIS_URL`, `SESSION_SECRET`, `WEBHOOK_SECRET`, `TOKEN_ENCRYPTION_KEY`, `PUBLIC_BASE_URL`, `CORS_ORIGIN`, `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, `YOUTUBE_REDIRECT_URI`, `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET` ou `SPOTIFY_REDIRECT_URI` estiverem ausentes/inválidos. Secrets precisam ter valor real (placeholders são rejeitados), `SESSION_SECRET`/`WEBHOOK_SECRET` devem ter ao menos 32 caracteres e ser distintos; URLs públicas, CORS e redirect URIs devem usar `https`. `DEV_SESSION_ENABLED` não pode ser `true` em produção. O cookie de sessão também é `secure` por padrão. Os placeholders de `.env.example` servem apenas para desenvolvimento local.
- `docker compose up -d --build` sobe Postgres, Redis, API, worker e web. A web roda em `http://localhost:3000` com `API_ORIGIN=http://api:3001` resolvido no build do Next; a API usa o `CORS_ORIGIN` configurado. API e worker usam `NODE_ENV=development` no Compose local para combinar com `PUBLIC_BASE_URL=http://localhost:3000` e os placeholders de secrets; a validação estrita de produção continua valendo fora do Compose.

## Decisões rápidas

- **API:** Fastify 5 + Zod (com `@fastify/cookie`, `@fastify/cors`, `@fastify/rate-limit`, `@fastify/swagger` e `@fastify/swagger-ui`). **Filas:** BullMQ + Redis. **DB:** PostgreSQL + Prisma.
- **Front:** Next.js App Router + Tailwind. **Auth:** OAuth 2.0 com PKCE, tokens criptografados via AES-256-GCM.
- **Saídas:** YouTube playlist, `.m3u`/`.m3u8`, `.xspf`, RSS 2.0 (itunes/podcast) e OPML.

## Estrutura

```text
apps/api        Fastify + Prisma + BullMQ
apps/web        Next.js App Router + Tailwind
packages/core   domínio, regras Zod, fingerprint, engine
packages/shared tipos e contratos compartilhados
packages/adapters  YouTube, M3U, XSPF, RSS, OPML
packages/formats   serializadores
```
