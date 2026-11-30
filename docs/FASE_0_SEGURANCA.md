# Fase 0 — estabilização de segurança e autenticação

Este documento registra as mudanças arquiteturais aplicadas na Fase 0 do roadmap de auditoria. Nenhuma tecnologia foi trocada e nenhuma funcionalidade existente foi removida. As Etapas 1 (contenção de segurança), 2 (integridade de dados e concorrência), 3 (auditoria final e release), 4 (observabilidade) e 5 (preparação de release local) endureceram pontos descritos aqui — ver as últimas seções.

## 1. Login real em produção

- Novos endpoints públicos `GET /api/v1/auth/login/youtube` e `GET /api/v1/auth/login/spotify` iniciam o OAuth com escopos de identidade (`email`/`profile`/`user-read-email`).
- O `state` assinado passa a aceitar `mode: 'login'`; nesse modo o callback resolve a identidade do provider (`OAuthClient.identity()`), cria/localiza o usuário no `UserRepository`, grava os tokens e emite o cookie `bothub_session`.
- Os fluxos antigos (`/oauth/youtube/start`, `/auth/spotify`) continuam exigindo sessão e apenas conectam a conta do usuário autenticado (`state.userId`).
- `POST /api/v1/auth/dev-session` responde `404` quando `nodeEnv === 'production'`. O ambiente é injetado por `AppOptions.nodeEnv`, sem mutar `process.env` nos testes.

## 2. Cookie e URL base

- `cookieSecure` passa a ser `true` por padrão em produção.
- `PUBLIC_BASE_URL` é obrigatória em produção e precisa usar `https`; em desenvolvimento o padrão continua `http://localhost:3000`.
- `assertProductionEnv` centraliza a validação de boot e continua cobrindo `SESSION_SECRET`, `TOKEN_ENCRYPTION_KEY`, `DATABASE_URL` e `REDIS_URL`.
- O `docker-compose.yml` local usa `NODE_ENV=development` na API e no worker, com defaults para os secrets, para manter `docker compose up` funcional com `PUBLIC_BASE_URL=http://localhost:3000`. A validação estrita continua aplicável fora do Compose local.

## 3. Web: sessão e login

- `useSession` distingue `401` (`isUnauthorized`) de falhas de rede/5xx. O novo componente `SessionError` oferece retry sem confundir indisponibilidade com logout.
- `SignInPanel` oferece login YouTube/Spotify em produção; o botão `Acesso demo` aparece apenas fora de produção.
- O filtro de formato do catálogo usa `CATALOG_FORMATS`, constante compartilhada em `@bothub/shared`, eliminando a divergência que exibia `SPOTIFY_PLAYLIST` na UI mas rejeitava esse valor na API.

## 4. Isolamento cross-tenant de contas OAuth

- `BotService.addTarget()` grava `ownerUserId` no `config` do destino, sempre a partir da sessão — nunca do payload do cliente.
- `OAuthAccountStore.findOwnedById()` e a validação em `botsRoutes` impedem que um destino referencie a conta OAuth de outro usuário.
- `createOAuthAccessTokenProvider()` recebe um `TokenScope` e limita `findFirst` por `userId` **e** `provider`, mesmo quando `accountId` é informado explicitamente.
- A chave de cache de playlists criadas inclui `ownerUserId`, evitando reutilização de playlist entre usuários.
- A migração `20261128230000_target_owner_user_id` backfilla `ownerUserId` nos destinos OAuth já existentes, copiando o `userId` do bot dono. Assim, targets criados antes da Fase 0 continuam funcionando sem precisar ser recriados. O seed replica a mesma regra do serviço e o `clonePreset` continua gravando o dono via `BotService.addTarget`.

## 5. Dependências e CI

- `pnpm-workspace.yaml` passa a aplicar `overrides` para versões corrigidas de dependências transitivas (`@fastify/static`, `postcss`, `tinypool`, `uuid`, `glob`, `minimatch`, `deepmerge-ts`, `effect`).
- Zod migrado de 3.x para 4.6.x. Ajustes necessários: `.prefault({})` para objetos com valores padrão internos e `z.record(z.string(), z.unknown())` no lugar da assinatura antiga de um argumento.
- Vitest migrado de 3.x para 4.1.x (mesma configuração, sem mudança de API nos testes).
- `corepack pnpm audit --audit-level moderate` agora reporta **0 vulnerabilidades** (antes: 19 — 2 críticas, 6 altas, 11 moderadas).

## Verificação

`corepack pnpm verify` (typecheck + lint + test + build) passou: 158 testes aprovados, 2 pulados (testes de integração Redis), 0 erros de lint e build de todas as aplicações concluído. Após a Etapa 1: 176 aprovados, 2 pulados. Com os stores Redis compartilhados: 180 aprovados, 4 pulados. Após a Etapa 2: **189 aprovados, 9 pulados** (os 4 testes Redis já existentes, mais 1 novo teste Redis e 4 novos testes Prisma, todos opt-in; `VERIFY_EXIT=0`). Separadamente, com `DATABASE_URL`/`REDIS_URL` e `RUN_INTEGRATION_TESTS=1`, os testes de integração locais passaram 9/9.

## Etapa 1 — contenção de segurança (atualização)

- `POST /api/v1/auth/dev-session` agora exige `DEV_SESSION_ENABLED=true` e continua 404 em produção, mesmo se o opt-in for forçado. O Compose não tem mais secrets padrão: `POSTGRES_PASSWORD`, `SESSION_SECRET`, `TOKEN_ENCRYPTION_KEY` e `WEBHOOK_SECRET` vêm obrigatoriamente do `.env`.
- Os fluxos de login OAuth (`/auth/login/youtube` e `/auth/login/spotify`) geram um nonce de uso único, guardado no cookie `bothub_oauth_nonce` (httpOnly, SameSite=Lax, 10 min) e incluído no `state` assinado. O callback compara em tempo constante, consome o nonce e limpa o cookie; replay e nonce divergente retornam 400.
- `/feeds/:token/subscriptions.opml` lista apenas assinaturas do bot do token (`listByBot`) e reutiliza o bot já resolvido, sem N+1 e sem vazar tokens de outros bots/usuários.
- `fetchSafe()` passou a usar `https.request` com `lookup` fixado no IP validado, eliminando a janela de DNS rebinding; redirects são revalidados. A validação de IP bloqueia também documentação, reservas, NAT64 com IPv4 privado, 6to4 e Teredo.
- Webhooks usam `WEBHOOK_SECRET` exclusivo e payload assinado com `jti` de uso único (obrigatório em produção; em dev, ausência de `jti` é derivada da assinatura para manter compatibilidade). Replay retorna 401.
- `assertProductionEnv()` exige OAuth, CORS e webhook secret, rejeita placeholders conhecidos, exige `SESSION_SECRET` ≠ `WEBHOOK_SECRET`, URLs https e `DEV_SESSION_ENABLED=false`.
- `/health/ready` devolve apenas `dependência indisponível`; o erro real segue no log interno do servidor.

- Nonce OAuth e `jti` de webhook passaram a usar stores Redis compartilhados (`RedisOAuthNonceStore` e `RedisWebhookReplayGuard`) no entrypoint de produção: `SET NX PX` e `GETDEL` garantem uso único entre instâncias. `buildApp` aceita `redis` nas opções e injeta esses stores automaticamente; sem Redis, mantém o fallback em memória apenas para testes/embeds. Se o Redis estiver indisponível em produção, login e webhooks falham fechados, sem aceitar nonce/`jti` por processo.

## Etapa 2 — integridade de dados e concorrência (atualização)

- Migrações aplicadas **apenas no banco local** `localhost:5432/bothub`: `20261129233000_integridade_concorrencia` (adições/backfills) e `20261130003000_run_started_at_without_default` (remove o `DEFAULT now()` de `Run.startedAt`). Nenhuma linha foi removida e nenhum acesso a produção foi feito.
- `Target.ownerUserId` é a coluna canônica do dono, replicada em `config.ownerUserId`; `addTarget`, `clonePreset` e seed gravam a partir da sessão. A validação em `botsRoutes` cobre `accountId` tanto no topo do payload quanto em `config`, inclusive em targets aninhados do clone.
- `Item.scopeKey = ownerUserId:fingerprint` substitui o fingerprint global como chave de dedupe, preservando o valor antigo nos registros legados. O `RunService.addItem()` aceita o dono; execuções de regras usam o dono do bot/target.
- `Run` passou a distinguir `queuedAt` de `startedAt` e aceita os status `LOCKED`, `DISABLED` e `QUOTA_PAUSED` além de `QUEUED`, `RUNNING`, `SUCCEEDED`, `PARTIAL` e `FAILED`. Transições inválidas são ignoradas nos repositórios Prisma e rejeitadas no double em memória.
- Cada execução reserva a `ItemOccurrence` como `PENDING` com `INSERT ... ON CONFLICT DO NOTHING` antes de chamar o adaptador; apenas a reserva vencedora aplica o efeito externo e faz a transição para `ADDED`/`SKIPPED`/`FAILED`. A trava Redis é renovada por token (`extend` com Lua CAS + `PEXPIRE`) durante execuções longas.
- `Run + RunEvent + RunOutbox` são gravados em uma única transação Prisma antes do `enqueue`. Se o enqueue falhar, a intenção permanece `PENDING` para republicação; se a transação falhar, nada é gravado. O `jobId` do BullMQ é o `outboxId`, tornando o disparo idempotente.
- `reconcilePendingOccurrences()` investiga apenas reservas órfãs e **nunca reenvia** efeitos de resultado indeterminado: confirma somente quando `TargetAdapter.check()` prova que o efeito existe; caso contrário marca `FAILED` para intervenção humana. A varredura roda no worker com intervalo configurável.
- Rate limit HTTP usa o store Redis compartilhado quando injetado, mantendo fallback em memória somente em testes/embeds. Feeds/OPML e listagem de assinaturas passaram a ter limites explícitos; runs/events usam paginação por cursor (`limit` + `cursor`, `nextCursor`, `hasMore`).

## Etapa 3 — auditoria final e release (atualização)

- `package.json` expõe `verify:release` (verify + `pnpm audit --audit-level moderate`) e o CI passou a rodar a auditoria de dependências após o build; nenhuma vulnerabilidade foi encontrada.
- Novo teste `apps/api/test/release-audit.test.ts` confirma que a query string não entra no log (`code`/`state` redacionados), que `/health/ready` não devolve host/credencial de dependência ao cliente e que `dev-session` continua 404 em produção mesmo com opt-in forçado.
- Novo teste E2E `apps/api/test/e2e-release.test.ts` cobre a jornada HTTP completa (`dev-session → catálogo/clone → run → eventos → assinatura/feed → revogação`) com execução real do motor em repositórios em memória, mais bloqueio 403 para segundo usuário em todos os recursos do bot.
- `docs/CHECKLIST_PRODUCAO.md` documenta pré-deploy, deploy, smoke tests, monitoramento de outbox/occurrences/trava/cota, rollback e matriz de auditoria. Nenhum acesso, migração ou deploy em produção foi feito nesta etapa.

## Etapa 4 — observabilidade (atualização)

- `apps/api/src/metrics.ts` mantém um registry Prometheus em memória com contadores e histograma de buckets fixos; `GET /metrics` funciona mesmo sem coletor OTLP e os rótulos usam apenas template da rota, método e status — nunca a query string.
- `apps/api/src/app.ts` mede cada requisição nos hooks `onRequest`/`onResponse`, gerando o span OTel `http.request` com duração, status e `bothub.request_id`. `apps/api/src/telemetry.ts` espelha eventos do motor e alertas no scrape local; rótulos de cota usam `phase` (baixa cardinalidade) em vez da mensagem completa.
- `apps/api/test/metrics.test.ts` cobre contador/histograma HTTP, não vazamento de segredos da query string, espelhamento de `rule.finished` e classificação de alerta de cota. O endpoint foi documentado em `openapi.json` e verificado em `docs.test.ts`.
- Nenhuma dependência, migração ou acesso a produção foi adicionado nesta etapa.

## Etapa 5 — preparação de release local (atualização)

- `.dockerignore` evita que segredos, histórico Git, `node_modules` e artefatos de build entrem no contexto das imagens.
- `scripts/release-check.mjs` centraliza a checagem pré-release local: variáveis obrigatórias sem exibir valores, URLs locais, ignores, Dockerfiles do Compose, `docker compose config` (quando disponível), `prisma migrate status` e `verify:release`. O smoke HTTP opcional rejeita qualquer URL que não seja `localhost`/`127.0.0.1`.
- Testes em `scripts/release-check.test.ts` cobrem parser de `.env`, prioridade do ambiente, chaves ausentes, ignores exigidos, Dockerfiles referenciados e recusa de URLs remotas. `release:check` foi executado com sucesso neste workspace; o Docker CLI está ausente e foi apenas avisado.
- Nenhuma migração nova, dependência ou acesso a produção foi adicionado nesta etapa.
