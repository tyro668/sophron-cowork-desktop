import type { AppLogoVariant } from '../../shared/contracts';
import { cn } from './ui/cn';
import markSrc from '../assets/jade-mark.svg';
import foldSrc from '../assets/logo-fold.png';

const foldMask = `url("${foldSrc}") center / contain no-repeat`;

export function BrandMark({
  variant,
  className,
  label,
}: {
  variant: AppLogoVariant;
  className?: string;
  label?: string;
}) {
  return (
    <span
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn('inline-block flex-shrink-0', className)}
      style={
        variant === 'mark'
          ? { background: `url("${markSrc}") center / contain no-repeat` }
          : { backgroundColor: 'var(--color-brand-mark)', WebkitMask: foldMask, mask: foldMask }
      }
    />
  );
}
