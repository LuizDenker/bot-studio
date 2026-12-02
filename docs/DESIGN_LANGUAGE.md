# Linguagem visual — Estúdio de Bots

Este documento é o contrato editorial do produto. Ele define **como a interface fala**, não apenas como ela se parece. Quando uma decisão visual entrar em conflito com uma regra aqui, a regra vence.

## 1. Manifesto

A interface é um **estúdio noturno**, não um painel administrativo. Três gestos sustentam tudo:

1. **Luz em vez de moldura.** Profundidade vem de gradiente, halo e sombra difusa. Bordas retangulares só aparecem quando necessárias para delimitar um campo de formulário — nunca para emoldurar conteúdo.
2. **Um foco por vez.** Cada tela tem um objeto principal. O resto é órbita: índice, meta-informação, ações secundárias.
3. **Voz própria.** Cada bot tem personalidade declarada no domínio. Não é decoração sorteada no componente: é escolha autoral que viaja do preset até o avatar.

Frase-recorrente: `ORIGEM → REGRA → SAÍDA`. Ela aparece no hero, na ficha e na vitrine. É a assinatura lógica do produto.

## 2. Onde os tokens vivem

| Camada | Arquivo | Papel |
| --- | --- | --- |
| Domínio | `packages/shared/src/studio.ts` | Paletas, elenco, `voice` e resolver determinístico |
| Presets | `packages/core/src/presets.ts` | Cada preset declara sua `personality` |
| API | `apps/api/src/routes/catalog.ts` | Publica `personality` no catálogo (campo aditivo) |
| Front | `apps/web/lib/studio-tokens.ts` | Manifesto tipado: cor, movimento, tipografia, forma, elevação, layout e elenco |
| Runtime CSS | `apps/web/app/globals.css` | Variáveis CSS usadas pelos componentes |
| Contrato | `apps/web/lib/studio-tokens.test.ts` | Falha se CSS e manifesto divergirem |

Regra prática: **nunca console uma cor hex em componente**. Use `var(--…)` ou um token de `studioTokens`.

## 3. Cor

Azul profundo com três temperaturas: marinho (base), petróleo (meio-tom) e cobalto (luz).

| Token | Valor | Uso |
| --- | --- | --- |
| `--background` | `#030b18` | Fundo da página |
| `--surface` | `#071a31` | Superfície elevada discreta |
| `--surface-subtle` | `#0d2748` | Halo, trilha, preenchimento suave |
| `--foreground` | `#eef5ff` | Texto principal |
| `--muted` | `#93a9c9` | Texto de apoio |
| `--border` | `rgba(126, 174, 255, 0.16)` | Linhas de separação, nunca caixas |
| `--accent` | `#5b9dff` | Foco, seleção, Chamada principal |
| `--accent-2` | `#7b6cf6` | Segunda luz, contraponto |
| `--success` | `#6fd7bd` | Execução concluída |
| `--warning` | `#e8bc78` | Execução parcial |
| `--danger` | `#f28d9b` | Erro, validação |

Gradiente canônico da página: três radiais assimétricos + linear vertical, com `background-attachment: fixed`. Não repetir o mesmo gradiente em cada bloco.

## 4. Tipografia

Três vozes, sem quarta família:

- **Display** (`--font-display`): títulos e nome do bot. Peso 750–800, `letter-spacing` negativo, `line-height` ~0.95.
- **Corpo** (`--font-body`): leitura confortável, `line-height: 1.65`.
- **Mono** (`--font-mono`): índices (`01`), rótulos, metadados, status. É a “voz de máquina” do estúdio.

Escala: `--step-nano` (0.5rem) → `--step-fine` (0.625rem) → `--step-micro` (0.6875rem) → `--step-meta` (0.75rem) → `--step-body` (1rem) → `--step-lead` → `--step-section` → `--step-title` → `--step-display` (até 6.25rem). Hierarquia dramática vem da distância entre degraus, não de mais peso. No Tailwind, `text-nano`, `text-fine` e `text-micro` leem esses degraus.

## 4.1 Forma e elevação

Raios (`--radius-xs` a `--radius-lg`, além de `--radius-pill`) e sombras (`--shadow-hero`, `--shadow-stage`, `--shadow-soft`, `--shadow-sphere`, `--shadow-focus`) também vivem no manifesto. Componente novo escolhe um token; não inventa `border-radius` nem `box-shadow` solto. Medidas estruturais (`--layout-header`, `--layout-rail`, `--layout-toc`, `--page-max`, `--header-max`) evitam números mágicos em utilities.

## 5. Movimento

Gramática curta e previsível:

| Token | Valor | Uso |
| --- | --- | --- |
| `--dur-instant` | 100ms | Micro-estado de botão |
| `--dur-fast` | 160ms | Hover, foco |
| `--dur-base` | 240ms | Troca de seleção |
| `--dur-slow` | 480ms | Entrada de painel |
| `--dur-ambient` | 7s | Flutuação da esfera em destaque |
| `--ease-out-expo` | `cubic-bezier(0.16, 1, 0.3, 1)` | Entrada, expansão |
| `--ease-soft` | `cubic-bezier(0.65, 0, 0.35, 1)` | Transições neutras |
| `--ease-spring` | `cubic-bezier(0.34, 1.56, 0.64, 1)` | Seleção com leve ultrapasso |

`prefers-reduced-motion: reduce` desliga flutuação, transição e rolagem suave. Nenhuma informação pode depender de animação para ser entendida.

## 6. Elenco de esferas

Cinco assinaturas de luz (`SPHERE_PALETTES`): `cobalt`, `petrol`, `ultramarine`, `ice`, `steel`. Cada uma tem luz difusa, corpo, sombra profunda, rim, tinta, visor e halo.

Quatro personalidades assinadas (`PERSONALITIES`):

| Elenco | Paleta | Rosto | Voz | Presets |
| --- | --- | --- | --- | --- |
| `scout` | cobalt | visor + onda + antenas | “Precisa e noturna; encontra o brilho antes de todo mundo acordar.” | Synthwave Semanal, Radar de Lançamentos |
| `listener` | petrol | olhos + sorriso + fones | “Paciente e curiosa; sabe esperar o silêncio entre um episódio e outro.” | Podcast Tech Diário, Digest de Podcasts |
| `archivist` | ultramarine | equalizador + boca reta + dial | “Exata e discreta; organiza o ruído sem nunca perder a origem.” | Agregador RSS, Espelho para Playlist |
| `maker` | steel | barras + boca reta + bancada | “Seca e artesanal; só escreve a regra que você realmente pediu.” | Montar do zero |

Bots criados pelo usuário recebem uma personalidade estável por hash (`resolveSpherePersonality`). Ela nunca muda entre renders nem entre sessões. A `voice` aparece como título da esfera e está reservada para futuras notas editoriais.

O palco consome `--bot-glow`, `--bot-rim` e `--bot-light` da personalidade ativa: o halo, o anel e a luz da esfera mudam de temperatura junto com o elenco. A `voice` também é uma legenda visível em mono e entra na região `aria-live`, para não depender do `title` de um elemento decorativo.

## 7. Regras de composição

- **Palco, não lista.** Um bot em foco; os demais ficam na faixa de bolhas. A faixa rola no mobile e nunca empurra a página para fora.
- **Ficha é palco com índice.** A ficha do bot repete a esfera XL, o halo e a voz da vitrine. Em telas largas, um sumário `01–04` fica preso à direita; no mobile, a mesma ordem de seções basta, e uma barra de ações fixa mantém “rodar” e “pausar” ao alcance do polegar.
- **Contagem visível.** Cada seção mostra quantos itens tem (`section-count`), e listas vazias explicam o próximo passo em vez de só dizer “nada aqui”.
- **Faixa com saída.** No mobile, a legenda “deslize para explorar” revela que a faixa continua. `PageUp`/`PageDown` movem três esferas por vez, além das setas, `Home` e `End`.
- **Ação única.** Cada palco tem um CTA principal (clonar). Ações destrutivas vivem na ficha, atrás de contexto.
- **Sem caixas repetidas.** painéis usam luz de fundo e uma linha superior; não usamos `card` com borda em toda seção.
- **Texto longo quebra.** `wrap-anywhere` em nomes, descrições e metadados. Nenhum `overflow-x` na página.
- **Foco visível sempre.** Anel com `--accent`, inclusive em esferas selecionadas por teclado.
- **Número é ornamento.** Índices `01`, `02` são a caligrafia do estúdio; use com moderação.

## 8. Observabilidade

A execução deixou de ser caixa-preta. `onEvent` do motor escreve no log estruturado **e** gera um `RunEvent` persistido:

- `rule.queued` é criado pela API no clique de “Rodar agora”, antes do worker existir.
- `rule.started → discovered → persisted → target → finished/failed` vem do motor, nessa ordem.
- `rule.locked` e `rule.skipped` explicam por que nada aconteceu.
- Cada evento carrega `runId`, `ruleId`, `botId`, `tone` (`info`, `success`, `warning`, `error`), `message` e `details` serializáveis.

Na ficha, a timeline aparece dentro de **Execuções**: agrupa eventos por run, lê do mais antigo para o mais novo e usa a mesma gramática de cores dos status. A trilha vertical é uma linha de luz com pontos — não uma tabela dentro da tabela. No máximo três runs por vez; o resto fica resumido.

A seção de execuções é uma **mesa ao vivo**: `GET /bots/:botId/runs/stream` entrega um snapshot de runs/eventos e atualizações a cada 2 s por SSE, com heartbeat de 15 s. O selo `run-stream` diz se a conexão está ao vivo, reconectando ou offline; o resumo `run-summary` mostra fila, execução, concluídas e atenção; linhas em execução ou com falha ganham um fio de luz à esquerda. Se o stream cair, o web assume polling de 5 s até reconectar — a página nunca fica muda.

A ponte `apps/api/src/run-events.ts` nunca deixa uma falha de banco quebrar o job: o erro vira `run_event.persist_error` no log e a execução continua. Quando o BullMQ reprocessa um job com o mesmo `runId`, marcos únicos (`started`, `failed`, `finished` etc.) são gravados uma vez; `rule.target` permanece por destino.

## 9. Estados e navegação

Os estados de espera e falha têm o mesmo vocabulário do resto do estúdio: tipografia mono, linhas de luz e nenhum modal. `loading.tsx`, `error.tsx` e `not-found.tsx` usam `PageHero` e oferecem sempre uma saída ("tentar novamente" ou "voltar ao catálogo").

- `apiFetch` tem timeout padrão de 10 s e encaminha sinais externos de abortamento. O erro de timeout é um `ApiError(408)`.
- Os filtros `q`, `type` e `format` da vitrine vivem na URL. Busca é normalizada (espaços colapsados, até 120 caracteres) e escrita com debounce de 250 ms; origem e saída só aceitam valores do manifesto. Parâmetros de outras features são preservados.
- O palco tem região `aria-live="polite"` para anunciar o modelo em destaque, a `voice` e o início do clone. O contador de modelos e a lista vazia também falam com leitores de tela.
- **O clone é global.** Enquanto uma mutação está pendente, o painel fica `aria-busy` e o CTA mostra “clonando…”; se o usuário trocar de esfera, o palco nomeia o modelo que está sendo clonado em vez de esconder o estado.
- **A ficha tem mapa e atalho.** O sumário lateral (`bot-toc`) aponta para `#secao-regras`, `#secao-destinos`, `#secao-execucoes` e `#secao-saidas`; os alvos usam `scroll-mt` para não sumirem sob a topbar. Datas de atualização e de último run aparecem em tempo relativo (`há 5 minutos`), com a data completa no `title`.
- **A paleta é global.** `Ctrl/⌘+K` abre a paleta de páginas, bots e modelos de qualquer tela. O foco entra no campo, `↑`/`↓`/`Home`/`End` percorrem resultados, `Enter` abre, `Esc` fecha e devolve o foco ao gatilho; `Tab` fica preso no painel. O corpo trava o scroll sem deslocar a página.
- **Ao vivo com fallback.** O status do stream é anunciado por `role="status"` e o ponto pulsante some em `prefers-reduced-motion`. Nada de spinner eterno: ou o selo está ao vivo, ou o polling assume.
- **A barra rápida não cobre conteúdo.** No mobile, `bot-quickbar` fica `sticky` no rodapé da viewport, respeita `safe-area-inset-bottom` e some em telas largas, onde as ações já vivem no cabeçalho.
- Movimento é sempre condicionado a `prefers-reduced-motion`; spinners, pulsos e `scroll-behavior` param quando o usuário pede menos animação.
- O SVG volumétrico é a esfera canônica. Arquivos `.webp` só são carregados quando explicitamente informados, para não gerar requisições a assets opcionais ausentes.
- A faixa de modelos vem antes do palco na árvore (`tablist → tabpanel`); CSS preserva o palco acima na tela sem quebrar a ordem de foco.

## 10. Verificação

```powershell
corepack pnpm typecheck
corepack pnpm lint
corepack pnpm test
corepack pnpm build
```

Para subir o ambiente local após um restart: `powershell -ExecutionPolicy Bypass -File .\scripts\dev-up.ps1`. O script é idempotente e sobe Redis → Postgres → API → worker → web → CDP.

O teste `studio-tokens.test.ts` garante que nenhuma variável de `globals.css` saia do manifesto tipado; `showcase.test.ts` cobre teclado, voz, assinatura e contagens; `utils.test.ts` fixa o tempo relativo. `packages/shared/test/studio.test.ts` garante que o elenco dos presets continua explícito e determinístico.
