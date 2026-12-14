/**
 * Pill-tab trigger styling for `TabsTrigger` on top of the semantic `Tabs` primitives.
 */
export const underlineTabTriggerClass =
  'relative h-8 rounded-full border-0 bg-transparent px-4 text-ui-body font-medium text-text-secondary shadow-none transition-colors ' +
  'hover:text-text-primary data-[state=active]:bg-surface data-[state=active]:text-text-primary ' +
  'data-[state=active]:shadow-soft';

/**
 * Fixed tab width shared by the data page top tabs, the raw/result editor
 * bottom tabs and the cloud space bottom tabs.
 */
export const FIXED_TAB_WIDTH = 112;
export const fixedTabWidthClass = 'w-[112px] min-w-0 flex-none justify-center px-2';
export const fixedTabGroupWidth = (count: number) => count * FIXED_TAB_WIDTH;
export const fixedUnderlineTabTriggerClass = `${underlineTabTriggerClass} ${fixedTabWidthClass}`;

/**
 * Shared tab bar chrome for the main workspace pages (data, skills, automation).
 */
export const underlineTabBarClass =
  'flex h-12 flex-shrink-0 items-center gap-2 border-b border-border-subtle bg-surface px-3';
export const underlineTabListClass =
  'inline-flex items-center gap-1 rounded-full border border-border-muted bg-surface-muted p-0.5';

/**
 * Bottom pill tab bar (raw/result editor & cloud list panels).
 */
export const bottomTabBarClass =
  'dw-bottom-tabs flex h-12 flex-shrink-0 items-center border-t border-border-subtle bg-surface px-3';
export const bottomTabListClass =
  'inline-flex items-center gap-1 rounded-full border border-border-muted bg-surface-muted p-0.5';
export const bottomTabTriggerClass =
  'relative h-8 w-[112px] min-w-0 flex-none justify-center rounded-full border-0 bg-transparent px-3 text-xs font-medium text-text-secondary shadow-none transition-colors ' +
  'hover:text-text-primary data-[state=active]:bg-surface data-[state=active]:text-text-primary data-[state=active]:shadow-soft';

/**
 * Rounded toolbar strip for workspace list pages: search on the left, row actions on the right.
 */
export const flatToolbarRowClass =
  'flex h-11 flex-shrink-0 items-center gap-2 border-b border-border-subtle bg-surface px-3';

/** Primary create button rendered as a charcoal pill. */
export const toolbarPrimaryCellClass =
  'inline-flex h-8 flex-shrink-0 items-center justify-center gap-1.5 rounded-full bg-cta px-4 text-xs font-medium text-cta-foreground shadow-soft transition-colors hover:bg-cta-hover disabled:cursor-not-allowed disabled:opacity-50';

/**
 * Editor header strip (pipeline/raw-table/result-table editors): matches `underlineTabBarClass` height (h-12).
 */
export const editorHeaderRowClass =
  'flex h-12 flex-shrink-0 items-center gap-2.5 border-b border-border-subtle bg-surface px-3';

/** Config / detail body: neutral canvas so elevated pure white `.ui-group` cards stand out cleanly. */
export const configFlushBodyClass =
  'ui-config-flush min-h-0 flex-1 overflow-auto bg-background-secondary';

/** Width of the trailing icon control. */
export const toolbarEndControlWidthClass = 'w-8';

/** Primary "+ 新建…" pill at the right end of the tab bar. */
export const tabBarNewCellClass =
  'inline-flex h-8 flex-shrink-0 items-center justify-center gap-1.5 rounded-full bg-cta px-4 text-xs font-medium text-cta-foreground shadow-soft transition-colors hover:bg-cta-hover disabled:cursor-not-allowed disabled:opacity-50';
