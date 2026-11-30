# Checklist de produção — auditoria final e release (Etapa 3)

Este documento é o guia operacional para publicar o monorepo após a Etapa 2. **Nenhum comando aqui foi executado contra produção durante a implementação local**; a validação foi feita apenas com Postgres/Redis locais, testes automatizados e inspeção de código.

## 1. Pré-deploy

- [ ] `git status` limpo e commit/tag da revisão a publicar identificado.
- [ ] `corepack pnpm verify:release` passou (typecheck, lint, testes, build e `pnpm audit --audit-level moderate`).
- [ ] Testes opt-in de integração passaram com `DATABASE_URL`/`REDIS_URL` locais e `RUN_INTEGRATION_TESTS=1`.
- [ ] `POSTGRES_PASSWORD`, `DATABASE_URL`, `REDIS_URL`, `PUBLIC_BASE_URL`, `CORS_ORIGIN`, `SESSION_SECRET`, `WEBHOOK_SECRET`, `TOKEN_ENCRYPTION_KEY`, `YOUTUBE_*`, `SPOTIFY_*` definidos no ambiente de destino.
- [ ] `assertProductionEnv()` aceita a configuração: URLs https, secrets com valor real, `SESSION_SECRET` ≠ `WEBHOOK_SECRET`, `DEV_SESSION_ENABLED=false`, CORS sem `*`.
- [ ] A mesma `TOKEN_ENCRYPTION_KEY` (32 bytes em base64) em **todas** as instâncias API/worker; a rotação exige plano separado.
- [ ] Redirect URIs OAuth registrados nos provedores apontando para o domínio https definitivo.
- [ ] Backup recente do Postgres confirmado e restaurável; Redis configurado com persistência compatível com nonce/replay/fila.
- [ ] Plano de migração revisado: as migrações da Etapa 2 são **aditivas** e não removem linhas.

### Comandos de validação

```powershell
corepack pnpm verify:release
$env:DATABASE_URL = 'postgresql://bot:bot@localhost:5432/bothub'
$env:REDIS_URL = 'redis://localhost:6379'
$env:RUN_INTEGRATION_TESTS = '1'
corepack pnpm exec vitest run apps/api/test/prisma-integration.test.ts apps/api/test/redis-integration.test.ts
```

## 2. Deploy

1. Subir/validar Postgres e Redis e esperar os healthchecks.
2. Aplicar migrações **antes** de iniciar API/worker:

   ```powershell
   corepack pnpm --filter @bothub/api exec dotenv -e ../../.env -- prisma migrate deploy
   ```

   Em produção, use o segredo do ambiente em vez de `.env`. Não use `migrate reset` nem `db push`.

3. Iniciar API, depois worker, depois web.
4. Confirmar `GET /health` (liveness) e `GET /health/ready` (Postgres + Redis) em todas as instâncias.
5. Confirmar que o worker iniciou o publicador da outbox e a reconciliação de `PENDING` com os intervalos configurados.
6. Confirmar que nonce OAuth, `jti` de webhook, trava, cota e rate limit usam o Redis compartilhado — nunca o fallback em memória em produção.

## 3. Smoke tests pós-deploy

- [ ] `GET /openapi.json`, `GET /docs` e `GET /metrics` respondem sem autenticação.
- [ ] `POST /api/v1/auth/dev-session` responde **404** em produção.
- [ ] Login OAuth (YouTube e Spotify) emite cookie `bothub_session` httpOnly/secure.
- [ ] `GET /api/v1/catalog` lista presets; `POST /catalog/:slug/clone` cria bot do usuário autenticado.
- [ ] `POST /bots/:id/run` responde 202 com `runId`; `GET /bots/:id/runs?limit=&cursor=` e `/events` mostram o histórico.
- [ ] `POST /bots/:id/subscriptions` gera feed; download `rss.xml`/`playlist.m3u8` com ETag e `Cache-Control`.
- [ ] Webhook assinado com `jti` único é aceito; replay do mesmo `jti` retorna 401.
- [ ] Usuário A não acessa bots/regras/execuções/assinaturas do usuário B (403).

## 4. Monitoramento contínuo

| Sinal | Onde observar | Ação inicial |
|---|---|---|
| `/health/ready` 503 | logs da API/orquestrador | Verificar Postgres/Redis; não liberar tráfego até voltar a 200 |
| `bothub_http_requests_total` por status/rota | `GET /metrics` | Comparar 5xx/4xx com a baseline; investigar picos por rota |
| `bothub_http_request_duration_ms` (p50/p95) | `GET /metrics` | Verificar latência de API, feeds e callbacks OAuth |
| `run_event.persist_error` | logs da API/worker | Verificar gravação de `RunEvent` e permissões do banco |
| Outbox `PENDING`/`PROCESSING` antiga | `RunOutbox` | Verificar publicador, conexão Redis e `lastError`; republicar sem duplicar `jobId` |
| Occurrences `PENDING`/`FAILED` | `ItemOccurrence` | Investigar com `reconcilePendingOccurrences()`; **nunca reenviar automaticamente** |
| `rule.skipped` com `QUOTA_PAUSED` | timeline/logs | Aguardar reset diário da cota do YouTube; revisar `YOUTUBE_DAILY_QUOTA` |
| Trava expirada | logs do worker | Confirmar `RULE_LOCK_RENEW_INTERVAL_MS` < `RULE_LOCK_TTL_MS` |
| Muitos 429 | API/Redis | Ajustar limite por IP/usuário e investigar abuso |
| Latência/erros em feeds | API | Confirmar `FEED_CACHE_MAX_AGE`, limite de itens e ETag |

Se `OTEL_EXPORTER_OTLP_ENDPOINT` estiver definido, exportar spans `bothub.engine.*` e `http.request`, além dos contadores `bothub.http.requests`, `bothub.http.request_duration`, `bothub.run.events`, `bothub.run.alerts` e `bothub.run.quota_pauses`. Sem coletor, `GET /metrics` já expõe `bothub_http_requests_total`, `bothub_http_request_duration_ms`, `bothub_run_events_total`, `bothub_run_alerts_total` e `bothub_run_quota_pauses_total` em formato Prometheus. Alertas estruturados `{"event":"alert",...}` também devem ser consumidos.

## 5. Rollback

- **Aplicação:** voltar a imagem anterior da API/worker/web; não desfazer migrações aditivas por padrão.
- **Migrações da Etapa 2:** novas colunas são anuláveis ou backfilladas e `RunOutbox` é acrescentada; reverter código primeiro é suficiente. Se for estritamente necessário, remover apenas objetos criados pela Etapa 2, com backup e janela de manutenção — nunca remover linhas de negócio.
- **Redis:** não limpar chaves globalmente. Chaves de nonce/`jti`/trava/cota/rate limit têm TTL próprio; limpar tudo invalidaria sessões de segurança em voo e filas.
- **Dados:** restaurar backup somente em incidente com perda real; registrar o motivo e o ponto de recuperação.

## 6. Matriz de auditoria de segurança

| Risco | Proteção | Evidência automatizada |
|---|---|---|
| Segredo na query string/log | Serializador `req` remove `?` | `apps/api/test/release-audit.test.ts` |
| Detalhe de DB/Redis vazado ao cliente | `/health/ready` responde apenas `dependência indisponível` | `apps/api/test/release-audit.test.ts` |
| Dev-session em produção | 404 mesmo com opt-in forçado | `apps/api/test/release-audit.test.ts` e `env.test.ts` |
| Secrets fracos/placeholders | `assertProductionEnv()` no boot | `apps/api/test/env.test.ts` |
| Conta OAuth de outro usuário | `findOwnedById` + validação em `botsRoutes` | `apps/api/test/hub.test.ts` |
| Tokens de feed de outros bots | OPML filtrado pelo dono do token | `apps/api/test/feeds.test.ts` |
| Replay de webhook / nonce OAuth | Stores Redis com `GETDEL` e `SET NX PX` | `apps/api/test/redis-stores.test.ts`, `redis-integration.test.ts` |
| SSRF/DNS rebinding | `fetchSafe()` com IP validado em cada redirect | `apps/api/test/ssrf-pinning.test.ts` |
| Duplo efeito externo | Reserva `PENDING` + máquina de estados + outbox | `packages/core/test/integrity.test.ts`, `apps/api/test/run-intent.test.ts` |
| Jornada completa | E2E clonar → rodar → eventos → feed → revogar + isolamento | `apps/api/test/e2e-release.test.ts` |
| Métrica sem vazamento | Rota/query string nunca entram como rótulo; severity/phase têm baixa cardinalidade | `apps/api/test/metrics.test.ts` |
| Vulnerabilidades conhecidas | `pnpm audit --audit-level moderate` no CI e em `verify:release` | `.github/workflows/ci.yml` |

## 7. Critério de aceite

Release considerado pronto quando `verify:release` e `release:check` estiverem verdes, os testes de integração locais passarem, o checklist de smoke for executado no ambiente de destino por alguém com acesso autorizado e nenhum acesso a produção tiver sido feito durante a implementação local.

## 8. Etapa 5 — preparação de release local (concluída ✅)

- `.dockerignore` impede que `.env`, `.git`, `node_modules`, builds e logs sejam copiados para as imagens.
- `scripts/release-check.mjs` (comando `corepack pnpm release:check`) valida, sem exibir valores de segredos:
  - variáveis obrigatórias (`POSTGRES_PASSWORD`, `DATABASE_URL`, `REDIS_URL`, `SESSION_SECRET`, `TOKEN_ENCRYPTION_KEY`, `WEBHOOK_SECRET`);
  - `DATABASE_URL`/`REDIS_URL` apontando para `localhost`/`127.0.0.1` nesta checagem;
  - presença dos ignores e dos Dockerfiles referenciados no `docker-compose.yml`;
  - `docker compose config --quiet` quando o Docker CLI está disponível (pulado com aviso quando não está);
  - `prisma migrate status` no Postgres local e, por fim, `verify:release`.
- Smoke HTTP opcional: `RELEASE_SMOKE_URL=http://localhost:3001 corepack pnpm release:check` consulta `/health`, `/health/ready`, `/metrics` e `/openapi.json`. A URL é recusada se não for local.
- Validação realizada neste workspace: `release:check` terminou em `OK`; o Docker CLI não está instalado, então apenas essa checagem foi pulada com aviso. Nenhum deploy ou acesso a produção foi feito.
