import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cssTokenContract, studioTokens } from './studio-tokens';

const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
const blocks = [
  css.match(/:root\s*\{([\s\S]*?)\n\}/)?.[1] ?? '',
  css.match(/@theme inline\s*\{([\s\S]*?)\n\}/)?.[1] ?? '',
];
const declared = new Map<string, string>();
for (const block of blocks) {
  for (const line of block.split('\n')) {
    const match = line.match(/^\s*(--[\w-]+):\s*(.+);\s*$/);
    if (match) declared.set(match[1]!, match[2]!.trim());
  }
}

const componentSources = [
  '../components/bot-avatar.tsx',
  '../components/bot-showcase.tsx',
  '../components/bot-profile-hero.tsx',
  '../components/bot-preset-picker.tsx',
  '../components/ui/button.tsx',
].map((path) => readFileSync(new URL(path, import.meta.url), 'utf8'));

describe('manifesto do estúdio', () => {
  it('mantém o contrato de CSS em paridade com os tokens tipados', () => {
    expect(declared.size).toBeGreaterThan(0);
    for (const [name, value] of Object.entries(cssTokenContract)) {
      expect(declared.get(name), `variável ${name} ausente em globals.css`).toBe(value);
    }
  });

  it('expõe cinco paletas e quatro personalidades assinadas', () => {
    expect(Object.keys(studioTokens.spheres)).toHaveLength(5);
    expect(Object.keys(studioTokens.cast)).toHaveLength(4);
    expect(new Set(Object.values(studioTokens.spheres).map((palette) => palette.id)).size).toBe(5);
  });

  it('aplica o halo da personalidade em vez de um azul fixo', () => {
    expect(css).toContain('var(--bot-glow');
    expect(css).toContain('var(--bot-rim');
    expect(css).toContain('var(--bot-light');
    expect(componentSources[0]).toContain("'--bot-glow': palette.glow");
  });

  it('usa forma, elevação e medidas declaradas no manifesto', () => {
    expect(studioTokens.radius.pill).toBe('9999px');
    expect(studioTokens.elevation.hero).toContain('inset');
    expect(css).toContain('var(--radius-pill)');
    expect(css).toContain('var(--shadow-hero)');
    expect(css).toContain('var(--layout-toc)');
  });

  it('não deixa cor hex ou rgba solta nos componentes da vitrine', () => {
    for (const [index, source] of componentSources.entries()) {
      expect(source, `componente ${index} tem cor literal`).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
    }
  });
});
