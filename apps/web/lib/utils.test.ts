import { describe, expect, it } from 'vitest';
import { formatRelativeTime } from './utils';

const now = Date.parse('2026-11-30T12:00:00.000Z');

describe('tempo relativo', () => {
  it('descreve o passado recente em minutos e horas', () => {
    expect(formatRelativeTime('2026-11-30T11:55:00.000Z', now)).toBe('há 5 minutos');
    expect(formatRelativeTime('2026-11-30T09:00:00.000Z', now)).toBe('há 3 horas');
    expect(formatRelativeTime('2026-11-30T11:59:40.000Z', now)).toBe('agora');
  });

  it('usa unidades naturais para dias e meses', () => {
    expect(formatRelativeTime('2026-11-29T12:00:00.000Z', now)).toBe('ontem');
    expect(formatRelativeTime('2026-11-20T12:00:00.000Z', now)).toBe('há 10 dias');
    expect(formatRelativeTime('2026-08-30T12:00:00.000Z', now)).toBe('há 3 meses');
  });

  it('descreve o futuro e protege valores inválidos', () => {
    expect(formatRelativeTime('2026-11-30T12:05:00.000Z', now)).toBe('em 5 minutos');
    expect(formatRelativeTime(null, now)).toBe('—');
    expect(formatRelativeTime('não é data', now)).toBe('—');
  });
});
