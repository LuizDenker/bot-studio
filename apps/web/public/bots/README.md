# Avatares dos bots

Coloque aqui as imagens esféricas usadas pelos avatares. O componente
`apps/web/components/bot-avatar.tsx` recorta cada imagem com `object-fit: cover`
dentro de uma esfera com sombra interna, reflexo e realce no hover/foco.

Arquivos esperados:

| Arquivo | Usado por |
| --- | --- |
| `bot-01.webp` | Synthwave Semanal / Radar de Lançamentos |
| `bot-02.webp` | Podcast Tech Diário / Digest de Podcasts |
| `bot-03.webp` | Agregador RSS / Espelho para Playlist |
| `default.webp` | bots criados manualmente e presets novos |

Enquanto um arquivo não existir, o avatar cai automaticamente para o SVG
determinístico em preto/violeta — nunca aparece uma imagem quebrada.
