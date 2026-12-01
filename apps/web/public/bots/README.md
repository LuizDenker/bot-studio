# Avatares dos bots

A forma canônica de um bot é a **esfera SVG determinística** gerada por
`apps/web/components/bot-avatar.tsx`: paleta, rosto e voz vêm de
`packages/shared/src/studio.ts`. Nenhuma requisição a arquivo local é feita por
padrão, então o estúdio funciona igual em dev, build e deploy.

Se você quiser substituir uma esfera por uma imagem própria, coloque o arquivo
nesta pasta e passe o caminho explicitamente:

```tsx
<BotAvatar seed={bot.id} image="/bots/bot-01.webp" />
```

`image={null}` força o SVG mesmo quando um arquivo existe. Um arquivo que falha
ao carregar cai no SVG na mesma sessão; não há imagem quebrada.

Sugestão de nomes (opcionais):

| Arquivo | Uso sugerido |
| --- | --- |
| `bot-01.webp` | Synthwave Semanal / Radar de Lançamentos |
| `bot-02.webp` | Podcast Tech Diário / Digest de Podcasts |
| `bot-03.webp` | Agregador RSS / Espelho para Playlist |
| `default.webp` | bots criados manualmente |

Imagens devem ser quadradas, com fundo transparente ou circular, e recortadas
pelo componente com `object-fit: cover` dentro da máscara de esfera.
