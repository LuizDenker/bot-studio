import { describe, expect, it } from 'vitest';
import {
  PERSONALITIES,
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
});
