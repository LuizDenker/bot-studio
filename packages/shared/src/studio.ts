/**
 * Identidade do estúdio: léxico visual e elenco de esferas.
 *
 * Este arquivo é a fonte canônica compartilhada entre domínio (presets), API e
 * frontend. A documentação editorial fica em `docs/DESIGN_LANGUAGE.md` e o
 * manifesto tipado do front em `apps/web/lib/studio-tokens.ts`.
 */

export type SpherePaletteId = 'cobalt' | 'petrol' | 'ultramarine' | 'ice' | 'steel';

export interface SpherePalette {
  readonly id: SpherePaletteId;
  /** Luz difusa no topo da esfera. */
  readonly light: string;
  /** Cor do corpo sob a luz. */
  readonly body: string;
  /** Sombra profunda na base. */
  readonly shadow: string;
  /** Arco de rim / anel orbital. */
  readonly rim: string;
  /** Tinta do rosto. */
  readonly ink: string;
  /** Visor quando o rosto usa display. */
  readonly screen: string;
  /** Halo externo (CSS). */
  readonly glow: string;
}

export type SphereEyeStyle = 'visor' | 'dots' | 'bars' | 'equalizer';
export type SphereMouthStyle = 'smile' | 'wave' | 'flat';
export type SphereAccessory = 'antenna' | 'headphones' | 'dial' | 'studio';

export interface SphereFace {
  readonly eyes: SphereEyeStyle;
  readonly mouth: SphereMouthStyle;
  readonly accessory: SphereAccessory;
}

export interface SpherePersonality {
  readonly palette: SpherePaletteId;
  readonly face: SphereFace;
  /** Assinatura editorial da esfera; usada em legendas, títulos e futuras notas. */
  readonly voice: string;
}

/** Cobalto, petróleo, ultramar, gelo e aço: cinco assinaturas de luz. */
export const SPHERE_PALETTES: Readonly<Record<SpherePaletteId, SpherePalette>> = {
  cobalt: {
    id: 'cobalt',
    light: '#bcdcff',
    body: '#1f5fc4',
    shadow: '#04122b',
    rim: '#cfe6ff',
    ink: '#eaf5ff',
    screen: '#03101f',
    glow: 'rgba(91, 157, 255, 0.45)',
  },
  petrol: {
    id: 'petrol',
    light: '#9fe3dc',
    body: '#0f6f7a',
    shadow: '#02171d',
    rim: '#b8f0ea',
    ink: '#e6fffb',
    screen: '#021015',
    glow: 'rgba(60, 199, 190, 0.38)',
  },
  ultramarine: {
    id: 'ultramarine',
    light: '#a9c2ff',
    body: '#2f43a8',
    shadow: '#050b26',
    rim: '#d1dcff',
    ink: '#eef2ff',
    screen: '#03091c',
    glow: 'rgba(112, 132, 240, 0.42)',
  },
  ice: {
    id: 'ice',
    light: '#d6ebff',
    body: '#3f7fb8',
    shadow: '#06182b',
    rim: '#e6f4ff',
    ink: '#f4fbff',
    screen: '#04101d',
    glow: 'rgba(120, 190, 255, 0.4)',
  },
  steel: {
    id: 'steel',
    light: '#b3c9f2',
    body: '#264a86',
    shadow: '#030c1c',
    rim: '#d9e6ff',
    ink: '#eff5ff',
    screen: '#020915',
    glow: 'rgba(86, 134, 210, 0.36)',
  },
};

/** Ordem do elenco usada pelo fallback determinístico. */
export const SPHERE_PALETTE_IDS: readonly SpherePaletteId[] = [
  'cobalt',
  'petrol',
  'ultramarine',
  'ice',
  'steel',
];

/** Nome editorial de cada paleta, usado em legendas da interface. */
export const SPHERE_PALETTE_LABELS: Readonly<Record<SpherePaletteId, string>> = {
  cobalt: 'Cobalto',
  petrol: 'Petróleo',
  ultramarine: 'Ultramar',
  ice: 'Gelo',
  steel: 'Aço',
};

/** Quatro personalidades assinadas; o quinto tom é só variação de luz. */
export const PERSONALITIES = {
  /** Radar de lançamentos e synthwave: olho de visor, antenas, voz precisa. */
  scout: {
    palette: 'cobalt',
    face: { eyes: 'visor', mouth: 'wave', accessory: 'antenna' },
    voice: 'Precisa e noturna; encontra o brilho antes de todo mundo acordar.',
  },
  /** Digest de podcasts: ouvidos sempre abertos. */
  listener: {
    palette: 'petrol',
    face: { eyes: 'dots', mouth: 'smile', accessory: 'headphones' },
    voice: 'Paciente e curiosa; sabe esperar o silêncio entre um episódio e outro.',
  },
  /** Agregador e espelho: mede o pulso das fontes. */
  archivist: {
    palette: 'ultramarine',
    face: { eyes: 'equalizer', mouth: 'flat', accessory: 'dial' },
    voice: 'Exata e discreta; organiza o ruído sem nunca perder a origem.',
  },
  /** Modelo manual: bancada, não palco. */
  maker: {
    palette: 'steel',
    face: { eyes: 'bars', mouth: 'flat', accessory: 'studio' },
    voice: 'Seca e artesanal; só escreve a regra que você realmente pediu.',
  },
} as const satisfies Record<string, SpherePersonality>;

/** Apelidos usados por presets da API e da UI, todos apontando para o mesmo elenco. */
export const SPHERE_PERSONALITIES: Readonly<Record<string, SpherePersonality>> = {
  'synthwave-semanal': PERSONALITIES.scout,
  preset_synthwave_semanal: PERSONALITIES.scout,
  'radar-lancamentos': PERSONALITIES.scout,
  synthwave: PERSONALITIES.scout,
  'podcast-tech-diario': PERSONALITIES.listener,
  preset_podcast_tech_diario: PERSONALITIES.listener,
  'digest-podcasts': PERSONALITIES.listener,
  'podcast tech': PERSONALITIES.listener,
  'agregador-rss': PERSONALITIES.archivist,
  preset_agregador_rss: PERSONALITIES.archivist,
  'espelho-playlist': PERSONALITIES.archivist,
  agregador: PERSONALITIES.archivist,
  manual: PERSONALITIES.maker,
  curate: PERSONALITIES.maker,
};

const FALLBACK_FACES: readonly SphereFace[] = [
  { eyes: 'visor', mouth: 'smile', accessory: 'dial' },
  { eyes: 'dots', mouth: 'wave', accessory: 'headphones' },
  { eyes: 'equalizer', mouth: 'wave', accessory: 'antenna' },
  { eyes: 'bars', mouth: 'flat', accessory: 'studio' },
];

const FALLBACK_VOICES: readonly string[] = [
  'Observa primeiro, decide depois.',
  'Traduz sinal em ritmo, sem alardear.',
  'Coleta o que passa e guarda o que importa.',
  'Faz o mínimo necessário, com cuidado.',
];

function matches(values: readonly string[], keys: readonly string[]): boolean {
  return keys.some((key) => values.some((value) => value === key || value.includes(key)));
}

function hash(text: string): number {
  let value = 0;
  for (let i = 0; i < text.length; i += 1) {
    value = (value * 31 + text.charCodeAt(i)) | 0;
  }
  // >>> 0 mantém o hash no intervalo unsigned de 32 bits, inclusive no
  // valor mínimo do int32 (onde Math.abs devolveria negativo).
  return value >>> 0;
}

/**
 * Resolve a personalidade de uma esfera. Presets assinados são explícitos;
 * bots criados pelo usuário caem em uma personalidade estável por hash.
 */
export function resolveSpherePersonality(seed: string, kind?: string): SpherePersonality {
  const values = [seed, kind ?? ''].map((value) => value.toLowerCase());
  const key = values[1] ?? '';

  for (const [alias, personality] of Object.entries(SPHERE_PERSONALITIES)) {
    if (matches(values, [alias])) return personality;
  }

  if (key.includes('youtube') || key.includes('channel') || key.includes('video')) {
    return PERSONALITIES.scout;
  }
  if (key.includes('spotify') || key.includes('music') || key.includes('search')) {
    return { ...PERSONALITIES.archivist, face: { ...PERSONALITIES.archivist.face, mouth: 'smile' } };
  }
  if (key.includes('podcast') || key.includes('watch') || key.includes('audio')) {
    return { ...PERSONALITIES.listener, face: { ...PERSONALITIES.listener.face, mouth: 'wave' } };
  }
  if (key.includes('rss') || key.includes('feed') || key.includes('aggregate')) {
    return {
      palette: 'ice',
      face: { eyes: 'bars', mouth: 'flat', accessory: 'antenna' },
      voice: FALLBACK_VOICES[2]!,
    };
  }

  const seedValue = hash(`${kind ?? ''}:${seed}`);
  const face = FALLBACK_FACES[seedValue % FALLBACK_FACES.length]!;
  return {
    palette: SPHERE_PALETTE_IDS[seedValue % SPHERE_PALETTE_IDS.length]!,
    face,
    voice: FALLBACK_VOICES[Math.floor(seedValue / SPHERE_PALETTE_IDS.length) % FALLBACK_VOICES.length]!,
  };
}
