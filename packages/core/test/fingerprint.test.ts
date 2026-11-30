import { describe, expect, it } from 'vitest';
import { fingerprint, normalizeUrl } from '../src/fingerprint';

describe('normalizeUrl', () => {
  it('remove hash e parâmetros de tracking', () => {
    expect(normalizeUrl('https://Example.com/video?utm_source=x&v=42#t=10')).toBe(
      'https://example.com/video?v=42',
    );
  });
});

describe('fingerprint', () => {
  it('é determinístico para a mesma entrada', () => {
    const a = fingerprint('YOUTUBE', 'abc123', 'https://youtube.com/watch?v=abc123');
    const b = fingerprint('YOUTUBE', 'abc123', 'https://youtube.com/watch?v=abc123');
    expect(a).toBe(b);
    expect(a).toMatch(/^[a-f0-9]{64}$/);
  });

  it('diferencia providers e ignora utm', () => {
    const base = fingerprint('YOUTUBE', 'abc', 'https://youtube.com/watch?v=abc');
    const outroProvider = fingerprint('RSS', 'abc', 'https://youtube.com/watch?v=abc');
    const comUtm = fingerprint('YOUTUBE', 'abc', 'https://youtube.com/watch?v=abc&utm_medium=email');

    expect(base).not.toBe(outroProvider);
    expect(base).toBe(comUtm);
  });
});
