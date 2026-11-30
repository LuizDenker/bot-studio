# @bothub/player

Player de música em React + TypeScript + Vite + Tailwind CSS + Zustand, integrado ao workspace pnpm do monorepo.

## Executar

```powershell
corepack pnpm --filter @bothub/player dev
```

Também é possível usar `corepack pnpm dev:player` a partir da raiz. Para validar:

```powershell
corepack pnpm --filter @bothub/player typecheck
corepack pnpm --filter @bothub/player build
```

## Estrutura

```text
apps/player/
├── src/
│   ├── components/
│   │   ├── layout/     AppShell, Sidebar
│   │   ├── library/    TrackList, TrackRow
│   │   ├── player/     PlayerBar, PlayerControls, NowPlaying, ProgressBar, QueuePanel, VolumeControl
│   │   └── ui/         IconButton, RangeInput, TrackArtwork
│   ├── data/           catálogo de demonstração
│   ├── hooks/          useAudioPlayer, useLibrary, useKeyboardShortcuts, useFormattedTime
│   ├── services/       audio.service (HTMLAudioElement), library.service (catálogo)
│   ├── store/          player.store (Zustand) e selectors
│   ├── types/          Track, Playlist, PlayerState, PlayerActions
│   └── utils/          formatação de tempo
├── index.html
├── vite.config.ts
└── tsconfig.json
```

## Estado global

`usePlayerStore` controla `queue`, `currentTrack`, `currentIndex`, `activePlaylistId`, `status`, `progress`, `duration`, `volume`, `muted`, `shuffle`, `repeat` e `seekToken`, além das ações de reprodução (play/pause, próxima/anterior, busca, fila, volume e modos).

O hook `useAudioPlayer` é a única ponte com o DOM: ele sincroniza a store com um `HTMLAudioElement` criado pelo `audio.service`. Para trocar as faixas de demonstração por dados reais, substitua `library.service` mantendo as interfaces `Track` e `Playlist`.

## Atalhos

| Tecla | Ação |
| --- | --- |
| `Espaço` | play/pause |
| `←` / `→` | retroceder/avançar 5 segundos |
| `↑` / `↓` | volume |
| `M` | silenciar |
| `S` | shuffle |
| `R` | repetição (off → all → one) |
| `N` / `P` | próxima/anterior |
