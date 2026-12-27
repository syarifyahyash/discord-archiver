import type { ButtonHTMLAttributes } from 'react';
import { cn } from '../../lib/utils';

type ButtonVariant = 'default' | 'outline' | 'ghost';

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  default: 'bg-sky-500 text-slate-950 hover:bg-sky-400',
  outline: 'border border-slate-700 bg-transparent text-slate-200 hover:bg-slate-800/70',
  ghost: 'bg-transparent text-slate-300 hover:bg-slate-800/70 hover:text-slate-100',
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
}

export function Button({ className, variant = 'default', type = 'button', ...props }: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 disabled:cursor-not-allowed disabled:opacity-50',
        VARIANT_CLASSES[variant],
        className
      )}
      {...props}
    />
  );
}
