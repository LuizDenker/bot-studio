import {
  PERSONALITIES,
  SPHERE_PALETTE_IDS,
  SPHERE_PALETTES,
  SPHERE_PERSONALITIES,
  resolveSpherePersonality,
  type SpherePersonality,
} from '@bothub/shared';

/**
 * Manifesto tipado do estúdio. `globals.css` é a aplicação runtime destes
 * valores; `cssTokenContract` garante que os dois não divirjam (há teste de
 * paridade em `studio-tokens.test.ts`).
 */
export const studioTokens = {
  color: {
    background: '#030b18',
    surface: '#071a31',
    surfaceSubtle: '#0d2748',
    foreground: '#eef5ff',
    muted: '#93a9c9',
    border: 'rgba(126, 174, 255, 0.16)',
    accent: '#5b9dff',
    accentAlt: '#7b6cf6',
    accentHover: '#8ab6ff',
    success: '#6fd7bd',
    warning: '#e8bc78',
    danger: '#f28d9b',
  },
  motion: {
    duration: {
      instant: '100ms',
      fast: '160ms',
      base: '240ms',
      slow: '480ms',
      ambient: '7s',
    },
    easing: {
      outExpo: 'cubic-bezier(0.16, 1, 0.3, 1)',
      soft: 'cubic-bezier(0.65, 0, 0.35, 1)',
      spring: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
    },
  },
  type: {
    display:
      "'Segoe UI Variable Display', 'Segoe UI', ui-sans-serif, system-ui, -apple-system, sans-serif",
    body: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif",
    mono: "'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace",
    scale: {
      micro: '0.6875rem',
      meta: '0.75rem',
      body: '1rem',
      lead: 'clamp(0.95rem, 1.35vw, 1.1rem)',
      section: 'clamp(1.5rem, 3vw, 2.5rem)',
      title: 'clamp(2.1rem, 5vw, 3.6rem)',
      display: 'clamp(2.75rem, 7.2vw, 6.25rem)',
    },
  },
  /** Cinco assinaturas de luz e quatro personalidades assinadas. */
  spheres: SPHERE_PALETTES,
  cast: PERSONALITIES,
} as const;

/** Contrato 1:1 com as variáveis declaradas em `apps/web/app/globals.css`. */
export const cssTokenContract: Readonly<Record<string, string>> = {
  '--background': studioTokens.color.background,
  '--surface': studioTokens.color.surface,
  '--surface-subtle': studioTokens.color.surfaceSubtle,
  '--foreground': studioTokens.color.foreground,
  '--muted': studioTokens.color.muted,
  '--border': studioTokens.color.border,
  '--accent': studioTokens.color.accent,
  '--accent-2': studioTokens.color.accentAlt,
  '--accent-hover': studioTokens.color.accentHover,
  '--success': studioTokens.color.success,
  '--warning': studioTokens.color.warning,
  '--danger': studioTokens.color.danger,
  '--dur-instant': studioTokens.motion.duration.instant,
  '--dur-fast': studioTokens.motion.duration.fast,
  '--dur-base': studioTokens.motion.duration.base,
  '--dur-slow': studioTokens.motion.duration.slow,
  '--dur-ambient': studioTokens.motion.duration.ambient,
  '--ease-out-expo': studioTokens.motion.easing.outExpo,
  '--ease-soft': studioTokens.motion.easing.soft,
  '--ease-spring': studioTokens.motion.easing.spring,
  '--font-display': studioTokens.type.display,
  '--font-body': studioTokens.type.body,
  '--font-mono': studioTokens.type.mono,
  '--step-micro': studioTokens.type.scale.micro,
  '--step-meta': studioTokens.type.scale.meta,
  '--step-body': studioTokens.type.scale.body,
  '--step-lead': studioTokens.type.scale.lead,
  '--step-section': studioTokens.type.scale.section,
  '--step-title': studioTokens.type.scale.title,
  '--step-display': studioTokens.type.scale.display,
};

export {
  PERSONALITIES,
  SPHERE_PALETTE_IDS,
  SPHERE_PALETTES,
  SPHERE_PERSONALITIES,
  resolveSpherePersonality,
};
export type { SpherePersonality };

/** Personalidade explícita de um preset da UI, sem depender de string matching. */
export function personalityFor(key: string): SpherePersonality {
  return SPHERE_PERSONALITIES[key] ?? resolveSpherePersonality(key);
}
