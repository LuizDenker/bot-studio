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
});
