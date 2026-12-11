/**
 * Reusable QwenWork-inspired pill, card, footer, and tooltip class helpers.
 * All colors come from semantic CSS tokens in globals.css so light/dark modes
 * and all accent themes stay high-contrast without hard-coded hex values.
 */

export const pillPrimaryClass =
  'inline-flex h-9 select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-cta px-4 text-[13px] font-medium text-cta-foreground shadow-soft transition-colors hover:bg-cta-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:pointer-events-none disabled:opacity-45';

export const pillSecondaryClass =
  'inline-flex h-9 select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-surface px-4 text-[13px] font-medium text-text-primary shadow-soft transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:pointer-events-none disabled:opacity-45';

export const pillGhostClass =
  'inline-flex h-9 select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-[13px] font-medium text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:pointer-events-none disabled:opacity-45';

export const pillAccentClass =
  'inline-flex h-9 select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-accent-muted px-3.5 text-[13px] font-medium text-accent transition-colors hover:bg-accent/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:pointer-events-none disabled:opacity-45';

export const pillDangerClass =
  'inline-flex h-9 select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-error px-4 text-[13px] font-medium text-error-foreground shadow-soft transition-colors hover:bg-error/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-error/40 disabled:pointer-events-none disabled:opacity-45';

export const roundIconButtonClass =
  'inline-flex h-8 w-8 shrink-0 select-none items-center justify-center rounded-full text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:pointer-events-none disabled:opacity-45';

export const pillFooterClass = 'flex items-center justify-end gap-2.5 pt-3';

export const darkPillTooltipClass =
  'pointer-events-none fixed z-[10002] whitespace-nowrap rounded-full bg-tooltip px-3 py-1.5 text-[12px] font-medium leading-none text-tooltip-foreground shadow-elevated dark:border dark:border-border';

export const configCardClass = 'rounded-2xl border border-border-muted bg-surface shadow-soft';

export const configSectionTitleClass = 'text-[13px] font-semibold text-text-primary';
