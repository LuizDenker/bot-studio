# Fase 0 — estabilização de segurança e autenticação

Este documento registra as mudanças arquiteturais aplicadas na Fase 0 do roadmap de auditoria. Nenhuma tecnologia foi trocada e nenhuma funcionalidade existente foi removida.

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

`corepack pnpm verify` (typecheck + lint + test + build) passou: 158 testes aprovados, 2 pulados (testes de integração Redis), 0 erros de lint e build de todas as aplicações concluído.
