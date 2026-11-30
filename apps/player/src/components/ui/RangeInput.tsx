import type { InputHTMLAttributes } from 'react';

interface RangeInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: string;
  /** Percentual preenchido da trilha, usado apenas para o gradiente visual. */
  valuePercent?: number;
}

export function RangeInput({
  label,
  valuePercent = 0,
  className = '',
  style,
  ...props
}: RangeInputProps) {
  const filled = Math.min(100, Math.max(0, valuePercent));

  return (
    <input
      type="range"
      aria-label={label}
      className={`h-1.5 w-full cursor-pointer appearance-none rounded-full disabled:cursor-not-allowed disabled:opacity-40 ${className}`}
      style={{
        background: `linear-gradient(to right, #34d399 ${filled}%, #3f3f46 ${filled}%)`,
        ...style,
      }}
      {...props}
    />
  );
}
