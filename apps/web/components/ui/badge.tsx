import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

type Tone = 'default' | 'success' | 'warning' | 'danger' | 'info';

const tones: Record<Tone, string> = {
  default: 'border-line text-muted',
  success: 'border-success/50 text-success',
  warning: 'border-warning/50 text-warning',
  danger: 'border-danger/50 text-danger',
  info: 'border-accent/50 text-accent',
};

export function Badge({
  tone = 'default',
  className,
  ...props
}: HTMLAttributes<HTMLSpanElement> & { tone?: Tone }) {
  return (
    <span
      className={cn(
        'surface-chip inline-flex items-center border px-2.5 py-1 font-mono text-[10px] uppercase tracking-widest',
        tones[tone],
        className,
      )}
      {...props}
    />
  );
}
