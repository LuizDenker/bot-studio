import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : new Intl.DateTimeFormat('pt-BR', {
        dateStyle: 'short',
        timeStyle: 'short',
      }).format(date);
}

const relativeFormatter = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' });

/** Tempo relativo curto ("há 5 minutos", "ontem") para fichas e listas. */
export function formatRelativeTime(
  value: string | null | undefined,
  now = Date.now(),
): string {
  if (!value) return '—';
  const time = new Date(value).getTime();
  if (Number.isNaN(time)) return '—';

  const delta = time - now;
  const abs = Math.abs(delta);
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  const month = 30 * day;
  const amount = (unit: number) => (delta < 0 ? -1 : 1) * Math.round(abs / unit);

  if (abs < minute) return relativeFormatter.format(0, 'second');
  if (abs < hour) return relativeFormatter.format(amount(minute), 'minute');
  if (abs < day) return relativeFormatter.format(amount(hour), 'hour');
  if (abs < month) return relativeFormatter.format(amount(day), 'day');
  if (abs < 12 * month) return relativeFormatter.format(amount(month), 'month');
  return relativeFormatter.format(amount(12 * month), 'year');
}

export function formatSeconds(value: number | null | undefined): string {
  if (!value || value <= 0) return '—';
  const minutes = Math.floor(value / 60);
  const seconds = value % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}
