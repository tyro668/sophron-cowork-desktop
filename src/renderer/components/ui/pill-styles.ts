/**
 * Shared class strings for the rounded "pill" controls of the 千问办公-style UI
 * (UI_STYLE_GUIDE 按钮与操作栏). Primary actions are charcoal pills; secondary
 * actions are bordered or ghost pills; icon-only actions are round ghost buttons.
 * Dialog / panel footers are padded and right-aligned — never flush split cells.
 */
const pillBase =
  'inline-flex h-8 shrink-0 select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-[12.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:cursor-not-allowed disabled:opacity-50';

export const pillPrimaryClass = `${pillBase} bg-primary text-primary-foreground hover:bg-primary-hover`;
export const pillSecondaryClass = `${pillBase} border border-border-subtle bg-surface text-text-secondary hover:bg-surface-hover hover:text-text-primary`;
export const pillGhostClass = `${pillBase} text-text-secondary hover:bg-surface-hover hover:text-text-primary`;
export const pillAccentGhostClass = `${pillBase} text-accent hover:bg-accent-muted`;
export const pillDangerClass = `${pillBase} bg-error text-error-foreground hover:bg-error/90`;
export const pillDangerOutlineClass = `${pillBase} border border-error/30 bg-surface text-error hover:bg-error/10`;

/** Compact 28px variants for dense rows (badges, inline actions). */
export const pillSmClass = 'h-7 px-3 text-[12px]';

export const roundIconButtonClass =
  'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-text-muted transition-colors hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:cursor-not-allowed disabled:opacity-50';

/** Padded, right-aligned dialog / panel footer holding pill buttons. */
export const pillFooterClass = 'flex shrink-0 items-center justify-end gap-2 px-4 py-3';

export const pillInputClass =
  'h-8 min-w-0 rounded-full border border-border-subtle bg-surface px-3 text-[12.5px] text-text-primary outline-none transition-colors placeholder:text-text-muted focus:border-accent focus:ring-2 focus:ring-accent/15 disabled:opacity-60';

/** Dark pill tooltip (matches the activity rail tooltip). */
export const darkTooltipClass =
  'pointer-events-none fixed z-[10010] rounded-full bg-tooltip px-3 py-1 text-[12px] font-medium leading-4 text-tooltip-foreground shadow-elevated';

/** Rounded pill tab used inside segmented tab groups. */
export const pillTabClass = (active: boolean) =>
  `inline-flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-[12.5px] font-medium transition-colors ${
    active
      ? 'bg-accent-muted text-accent'
      : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary'
  }`;
