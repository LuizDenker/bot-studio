import { describe, expect, it } from 'vitest';
import {
  PERSONALITIES,
  SPHERE_PALETTE_LABELS,
  SPHERE_PALETTES,
  resolveSpherePersonality,
} from '../src/studio';

describe('elenco de esferas', () => {
  it('dá personalidade explícita aos presets conhecidos', () => {
    expect(resolveSpherePersonality('synthwave-semanal')).toBe(PERSONALITIES.scout);
    expect(resolveSpherePersonality('preset_podcast_tech_diario')).toBe(PERSONALITIES.listener);
    expect(resolveSpherePersonality('agregador-rss')).toBe(PERSONALITIES.archivist);
    expect(resolveSpherePersonality('manual')).toBe(PERSONALITIES.maker);
  });

  it('é determinístico para bots clonados sem preset assinado', () => {
    const seed = 'cmx0u5wuc0007ntf84ouxypkx';
    const first = resolveSpherePersonality(seed, 'Synthwave Semanal');
    expect(resolveSpherePersonality(seed, 'Synthwave Semanal')).toEqual(first);
    expect(SPHERE_PALETTES[first.palette]).toBeDefined();
    expect(first.voice.length).toBeGreaterThan(0);
  });

  it('nunca produz índice negativo, mesmo em seeds adversariais', () => {
    for (let index = 0; index < 200; index += 1) {
      const personality = resolveSpherePersonality(`seed-${index}`, `kind-${index}`);
      expect(SPHERE_PALETTES[personality.palette]).toBeDefined();
      expect(personality.face).toBeDefined();
      expect(personality.voice.length).toBeGreaterThan(0);
    }
  });

  it('dá nome editorial a todas as paletas', () => {
    expect(Object.keys(SPHERE_PALETTE_LABELS)).toHaveLength(5);
    for (const palette of Object.keys(SPHERE_PALETTES) as Array<keyof typeof SPHERE_PALETTES>) {
      expect(SPHERE_PALETTE_LABELS[palette].length).toBeGreaterThan(0);
    }
  });
});
