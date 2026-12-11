import React from 'react';
import { cn } from './cn';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  /** Error state — swaps border/focus ring to the error tone. */
  error?: boolean;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ error = false, className, ...rest }, ref) => (
    <input
      ref={ref}
      aria-invalid={error || undefined}
      className={cn(
        'h-8 w-full rounded-full border bg-surface px-2.5 text-ui-body text-text-primary transition-colors',
        'placeholder:text-text-muted',
        'focus-visible:outline-none focus-visible:ring-2',
        'disabled:cursor-not-allowed disabled:opacity-50',
        error
          ? 'border-error focus-visible:border-error focus-visible:ring-error/25'
          : 'border-border focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/20',
        className
      )}
      {...rest}
    />
  )
);
Input.displayName = 'Input';
