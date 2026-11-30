import { cva, type VariantProps } from 'class-variance-authority';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 rounded-full font-medium tracking-tight transition-all duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        default:
          'bg-accent text-slate-950 shadow-[0_10px_28px_-12px_rgba(91,157,255,0.9)] hover:bg-accent-hover hover:shadow-[0_14px_32px_-12px_rgba(91,157,255,1)]',
        secondary: 'bg-surface-subtle text-ink hover:bg-slate-700',
        outline: 'border border-line text-ink hover:border-accent hover:text-accent',
        ghost: 'text-muted hover:bg-accent/10 hover:text-accent',
        destructive: 'border border-danger text-danger hover:bg-danger hover:text-white',
      },
      size: {
        default: 'h-10 px-5 text-sm',
        sm: 'h-8 px-3.5 text-xs',
        icon: 'h-9 w-9',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  children?: ReactNode;
}

export function Button({ className, variant, size, type = 'button', ...props }: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}

export { buttonVariants };
