import { forwardRef } from 'react';
import type { InputHTMLAttributes } from 'react';
import { cn } from '../lib/cn';

type InputProps = InputHTMLAttributes<HTMLInputElement>;

export const Input = forwardRef<HTMLInputElement, InputProps>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    className={cn(
      'w-full rounded-xl border border-[var(--color-border-soft)] bg-surface px-3 py-2 text-sm text-[var(--color-ink-strong)] outline-none transition-colors placeholder:text-[var(--color-ink-subtle)] focus:border-[var(--color-brand-forest)] focus:ring-2 focus:ring-[var(--color-focus-ring)]',
      className,
    )}
    {...props}
  />
));

Input.displayName = 'Input';
