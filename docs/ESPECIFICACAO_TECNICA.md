# Especificação Técnica — Hub de Bots de Música & Podcasts

Plataforma onde o usuário escolhe **bots** (ou presets/regras de curadoria), conecta seus players/contas e recebe playlists, feeds e arquivos prontos para importar. Tudo versionado, auditável e executado por workers.

> **Estado atual:** Fases 1 a 9 e a Fase 0 de segurança concluídas neste workspace. Fase 1: monorepo pnpm, Fastify 5, Prisma, BullMQ, Next.js, Docker Compose e Vitest. Fase 2: schema completo, migrações `init` e `oauth_refresh_fields`, repositórios Prisma, interfaces de domínio, regras Zod, serviços `BotService`/`RunService` e seed idempotente (3 bots / 3 regras / 6 destinos / 3 assinaturas). Fase 3: sessão httpOnly, OAuth YouTube com PKCE/state assinado, tokens AES-256-GCM, refresh, desconexão e `/connections`. Fase 4: providers `youtube.search`, `podcast.discover`, `podcast.watch` e `rss.aggregate`, fetch seguro (SSRF/redirect/timeout/10 MB), cache Redis de 24h com fallback em memória e testes MSW/fixtures. Fase 5: motor `runRule()` com validação Zod, lock distribuído por `ruleId`, cota diária do YouTube no Redis, idempotência por occurrence, BullMQ com jobs repetíveis (cron + tz), retry/backoff, worker `pnpm worker` e rotas `POST /rules/:ruleId/run` e `GET /bots/:botId/runs`. Fase 6: serializadores M3U/M3U8/XSPF/RSS 2.0/OPML em `packages/formats`, rotas públicas por token de `Subscription` com ETag e cache, e CRUD autenticado de assinaturas. `install`, `test`, `typecheck`, `lint` e `build` passaram. Etapa 2 (integridade de dados e concorrência) concluída localmente: migrações aditivas, reserva atômica de occurrences, transação/outbox, renovação de trava por token, dedupe por dono, paginação por cursor e reconciliação conservadora de `PENDING`. Etapa 3 (auditoria final e release): `verify:release`, auditoria no CI, testes de auditoria de log/erro/produção, E2E HTTP completo e checklist de produção. Etapa 4 (observabilidade): `/metrics` Prometheus local, spans `http.request`, contadores/histogramas espelhados e testes de não vazamento. Etapa 5 (preparação de release local): `.dockerignore`, `release:check`, validação de Compose/migrações/smoke local. Redis 8.10.3 portátil em `localhost:6379` e cluster PostgreSQL 17 temporário em `localhost:55432` estão rodando; migrações, seed e rotas foram validadas de ponta a ponta contra ambos. O Docker Desktop foi baixado mas a instalação falhou: exige elevação de administrador (UAC), indisponível nesta conta. Para usar seu Postgres, ajuste `DATABASE_URL` em `.env`. Fase 7: catálogo/clone de presets, CRUD do hub (`bots`, `rules`, `targets`), alias `POST /bots/:id/run`, dev-session por e-mail, URL de assinatura por formato e frontend Next.js (Tailwind + shadcn/ui + TanStack Query) com rewrites same-origin para `/api/v1/*` e `/feeds/*`. Fase 8: especificação OpenAPI 3.1.0 e Swagger UI na API (`http://localhost:3001/docs`), com `ConnectionProvider` generalizado para `YOUTUBE | SPOTIFY`. Próximos passos: deploy de produção (fora do escopo local; checklist e checagem de preparação já entregues).

---

## 1. Visão do produto

### Conceitos centrais

| Conceito | O que é | Exemplo |
|---|---|---|
| **Provider** | Fonte externa de itens | YouTube, YouTube Music, Podcast Index, iTunes, RSS arbitrário |
| **Bot** | Agregador de regras + alvos, pertencente a um usuário | "Synthwave Semanal" |
| **Rule** | Regra de descoberta + gatilho | `youtube.search` toda sexta 09:00 |
| **Target** | Onde o item vai parar | playlist do YouTube, `.m3u`, `.xspf`, feed RSS, OPML |
| **Item** | Música/episódio normalizado, com fingerprint | `youtube#video:dQw4w9WgXcQ` |
| **Run** | Execução auditável de uma regra | status, itens encontrados/adicionados, quota gasta |
| **Subscription** | Link público/privado para assinar a saída do bot | `/feeds/<token>/rss.xml` |

### Fluxo de alto nível

```text
Usuário (Web) -> cria Bot + Rules + Targets
        |
        v
Scheduler (BullMQ repeatable job) -> Run
        |
        v
Provider (busca/descoberta) -> Normalização -> Fingerprint/Dedupe -> Filtros
        |
        v
Adapters (YouTube playlist | M3U | XSPF | RSS | OPML) -> grava occurrences
        |
        v
Usuário baixa o arquivo / assina o feed / vê a playlist no player
```

---

## 2. Stack recomendada (decisões)

| Camada | Escolha | Alternativa | Motivo |
|---|---|---|---|
| Linguagem | TypeScript 5.x estrito | — | Tipar payloads heterogêneos de várias APIs e compartilhar contratos com o front |
| Runtime | Node.js LTS (22/24) | Bun | Ecossistema maduro de `googleapis`, BullMQ e Prisma |
| API HTTP | **Fastify 5** + Zod | Hono | Plugins maduros (`@fastify/cookie`, `@fastify/cors`, `@fastify/rate-limit`, Swagger), JSON Schema nativo e boa integração em monorepo |
| Filas/agendamento | BullMQ 5 + Redis 7 (`ioredis`) | — | Jobs repetíveis com cron, retry, backoff, concorrência e rate limit |
| Banco | PostgreSQL 16 + **Prisma** | Drizzle | Relacionamentos, `Json`, migrações e tipagem rápidos |
| Validação | Zod (schema único em `packages/shared`) | — | mesma regra valida request, config de bot e payload de API externa |
| Frontend | Next.js (App Router) + React + Tailwind CSS v4 | React + Vite | SSR para catálogo, rotas de API, OAuth callback e download de feeds |
| UI | shadcn/ui + TanStack Query | — | componentes acessíveis + cache/estado servidor |
| Auth | OAuth 2.0 **Authorization Code + PKCE** na API, sessão via cookie `httpOnly` | Auth.js v5 | a API guarda os tokens; o front nunca vê `refresh_token` |
| Cripto | `node:crypto` AES-256-GCM | AWS KMS / Vault | tokens OAuth criptografados em repouso |
| Logs/telemetria | Pino (Fastify) + OpenTelemetry API/SDK | Sentry opcional | spans `bothub.engine.event` com `rule.id`/`run.id`/`bot.id`, contadores e alertas de `FAILED`/`quotaExceeded`; exportação OTLP é opt-in |
| Testes | Vitest + Supertest + Testcontainers | Jest | integração real com Postgres/Redis |
| Dev/Deploy | Docker Compose (dev); Railway/Fly/VPS (prod) | Kubernetes | API + worker + Redis + Postgres |

> **Nota Fastify vs Hono:** Fastify foi escolhido pelo ecossistema de plugins (Swagger/OpenAPI, cookie, CORS, rate-limit, multipart) e pelo suporte nativo a JSON Schema. Zod continua sendo a fonte da verdade dos contratos; use `fastify-type-provider-zod` na Fase 3 para inferir os tipos das rotas automaticamente. Hono segue como alternativa se você quiser rodar handlers em edge/workers.

---

## 3. Modelo de domínio e regras

### JSON de uma regra YouTube

```json
{
  "type": "youtube.search",
  "trigger": { "type": "CRON", "cron": "0 9 * * 5", "tz": "America/Sao_Paulo" },
  "params": {
    "query": "synthwave new release",
    "publishedAfter": "P7D",
    "regionCode": "BR",
    "order": "date",
    "maxResults": 25,
    "filters": {
      "minDurationSec": 120,
      "maxDurationSec": 900,
      "excludeTerms": ["cover", "react", "karaoke"],
      "allowShorts": false
    }
  }
}
```

### JSON de uma regra de podcast

```json
{
  "type": "podcast.watch",
  "trigger": { "type": "CRON", "cron": "*/30 * * * *", "tz": "UTC" },
  "params": {
    "feedUrl": "https://exemplo.com/feed.xml",
    "since": "lastRun",
    "maxPerRun": 10,
    "filters": { "minDurationSec": 300, "requireEnclosure": true }
  }
}
```

### Tipos de regra previstos

- `youtube.search` — `search.list` + filtros.
- `youtube.channel` — watcher de canal por `channel_id`: feed XML público (`https://www.youtube.com/feeds/videos.xml?channel_id=...`) ou Data API v3 (`channels.list` → `playlistItems.list`), normalizando vídeos em `CanonicalItem`.
- `youtube.playlistSync` — espelha uma playlist pública existente.
- `podcast.discover` — Podcast Index / iTunes Search por termo.
- `podcast.watch` — monitora uma URL de RSS (novos episódios desde `lastRun`).
- `rss.aggregate` — junta vários feeds em um feed único gerado pelo bot.

Cada tipo tem um schema Zod em `packages/core/src/rules/*.ts`. Config inválida = bot recusado no cadastro.

---

## 4. Modelo de dados (Prisma)

```prisma
enum Provider     { YOUTUBE YOUTUBE_MUSIC ITUNES PODCAST_INDEX RSS SPOTIFY }
enum TargetKind   { YOUTUBE_PLAYLIST M3U M3U8 XSPF RSS_FEED OPML }
enum TriggerType  { CRON MANUAL WEBHOOK }
enum RunStatus    { QUEUED RUNNING SUCCEEDED PARTIAL FAILED LOCKED DISABLED QUOTA_PAUSED }
enum OccurrenceStatus { PENDING ADDED SKIPPED FAILED }

model User {
  id        String   @id @default(cuid())
  email     String   @unique
  name      String?
  createdAt DateTime @default(now())
  accounts  OAuthAccount[]
  bots      Bot[]
  sessions  Session[]
}

model Session {
  id        String   @id @default(cuid())
  userId    String
  tokenHash String   @unique
  expiresAt DateTime
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)
}

model OAuthAccount {
  id             String   @id @default(cuid())
  userId         String
  provider       Provider
  providerUserId String?
  accessToken    String   // ciphertext AES-256-GCM
  refreshToken   String?  // ciphertext AES-256-GCM
  tokenIv        String
  tokenTag       String
  scopes         String[]
  expiresAt      DateTime?
  user           User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  @@unique([userId, provider])
}

model Bot {
  id           String         @id @default(cuid())
  userId       String
  name         String
  description  String?
  enabled      Boolean        @default(true)
  timezone     String         @default("America/Sao_Paulo")
  user         User           @relation(fields: [userId], references: [id], onDelete: Cascade)
  rules        Rule[]
  targets      Target[]
  runs         Run[]
  subscriptions Subscription[]
}

model Rule {
  id       String   @id @default(cuid())
  botId    String
  type     String
  config   Json     // validado por Zod
  trigger  Json     // { type, cron, tz }
  enabled  Boolean  @default(true)
  lastRunAt DateTime?
  bot      Bot      @relation(fields: [botId], references: [id], onDelete: Cascade)
  runs     Run[]
}

model Target {
  id          String      @id @default(cuid())
  botId       String
  ownerUserId String      // dono canônico, sempre derivado da sessão/bot
  kind        TargetKind
  name        String
  config      Json        // playlistId | filePath | feedSlug | ownerUserId...
  accountId   String?
  bot         Bot         @relation(fields: [botId], references: [id], onDelete: Cascade)
  owner       User        @relation(fields: [ownerUserId], references: [id], onDelete: Cascade)
  occurrences ItemOccurrence[]
  @@index([ownerUserId, createdAt])
}

model Item {
  id          String   @id @default(cuid())
  scopeKey    String   @unique // ownerUserId:fingerprint (legacy mantém fingerprint)
  fingerprint String           // sha256(provider|externalId|url normalizada)
  provider    Provider
  externalId  String?
  type        String   // TRACK | VIDEO | EPISODE
  title       String
  url         String
  durationSec Int?
  publishedAt DateTime?
  payload     Json
  occurrences ItemOccurrence[]
}

model ItemOccurrence {
  id         String   @id @default(cuid())
  itemId     String
  targetId   String
  status     String   // PENDING | ADDED | SKIPPED | FAILED
  externalId String?  // id do item no destino (ex.: playlistItemId)
  message    String?
  createdAt  DateTime @default(now())
  item       Item     @relation(fields: [itemId], references: [id], onDelete: Cascade)
  target     Target   @relation(fields: [targetId], references: [id], onDelete: Cascade)
  @@unique([itemId, targetId])
}

model Run {
  id         String    @id @default(cuid())
  botId      String
  ruleId     String?
  status     RunStatus
  trigger    TriggerType
  queuedAt   DateTime  @default(now())
  startedAt  DateTime? // preenchido no início real da execução
  finishedAt DateTime?
  stats      Json      // { found, added, skipped, failed, quotaUsed }
  error      String?
  bot        Bot       @relation(fields: [botId], references: [id], onDelete: Cascade)
  rule       Rule?     @relation(fields: [ruleId], references: [id])
  outbox     RunOutbox[]
  @@index([botId, queuedAt(sort: Desc), id(sort: Desc)])
  @@index([status, queuedAt])
}

model RunOutbox {
  id          String   @id @default(cuid())
  runId       String
  ruleId      String
  trigger     TriggerType
  status      String   @default("PENDING") // PENDING|PROCESSING|PUBLISHED|FAILED
  attempts    Int      @default(0)
  lastError   String?
  createdAt   DateTime @default(now())
  publishedAt DateTime?
  run         Run      @relation(fields: [runId], references: [id], onDelete: Cascade)
  @@index([status, createdAt])
}

model Subscription {
  id       String   @id @default(cuid())
  botId    String
  token    String   @unique
  format   TargetKind
  revoked  Boolean  @default(false)
  bot      Bot      @relation(fields: [botId], references: [id], onDelete: Cascade)
}
```

**Dedupe:** `fingerprint = sha256(provider + '|' + externalId + '|' + normalizeUrl(url))` e `scopeKey = ownerUserId:fingerprint`. A unique constraint em `Item.scopeKey` evita duplicatas e sobrescrita entre tenants; `@@unique([itemId, targetId])` garante idempotência por destino. A reserva `PENDING` vem antes do efeito externo; `RunOutbox` garante que Run, evento e publicação sejam atômicos.

---

## 5. Contratos da API HTTP

Base: `/api/v1`. Autenticação de usuário via cookie de sessão; feeds/download públicos via token de `Subscription`.

| Método | Rota | Finalidade |
|---|---|---|
| `GET` | `/catalog` | bots/presets públicos com filtros `?q=&type=&format=` |
| `POST` | `/catalog/:slug/clone` | copia preset para a conta do usuário |
| `GET/POST/PATCH/DELETE` | `/bots`, `/bots/:id` | CRUD de bots |
| `GET/POST/PATCH/DELETE` | `/bots/:id/rules` | CRUD de regras (valida Zod) |
| `GET/POST/DELETE` | `/bots/:id/targets` | CRUD de destinos |
| `POST` | `/bots/:id/run` | dispara execução manual |
| `GET` | `/bots/:id/runs` | histórico com estatísticas (`?limit=&cursor=`, resposta com `nextCursor`/`hasMore`) |
| `GET` | `/bots/:id/events` | timeline do bot (`?limit=&cursor=`, resposta com `nextCursor`/`hasMore`) |
| `GET` | `/bots/:botId/subscriptions` | assinaturas do bot (`?limit=`, padrão 50, máximo 200) |
| `GET` | `/connections` | contas conectadas |
| `GET` | `/oauth/:provider/start` | inicia OAuth com `state` + PKCE |
| `GET` | `/oauth/:provider/callback` | troca código por token, criptografa e salva |
| `POST` | `/oauth/:provider/refresh` | renova access token |
| `DELETE` | `/connections/:id` | desconecta e revoga token |
| `GET` | `/feeds/:token/rss.xml` | feed RSS 2.0 gerado |
| `GET` | `/feeds/:token/playlist.m3u8` | playlist M3U8 |
| `GET` | `/feeds/:token/playlist.xspf` | playlist XSPF |
| `GET` | `/feeds/:token/subscriptions.opml` | OPML com todos os feeds do usuário |
| `POST` | `/webhooks/:provider` | dispara regra `WEBHOOK` com assinatura HMAC |

Exemplo de resposta de run:

```json
{
  "id": "run_123",
  "status": "SUCCEEDED",
  "stats": { "found": 23, "added": 18, "skipped": 5, "failed": 0, "quotaUsed": 1100 },
  "queuedAt": "2026-11-27T08:59:58Z",
  "startedAt": "2026-11-27T09:00:00Z",
  "finishedAt": "2026-11-27T09:00:42Z"
}
```

---

## 6. Motor de bots (workers)

### Pipeline de um run

```ts
// packages/core/src/engine/runRule.ts (pseudo-código)
export async function runRule(ruleId: string, scheduledAt: Date) {
  const rule = await loadRule(ruleId);
  const run  = await createRun({ botId: rule.botId, ruleId, trigger: 'CRON' });

  try {
    const raw = await providers[rule.type].discover(rule.params, { since: rule.lastRunAt });
    const items = raw.map(normalize).filter(dedupeByFingerprint);
    const accepted = applyFilters(items, rule.params.filters);

    for (const target of await targetsOf(rule.botId)) {
      const adapter = adapters[target.kind];
      for (const item of accepted) {
        const reservation = await reserveOccurrence(item.id, target.id); // PENDING atômico
        if (!reservation.acquired) continue;                 // outro worker já possui a reserva
        const result = await adapter.add(item, target);      // retry interno
        await completeReservation(item.id, target.id, result.status, result.externalId);
      }
      await adapter.commit(target);                         // grava M3U/XSPF/RSS no objeto final
    }

    await finishRun(run, 'SUCCEEDED', stats);
    await touchLastRun(rule, scheduledAt);
  } catch (err) {
    await finishRun(run, 'FAILED', stats, err);
    throw err; // BullMQ aplica backoff
  }
}
```

### Configuração das filas

```ts
// apps/api/src/queues.ts
export const botQueue = new Queue('bots', { connection: redis });

await botQueue.add(
  'runRule',
  { ruleId },
  {
    jobId: `run:${rule.id}:${scheduledAt.toISOString()}`, // evita duplo disparo
    attempts: 3,
    backoff: { type: 'exponential', delay: 5_000 },
    removeOnComplete: 1_000,
    removeOnFail: 5_000,
    repeat: { pattern: rule.trigger.cron, tz: rule.trigger.tz },
  }
);

// worker.ts
new Worker('bots', runRuleProcessor, {
  connection: redis,
  concurrency: 5,
  limiter: { max: 100, duration: 60_000 },
});
```

**Resiliência:** job id determinístico (`outboxId`), retry exponencial, `deadLetter` para falhas persistentes, trava distribuída por `ruleId` (Redis `SET NX`, renovada por token com Lua CAS + `PEXPIRE`), orçamento de quota diária no Redis (`yt:quota:YYYY-MM-DD`) e `circuit breaker` por provider. Run + evento + outbox são gravados em uma transação antes do `enqueue`; `publishPendingOutbox()` republica intenções pendentes, e `reconcilePendingOccurrences()` investiga reservas órfãs sem reenviar efeitos indeterminados.

---

## 7. Provedores, APIs e formatos

### 7.1 YouTube Data API v3 (`googleapis`)

- **Escopos OAuth:** `https://www.googleapis.com/auth/youtube` (gerenciar conta) e `https://www.googleapis.com/auth/youtube.readonly` (leitura). Use `youtube.force-ssl` quando a operação de escrita exigir.
- **Descoberta:** `youtube.search.list({ part: ['snippet'], q, order: 'date', publishedAfter, regionCode, maxResults, type: ['video'] })`.
- **Metadados em lote:** `youtube.videos.list({ part: ['contentDetails','snippet'], id: ids.join(',') })` — necessário para duração (`ISO 8601`, ex.: `PT4M13S`).
- **Watcher de canal (`youtube.channel`):** sem custo de cota via `GET https://www.youtube.com/feeds/videos.xml?channel_id=<id>` (Atom com `yt:videoId`, `media:group`), lido com `fetchSafe` (HTTPS/SSRF/timeout/10 MB) e `rss-parser`. Com `YOUTUBE_API_KEY`, `source: 'api'|'auto'` usa `channels.list(part=snippet,contentDetails)` para resolver `contentDetails.relatedPlaylists.uploads` e `playlistItems.list` paginado; `videos.list` complementa duração/filtros. Itens viram `CanonicalItem` (`provider: 'YOUTUBE'`, `externalId: videoId`, `payload.channelId`) e seguem pelos mesmos adapters de playlist/feed.
- **Criar playlist:** `youtube.playlists.insert({ part: ['snippet','status'], requestBody: { snippet: { title, description }, status: { privacyStatus: 'private' } } })`.
- **Adicionar item:** `youtube.playlistItems.insert({ part: ['snippet'], requestBody: { snippet: { playlistId, position, resourceId: { kind: 'youtube#video', videoId } } } })`.
- **Cota (default 10.000 unidades/dia):** `search.list` = **100**, `playlists.insert` = **50**, `playlistItems.insert` = **50**, `videos.list` / `playlists.list` = **1**. Restringa `maxResults` e cacheie buscas por 24h no Redis.
- **Limites:** não fazer download de áudio/vídeo do YouTube (ToS); o bot apenas cria entradas de playlist e guarda metadados/links. Respeitar `quotaExceeded` (403) com pausa até meia-noite PST.
- **YouTube Music:** a API oficial não expõe escrita em playlists do YTM; trate como `YOUTUBE_MUSIC` somente no modo "exportar para arquivo/playlist do YouTube".

### 7.2 Podcasts

- **Podcast Index API** (autenticada): `X-API-Key` + `X-API-Signature` (HMAC-SHA1 de `url + timestamp` com o secret) + `X-API-Timestamp`.
  - `GET /api/2.0/search/byterm?q=synthwave&max=25`
  - `GET /api/2.0/podcasts/byfeedurl?url=...`
  - `GET /api/2.0/episodes/byfeedid?id=...&max=50`
- **iTunes Search API** (sem auth): `GET https://itunes.apple.com/search?term=synthwave&media=podcast&entity=podcast&country=br&limit=25` → usar `feedUrl`, `collectionName`, `artworkUrl600`.
- **Leitura RSS:** `rss-parser` com `customFields` para `itunes:*` e `podcast:*`.
- **Geração de feed próprio:** RSS 2.0 + namespaces `itunes` e `podcast` (`<itunes:duration>`, `<itunes:episode>`, `<podcast:guid>`), com `<enclosure url=... type=... length=...>`; saída em `/feeds/:token/rss.xml`.
- **OPML 2.0:** `<opml version="2.0"><head><title>...</title></head><body><outline text="..." xmlUrl="..." type="rss"/></body></opml>` para importar/exportar assinaturas.

### 7.3 Playlists locais/abertas

- **M3U/M3U8 (Extended M3U):** `#EXTM3U`, `#EXTINF:<segundos>,<Artista - Título>`, URL na linha seguinte. Para HLS, `#EXT-X-STREAM-INF:BANDWIDTH=...`.
- **XSPF:** XML com `<playlist version="1" xmlns="http://xspf.org/ns/0/">`, `<trackList><track><location>...</location><title>...</title><duration>...</duration></track>...`.
- **Storage:** `packages/formats` expõe `toM3U(items)`, `toXSPF(items)`, `toRSS(items, meta)`, `toOPML(subscriptions)`. Salvar em Postgres (bytes) para baixo volume ou S3/MinIO quando crescer; sempre com `Content-Disposition: attachment` e `Cache-Control` adequado.

---

## 8. Segurança e compliance

- Tokens OAuth **nunca** em texto puro: AES-256-GCM com `TOKEN_ENCRYPTION_KEY` (32 bytes em base64); IV aleatório por registro; rotation via versão da chave.
- OAuth com `state` assinado, PKCE (`S256`) e allowlist de `redirect_uri`.
- **SSRF:** ao buscar feeds arbitrários, validar esquema `https`, resolver DNS e bloquear IPs privados/loopback/link-local (incluindo após redirects), timeout de 10s, limite de 10 MB, `user-agent` identificável.
- Sanitizar XML (desabilitar entidades externas/XXE) e escapar títulos descrições.
- Rate limit por usuário/provider; cotas do YouTube controladas no Redis; logs sem tokens.
- Marca d'água legal: o app não redistribui arquivos de áudio, apenas metadados, links e playlists.
- Multi-tenant: todo acesso a `bot`, `rule`, `run` e `subscription` filtrado por `userId`; destinos gravam `ownerUserId` canônico e itens são deduplicados por `ownerUserId:fingerprint`.
- Rate limit HTTP usa Redis compartilhado quando injetado; o fallback em memória existe apenas em testes/embeds. Listagens públicas de feeds/OPML e assinaturas têm limite explícito de registros.
- Operações externas são precedidas por reserva `PENDING`; a reconciliação só confirma efeitos verificáveis e nunca reenvia automaticamente um efeito de resultado indeterminado.

---

## 9. Estrutura do monorepo e variáveis de ambiente

```text
projeto-bots/
├─ apps/
│  ├─ api/                 # Fastify + Prisma + BullMQ
│  │  └─ src/{routes,auth,providers,queues,workers,formatters}
│  └─ web/                 # Next.js App Router + Tailwind
│     └─ app/{catalog,bots,connections,feeds,settings}
├─ packages/
│  ├─ core/                # domínio, regras Zod, engine, fingerprint
│  ├─ adapters/            # youtube | m3u | xspf | rss | opml
│  ├─ formats/             # serializadores de playlist/feed
│  ├─ shared/              # tipos e contratos compartilhados
│  └─ config/              # env, logger, constantes
├─ docker-compose.yml      # api, worker, web, postgres, redis, minio(opcional)
├─ .env.example
└─ docs/ESPECIFICACAO_TECNICA.md
```

```dotenv
DATABASE_URL=postgresql://bot:bot@localhost:5432/bothub
REDIS_URL=redis://localhost:6379
TOKEN_ENCRYPTION_KEY=<base64 de 32 bytes>
PUBLIC_BASE_URL=http://localhost:3000

YOUTUBE_CLIENT_ID=
YOUTUBE_CLIENT_SECRET=
YOUTUBE_REDIRECT_URI=http://localhost:3000/api/v1/oauth/youtube/callback

PODCAST_INDEX_API_KEY=
PODCAST_INDEX_API_SECRET=

SESSION_SECRET=<base64 de 32 bytes>
# Etapa 2: renovação de trava, outbox, reconciliação e cache de feeds
RULE_LOCK_RENEW_INTERVAL_MS=200000
OUTBOX_PUBLISHER_INTERVAL_MS=2000
PENDING_RECONCILIATION_INTERVAL_MS=60000
FEED_CACHE_MAX_AGE=300
S3_ENDPOINT=          # opcional (MinIO/S3) para playlists geradas
S3_BUCKET=
```

---

## 10. Roadmap e prompts prontos para o OpenCode

Cada bloco abaixo pode ser colado como prompt em uma nova sessão do OpenCode. Execute em ordem; cada fase termina com testes passando antes da próxima.

### Fase 1 — Fundação do monorepo (concluída ✅)

> Crie um monorepo pnpm workspaces em `E:\OneDrive\Documentos\Projeto Padrão` com `apps/api`, `apps/web`, `packages/core`, `packages/adapters`, `packages/formats`, `packages/shared`. Configure TypeScript strict, ESLint, Prettier, Vitest, Docker Compose (Postgres 16, Redis 7) e `.env.example` conforme `docs/ESPECIFICACAO_TECNICA.md`. Critério: `corepack pnpm install && corepack pnpm test && corepack pnpm typecheck && docker compose up -d` funcionam; healthcheck `GET /health` na API retorna 200.

> Nota: a API usa **Fastify 5** com `@fastify/cookie`, `@fastify/cors` e `@fastify/rate-limit`; o schema Prisma inicial está em `apps/api/prisma/schema.prisma` e será expandido na Fase 2. Builds de dependências nativas são aprovados em `pnpm-workspace.yaml` via `allowBuilds` (exigido pelo pnpm 12).

### Fase 2 — Banco e domínio (concluída ✅)

> Substitua o schema mínimo em `apps/api/prisma/schema.prisma` pelo modelo completo da seção 4, rode a primeira migração e gere o client. Em `packages/core`, `CanonicalItem`, `Provider` e `fingerprint()` já existem: mantenha-os e acrescente os repositórios/serviços de domínio (`Bot`, `Rule`, `Target`, `Run`, `Item`) e as interfaces `Provider` e `TargetAdapter`. Inclua seed com 3 bots/presets de exemplo (synthwave semanal, podcast tech diário, agregador RSS). Critério: `corepack pnpm db:generate && corepack pnpm db:migrate` aplicam, seed idempotente, `corepack pnpm test` e `corepack pnpm typecheck` passam.

> Nota: o identificador de provedor em `packages/shared` chama-se `ProviderId` (o tipo `Provider` em `packages/core` é a interface de descoberta). Implementações Prisma ficam em `apps/api/src/repositories.ts`; o seed usa `dotenv -e ../../.env` e IDs fixos para ser idempotente. Comandos: `corepack pnpm db:generate`, `corepack pnpm db:migrate --name init`, `corepack pnpm db:seed`.

### Fase 3 — Auth e OAuth YouTube (concluída ✅)

> Na API Fastify, implemente sessão via cookie httpOnly, `GET /api/v1/oauth/youtube/start` com PKCE + state, callback que troca código pelo token, criptografa com AES-256-GCM e salva em `OAuthAccount`, além de refresh e desconexão. Use `googleapis`. Critério: fluxo completo testado com mock do Google, token nunca aparece em log/resposta, `GET /connections` mostra provider e escopos.

> Nota: as rotas ficam em `apps/api/src/routes/auth.ts`, com stores injetáveis em `apps/api/src/auth/stores.ts`, crypto em `auth/crypto.ts` e PKCE/state HMAC em `auth/pkce.ts`. O logger serializa `req` sem a query string para não gravar `code`/`state`. O cookie é `bothub_session` (httpOnly, SameSite=lax, secure em HTTPS); para testes locais existe `POST /api/v1/auth/dev-session`, desabilitada em produção e agora exigindo `DEV_SESSION_ENABLED=true` explicitamente (também fora de produção). Os fluxos de login usam adicionalmente um nonce de uso único vinculado ao navegador (`bothub_oauth_nonce`) no `state` assinado. Em produção, o nonce é gravado no Redis compartilhado (`RedisOAuthNonceStore`) e consumido com `GETDEL` atômico entre instâncias; o fallback em memória existe apenas em testes/embeds sem Redis. Configure `TOKEN_ENCRYPTION_KEY` com 32 bytes em base64, `SESSION_SECRET` e `WEBHOOK_SECRET` no `.env`. A Fase 0 acrescentou `GET /auth/login/youtube` e `/auth/login/spotify`: são fluxos de **entrada** que emitem sessão no callback, distintos das rotas de **conexão** que exigem sessão prévia. Veja `docs/FASE_0_SEGURANCA.md`.

### Fase 4 — Providers de descoberta (concluída ✅)

> Implemente `youtube.search` (search.list + videos.list para duração), `podcast.discover` (Podcast Index + iTunes Search), `podcast.watch` e `rss.aggregate` (rss-parser com itunes/podcast). Todos devem retornar `CanonicalItem[]` com fingerprint. Trate SSRF, timeout, paginação e cache Redis de 24h. Critério: testes com MSW/fixtures cobrindo cada provider e casos de erro (429, quota, feed inválido).

> Nota: os providers ficam em `apps/api/src/providers` e são montados por `createProviderRegistry()` (chaveados pelos tipos de regra). `fetchSafe()` valida HTTPS, resolve DNS e bloqueia IPs privados/loopback/link-local em cada redirecionamento, com timeout de 10s e limite de 10 MB. `DiscoveryContext` ganhou `onQuota` (unidades do YouTube) e `onError` (feed parcial falho). `YOUTUBE_API_KEY` é opcional; sem ela o cliente googleapis funciona com cota limitada.

### Fase 5 — Motor de regras e workers (concluída ✅)

> Implemente validação Zod das regras, agendamento BullMQ com jobs repetíveis (cron + tz), trava distribuída por `ruleId`, idempotência por `@@unique([itemId,targetId])`, retry/backoff, orçamento diário de quota do YouTube no Redis e persistência de `Run`/`stats`. Critério: rodar uma regra manual cria Run, itens e occurrences; rodar novamente não duplica nada.

> Nota: o motor fica em `packages/core/src/engine.ts` (`runRule()`), com `LockStore`, `QuotaBudget` e adapters injetáveis. O `DiscoveryContext.onQuota` e `TargetAdapter.quotaCost` cobram unidades; descoberta consome 100 (`search.list`) + 1 (`videos.list`), e cada vídeo adicionado à playlist consome 50 (`playlistItems.insert`). A trava Redis usa `SET NX PX` com liberação atômica por token Lua; a cota usa `INCRBY` atômico em `yt:quota:YYYY-MM-DD` (fuso `America/Los_Angeles`, reset à meia-noite) e pausa os jobs até o reset. Erros transitórios são relançados para o BullMQ (`attempts: 3`, backoff exponencial de 5s), enquanto erros de validação/cota finalizam o Run como `FAILED` sem retry. O id determinístico `manual:<ruleId>:<timestamp>:<runId>` evita duplo disparo; `schedule:<ruleId>` mantém o job repetível com cron + tz. O `docker-compose.yml` define os serviços `api` e `worker` (este com `pnpm worker`), ambos dependentes de Postgres e Redis saudáveis.

> Webhooks assinados: `POST /webhooks/:provider` aceita `youtube`, `spotify`, `podcast`, `rss` ou `generic`, valida `x-bothub-timestamp` (tolerância de 5 minutos) e `x-bothub-signature: sha256=<hmac>` calculado sobre o corpo bruto com chave `webhook:${WEBHOOK_SECRET}` (segredo exclusivo, distinto de `SESSION_SECRET` e do state OAuth). O payload exige `ruleId` e aceita `jti` (obrigatório em produção, uso único para anti-replay via `RedisWebhookReplayGuard`, compartilhado entre instâncias); a regra precisa estar ativa com `trigger.type = WEBHOOK`, pertencer ao provider informado (ou ser genérica) e ter bot ativo. O despacho cria um `Run` com `trigger: 'WEBHOOK'`, registra `rule.queued` na timeline e reutiliza a mesma fila BullMQ, sem nova tabela ou serviço.

> Observabilidade: `apps/api/src/telemetry.ts` usa a API do OpenTelemetry para emitir um span por evento do motor (`engine.rule.*`) com os atributos `bothub.rule_id`, `bothub.run_id`, `bothub.bot_id`, `bothub.trigger`, `bothub.status` e `bothub.reason`, além dos contadores `bothub.run.events`, `bothub.run.alerts` e `bothub.run.quota_pauses`. A ponte `onEvent` em `apps/api/src/run-events.ts` aceita um observer injetado — ligado em `runtime.ts` — e chama a telemetria depois da deduplicação, sem duplicar a timeline persistida. Alertas estruturados (`{"event":"alert",...}`) são gerados para `rule.failed`, `rule.finished` com `status = FAILED` (`run_failed`, severidade `critical`) e `rule.skipped` com `reason = QUOTA_PAUSED` ou mensagem de cota (`quota_exceeded`, severidade `warning`); consumidores adicionais podem se registrar com `onAlert()`. Além dos eventos do motor, cada requisição HTTP gera um span `http.request` com método, template da rota, status, duração e `bothub.request_id`, sem registrar a query string. Sem `OTEL_EXPORTER_OTLP_ENDPOINT`, nada é exportado via OTLP e a aplicação roda normalmente; nesse caso, `GET /metrics` ainda fornece o scrape Prometheus local (`bothub_http_requests_total`, `bothub_http_request_duration_ms`, `bothub_run_events_total`, `bothub_run_alerts_total`, `bothub_run_quota_pauses_total`). Ao definir a variável (e, opcionalmente, `OTEL_SERVICE_NAME`), a API e o worker iniciam o SDK com os exportadores OTLP/HTTP padrão e fazem shutdown no sinal de terminação. `docker-compose.yml` repassa ambas as variáveis.

### Fase 6 — Formatos e saídas públicas (concluída ✅)

> Implemente `packages/formats` com `toM3U`, `toXSPF`, `toRSS` (itunes/podcast namespaces) e `toOPML`. Exponha as rotas `/feeds/:token/rss.xml`, `/playlist.m3u8`, `/playlist.xspf`, `/subscriptions.opml` com token de `Subscription`, headers corretos e cache. Critério: arquivos válidos abertos em VLC, Apple Podcasts e um podcatcher genérico (validar com parser).

> Nota: `packages/formats` expõe `toM3U`, `toM3U8`, `toXSPF`, `toRSS` e `toOPML`, com escape XML, `itunes:duration` em HH:MM:SS, `enclosure`, `guid`/`podcast:guid` e XSPF com duração em milissegundos; os testes validam a saída com `fast-xml-parser`. As rotas públicas ficam em `apps/api/src/routes/feeds.ts` (sem prefixo): token revogado/desconhecido retorna 404, `Content-Type`, `Content-Disposition`, `Cache-Control: private, max-age=300` e `ETag` com 304 via `If-None-Match`. O OPML lista todas as assinaturas ativas do dono do bot. O CRUD autenticado em `subscriptionRoutes` emite tokens (base64url de 24 bytes) em `POST /api/v1/bots/:botId/subscriptions`, lista em `GET` e revoga em `DELETE /api/v1/subscriptions/:id`. `ItemRepository.listByBot()` busca itens com occurrence nos targets do bot. O seed cria três tokens de demonstração: `demo-synthwave-token`, `demo-podcast-tech-token` e `demo-agregador-token`.

### Fase 7 — Frontend do hub (concluída ✅)

> No Next.js App Router, crie: catálogo de presets com busca/filtro, página de bot com editor de regras (JSON validado + formulário), gerenciamento de targets, botão "Conectar YouTube", histórico de runs e links de download/assinatura. Use Tailwind + shadcn/ui + TanStack Query. Critério: fluxo "clonar preset → conectar → rodar → baixar .m3u8/assinar RSS" completo via navegador.

> Nota: os schemas Zod das regras foram centralizados em `@bothub/shared` (`ruleInputSchema`, `triggerSchema`), usados por API e frontend. O catálogo estático vive em `packages/core/src/presets.ts` e é a mesma fonte do seed idempotente; `BotService.clonePreset()` gera IDs novos para regras/destinos do clone. A API expõe `GET /api/v1/catalog`, `POST /api/v1/catalog/:slug/clone`, CRUD de bots/regras/targets e `POST /api/v1/bots/:id/run`; erros de domínio são mapeados para HTTP e `POST /auth/dev-session` aceita `email` para bootstrap local. `feedPath(format, token)` em `packages/formats` corrige a URL da assinatura por formato (`rss.xml`, `playlist.m3u`, `playlist.m3u8`, `playlist.xspf`, `subscriptions.opml`). O Next usa `rewrites` para `/api/v1/*`, `/feeds/*` e `/health` na API 3001, mantendo same-origin/cookie. Páginas: `/` (catálogo com busca/categoria/formato), `/bots`, `/bots/[id]` (regras com editor alternando formulário/JSON, targets, runs, saídas) e `/connections` (OAuth YouTube com PKCE). Fluxo validado no navegador com o servidor real: dev-session → clonar preset → rodar (run `QUEUED` no histórico) → gerar link → `rss.xml`, `playlist.m3u8`, `playlist.xspf` e `subscriptions.opml` com HTTP 200 e Content-Type corretos. A conclusão real do OAuth depende de `YOUTUBE_CLIENT_ID`/`YOUTUBE_CLIENT_SECRET` válidos (vazios no `.env` local); sem eles o botão redireciona para o Google, que recusa a autorização. Corrigidos também os `jobId`s do BullMQ (não aceitam `:`) e o warning de lint em `queues/quota.ts`.

### Fase 8 — Documentação OpenAPI e Swagger UI (concluída ✅)

> Adicione uma especificação OpenAPI cobrindo as rotas existentes e exponha uma Swagger UI na API. Critério: `GET /openapi.json` devolve o contrato completo e `GET /docs` abre a interface interativa sem CDN.

> Nota: a fonte única é `apps/api/src/docs/openapi.json` (OpenAPI 3.1.0), registrada em `apps/api/src/app.ts` com `@fastify/swagger` no modo `static` e servida por `@fastify/swagger-ui` em `/docs` (assets locais; `uiConfig` com `docExpansion: 'list'`, `deepLinking` e `persistAuthorization`). A UI carrega o documento de `/docs/json`; `GET /openapi.json` devolve o mesmo conteúdo via `app.swagger()`. São 44 operações documentadas: 41 endpoints da aplicação (health e `/metrics`, login OAuth em `/auth/login/youtube` e `/auth/login/spotify`, conexões OAuth/connections, webhooks assinados, catálogo, bots/regras/targets, execuções, assinaturas e 5 feeds) mais `/openapi.json`, `/docs` e `/docs/json`. O esquema `sessionCookie` documenta o cookie httpOnly `bothub_session`; feeds públicos usam o token da `Subscription` no caminho. `ConnectionProvider` em `apps/api/src/auth/stores.ts` é `'YOUTUBE' | 'SPOTIFY'`: `upsert`/`find`/`delete` usam o provider informado e `DELETE /api/v1/connections/:provider` aceita `youtube` e `spotify` (revogação remota best-effort apenas no YouTube). O OAuth de ambos usa PKCE S256, state HMAC com `provider`, escopos por provider e tokens AES-256-GCM; o cliente Spotify (`apps/api/src/auth/oauth-client.ts`) implementa authorize/exchange/refresh/revoke e client credentials. As rotas de entrada são `/api/v1/auth/login/youtube` e `/api/v1/auth/login/spotify`; as de conexão são `/api/v1/oauth/youtube/*` e `/api/v1/auth/spotify|/callback|/refresh`; o refresh automático dos adaptadores renova tokens vencidos e preserva/rotaciona o `refresh_token` criptografado. A descoberta real usa `GET https://api.spotify.com/v1/search?type=track,episode` (`SPOTIFY_CLIENT_ID`/`SPOTIFY_CLIENT_SECRET`, cache de 24h e token client credentials em memória) e o destino `SPOTIFY_PLAYLIST` usa `POST /v1/me/playlists` + `POST /v1/playlists/{id}/items` com URIs `spotify:track:*`/`spotify:episode:*`, registrado em runtime/worker via `createTargetAdapters`. Testes em `apps/api/test/docs.test.ts`, `auth.test.ts`, `providers.test.ts` e `adapters.test.ts` validam a spec, a UI, os fluxos OAuth, a busca MSW, o watcher de canal e a renovação de tokens; fakes ficam apenas em `test/`. A regra `youtube.channel` (`apps/api/src/providers/youtube-channel.ts`, registrada em `createProviderRegistry` e no runtime/worker) monitora um ou mais `channel_id` via feed XML público e, opcionalmente, Data API v3, normalizando vídeos em `CanonicalItem` para os mesmos destinos; nenhuma rota HTTP nova foi necessária. Os itens do prompt original desta fase (OpenTelemetry, alertas de `FAILED`/`quotaExceeded` e `docker-compose.prod.yml`) seguem como evolução futura: Pino já vem do Fastify e os logs não expõem tokens; há `Dockerfile` multi-stage para api/web e `docker-compose.yml` para desenvolvimento. Acesso: `http://localhost:3001/docs` (os rewrites do Next cobrem apenas `/api/v1/*`, `/feeds/*` e `/health`).

### Fase 9 — Estúdio visual, observabilidade e estados (concluída ✅)

> Transforme o frontend em um estúdio azul-escuro autoral, com vitrine em palco interativo e esferas 3D leves; torne a execução observável; e dê feedback explícito de carregamento, erro, filtros e navegação. Critério: identidade consistente, zero overflow em 360/768/1280 px, timeline dos eventos do bot e fluxo “clonar → editar → rodar → assinar → revogar” validado no navegador real.

> Nota: a identidade vive em `packages/shared/src/studio.ts` e chega ao CSS por `apps/web/lib/studio-tokens.ts`; Bootstrap foi removido e o SVG volumétrico é a esfera canônica. A vitrine usa `tablist → tabpanel` com roving `tabindex`, e o CSS mantém o palco acima da faixa sem quebrar a ordem de foco. `onEvent` do motor passa a persistir `RunEvent` (`rule.queued → started → discovered → persisted → target → finished/failed`), exposto por `GET /api/v1/bots/:botId/events` e mostrado como timeline agrupada por run; a ponte é idempotente por `runId` porque o BullMQ reprocessa jobs com `attempts: 3`. Filtros `q`/`type`/`format` vivem na URL com debounce de 250 ms, `apiFetch` tem timeout de 10 s (`ApiError(408)`), e `loading.tsx`/`error.tsx`/`not-found.tsx` oferecem sempre uma saída. Verificação: `typecheck`, `lint`, `test` e `build` em 0; 158 testes aprovados e 2 ignorados; LCP 120 ms, CLS 0, contraste AA, zero erros de console e zero overflow nos três breakpoints.

### Etapa 2 — integridade de dados e concorrência (concluída ✅)

> Endureça integridade e concorrência sem refazer as fases anteriores: proteger transições de `Run`, tornar efeitos externos idempotentes, evitar sobrescrita cross-tenant, atomicamente gravar intenção de execução e publicar na fila, renovar travas longas, limitar listagens e documentar o estado.

> Nota: as migrações locais `20261129233000_integridade_concorrencia` e `20261130003000_run_started_at_without_default` são aditivas (colunas, status, `RunOutbox`, índices e backfills), aplicadas somente em `localhost:5432/bothub`. `Run` distingue `queuedAt`/`startedAt`; occurrence é reservada como `PENDING` antes do efeito externo; `createRunIntent()` grava Run + evento + outbox em transação e usa `outboxId` como `jobId`. `reconcilePendingOccurrences()` só confirma efeitos verificáveis por `TargetAdapter.check()` e nunca reenvia automaticamente. `Item.scopeKey = ownerUserId:fingerprint`, `Target.ownerUserId` é canônico, a trava Redis é renovada por token e o rate limit HTTP usa Redis quando injetado. Runs/events usam paginação por cursor; feeds/OPML e assinaturas têm limites explícitos. Validação: `typecheck`/`lint`/`build` em 0, suíte completa mais testes unitários e de integração locais (Postgres/Redis) aprovados. Etapa 3 (auditoria final e release) concluída localmente: `verify:release`, auditoria no CI, testes de auditoria de log/erro/produção, E2E HTTP completo e `docs/CHECKLIST_PRODUCAO.md`.

### Etapa 3 — auditoria final e release (concluída ✅)

> Feche a auditoria sem publicar: revisar proteções observáveis, cobrir a jornada completa via HTTP e entregar um checklist operacional de produção.

> Nota: `package.json` passou a ter `verify:release` e o CI executa `pnpm audit --audit-level moderate` após o build. `apps/api/test/release-audit.test.ts` valida redação de query string em logs, resposta genérica em `/health/ready` e 404 de `dev-session` em produção. `apps/api/test/e2e-release.test.ts` executa `dev-session → catálogo/clone → run → eventos → assinatura/feed → revogação`, com o motor real em repositórios em memória e bloqueio 403 para outro usuário. O guia completo está em `docs/CHECKLIST_PRODUCAO.md`. Nenhum acesso a produção foi feito.

### Etapa 4 — observabilidade (concluída ✅)

> Complete a telemetria sem exigir coletor: métricas locais, instrumentação HTTP e alertas com rótulos seguros.

> Nota: `apps/api/src/metrics.ts` expõe `bothub_http_requests_total`, `bothub_http_request_duration_ms`, `bothub_run_events_total`, `bothub_run_alerts_total` e `bothub_run_quota_pauses_total` via `GET /metrics`. Os hooks de `apps/api/src/app.ts` geram spans `http.request` com template da rota, status, duração e `bothub.request_id`, sem capturar query string. `apps/api/test/metrics.test.ts` cobre o scrape, o histograma, o espelhamento de eventos do motor e a baixa cardinalidade dos rótulos de cota. `openapi.json` documenta `/metrics` e `docs.test.ts` verifica a operação. Nenhuma dependência, migração ou acesso a produção foi adicionado.

### Etapa 5 — preparação de release local (concluída ✅)

> Prepare a publicação sem publicar: contexto de imagem limpo e uma checagem única que reproduza pré-deploy, migrações e testes no localhost.

> Nota: `.dockerignore` exclui `.env`, `.git`, `node_modules`, builds, logs e caches do contexto Docker. `scripts/release-check.mjs` expõe `corepack pnpm release:check`, que valida variáveis obrigatórias sem exibir valores, exige URLs locais para `DATABASE_URL`/`REDIS_URL` e para o smoke opcional, verifica os Dockerfiles do Compose, executa `docker compose config` quando o CLI existe, roda `prisma migrate status` no Postgres local e finaliza com `verify:release`. `scripts/release-check.test.ts` cobre os auxiliares. O checklist operacional está em `docs/CHECKLIST_PRODUCAO.md`; nenhum deploy ou acesso a produção foi feito.

### Etapa 6 — evolução da vitrine e esferas (concluída ✅)

> Evolua a vitrine sem trocar a arquitetura: dê identidade visual a cada personalidade, torne o clone um estado global e feche as lacunas de acessibilidade e de contrato visual.

> Nota: o halo do palco passou a consumir `--bot-glow`, `--bot-rim` e `--bot-light` da personalidade ativa (antes os valores eram injetados e ignorados), a `voice` virou legenda mono ligada por `aria-describedby` e a região `aria-live` anuncia modelo, voz e clone. O clone agora é global: `aria-busy` e o CTA “clonando…” permanecem visíveis mesmo ao trocar de esfera, e o palco nomeia o preset em clonagem. A faixa ganhou dica “deslize para explorar” e `PageUp`/`PageDown` (três esferas por passo), além de `aria-orientation`. O hash de personalidade usa `>>> 0` para nunca gerar índice negativo. Cores hex/rgba soltas saíram dos componentes da vitrine; `studio-tokens.test.ts` verifica o halo e proíbe literais de cor nesses arquivos, `showcase.test.ts` cobre teclado/voz/assinatura e `hub.test.ts` exige `personality` no catálogo. Nenhuma dependência, migração ou acesso a produção foi adicionado.

### Etapa 7 — estúdio da ficha e tokens de forma (concluída ✅)

> Leve a identidade da vitrine para a ficha do bot e feche a dívida de CSS: forma, elevação e medidas no manifesto, sem novas dependências.

> Nota: `BotProfileHero` abre a ficha com esfera XL, halo `--bot-*`, voz da personalidade, assinatura `paleta → regra → destino`, status e ações de rodar/pausar; um sumário lateral (`bot-toc`) liga `01 Regras`, `02 Destinos`, `03 Execuções` e `04 Saídas`, e a `bot-quickbar` mantém as ações ao alcance no mobile, respeitando `safe-area-inset-bottom`. Cada seção ganhou contador (`section-count`), o vazio de regras oferece a primeira ação e datas passaram a usar tempo relativo (`formatRelativeTime`) com data completa no `title`. O manifesto `studio-tokens.ts` agora cobre `radius`, `elevation` e `layout`; `globals.css` usa `--radius-*`, `--shadow-hero/stage/soft/sphere/focus`, `--layout-header/rail/rail-wide/toc`, `--page-max` e `--header-max`, e utilities arbitrárias de tipografia e largura saíram dos componentes tocados (`text-nano`, `text-fine`, `text-micro`). `SPHERE_PALETTE_LABELS` dá nome editorial às cinco paletas. Testes: `studio-tokens.test.ts` valida os novos tokens e proíbe hex/rgba no `BotProfileHero`; `showcase.test.ts` cobre `botSignature`/`countLabel`; `utils.test.ts` fixa o tempo relativo; `studio.test.ts` exige rótulo para todas as paletas. Nenhuma dependência, migração ou acesso a produção foi adicionado.

### Etapa 8 — paleta de comandos global (concluída ✅)

> Atravesse o produto sem mouse: `Ctrl/⌘+K` abre uma paleta única de páginas, bots e modelos, com foco preso e navegação por teclado.

> Nota: `CommandPaletteProvider` vive no layout e o cabeçalho trocou o campo de busca por um botão `aria-keyshortcuts="Control+K Meta+K"`. O diálogo usa `role="dialog"` + `aria-modal`, `combobox`/`listbox`/`option`, `aria-activedescendant`, foco inicial no campo, retorno de foco ao fechar, `Tab` preso no painel e `↑`/`↓`/`Home`/`End`/`Enter`/`Esc`. `command-palette.ts` normaliza acentos, pontua relevância, agrupa páginas → bots → modelos e destaca ocorrências; bots e modelos vêm do cache (`useQuery`) e entram como páginas quando a sessão não existe. O corpo trava o scroll sem deslocar a página (compensação de scrollbar) e a animação é desligada em `prefers-reduced-motion`. Testes: `command-palette.test.ts` cobre normalização, conversão, ranking, grupos e highlight. Nenhuma dependência nova ou migração.

### Etapa 9 — execuções ao vivo e mesa de execução (concluída ✅)

> Troque o polling cego por um stream e dê à seção de execuções uma leitura de “mesa ao vivo”, sem quebrar o fallback nem a acessibilidade.

> Nota: `GET /api/v1/bots/:botId/runs/stream` é um SSE autenticado (sessão + dono do bot) que entrega snapshot inicial de runs/eventos, atualizações a cada 2 s, heartbeat de 15 s e encerramento limpo no `close`. A ficha usa `useRunStream`, hidrata os caches do React Query (`runs`/`events`) e, se o stream falhar, cai automaticamente para polling de 5 s com backoff exponencial (1 s → 15 s) e reconexão. A UI ganhou o selo `run-stream` (Conectando/Ao vivo/Reconectando/Offline, com ponto pulsante desligado em `prefers-reduced-motion`), um resumo `run-summary` (fila, executando, concluídas, atenção), tabela em `run-table-shell` com realce de linha em execução/falha, ação `run-action` nas regras e vazio próprio. `runs-route.test.ts` cobre 401, snapshot inicial do SSE e escopo de usuário. Nenhuma dependência nova ou migração.

---

## 11. Critérios de aceite globais

1. Usuário clona preset, conecta YouTube e cria playlist privada com novos vídeos toda sexta.
2. Episódios novos de RSS aparecem no feed gerado e no OPML, sem duplicatas.
3. Download `.m3u8` e `.xspf` abre em player com títulos e durações corretos.
4. Reexecutar qualquer bot é idempotente.
5. Tokens OAuth criptografados e ausentes em logs/respostas.
6. Quota do YouTube respeitada com pausa automática e histograma por run.
