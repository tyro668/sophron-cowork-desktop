import type { ReactNode } from 'react';

/** Shared header chrome for page-variant data list tables (原始表 / 结果表). */
export const DATA_LIST_HEADER_ROW_CLASS = 'h-10 text-xs font-medium text-text-secondary';

/** Shared data-row chrome for page-variant lists: airy rows, subtle separators, no vertical dividers. */
export const DATA_LIST_PAGE_ROW_CLASS =
  'h-[3.25rem] cursor-pointer transition-colors [&>td]:border-b [&>td]:border-border-subtle/40';

/** Boxed type icon used by the 结果表 list; raw-table page rows reuse the same treatment. */
export function DataListTypeIcon({ children }: { children: ReactNode }) {
  return (
    <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-accent-muted">
      {children}
    </span>
  );
}

/**
 * Fill-height list table: sticky pure-surface header with a single crisp bottom
 * hairline, airy rows with no vertical column dividers, and a borderless filler row.
 */
export function DataListTable({
  testId,
  colSpan,
  header,
  children,
}: {
  testId: string;
  colSpan: number;
  header: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="data-list-table-shell bg-surface px-3" data-testid={testId}>
      <table className="data-list-table-fill w-full table-fixed border-separate border-spacing-0 text-left [&_thead_th]:sticky [&_thead_th]:top-0 [&_thead_th]:z-[2] [&_thead_th]:border-b [&_thead_th]:border-border [&_thead_th]:bg-surface [&_thead_th]:font-medium [&_thead_th]:text-text-secondary">
        <thead>{header}</thead>
        <tbody>
          {children}
          <tr
            data-list-filler="true"
            data-testid="data-list-filler"
            aria-hidden="true"
            className="pointer-events-none h-full border-0"
          >
            <td colSpan={colSpan} className="h-auto border-0 p-0 align-top" />
          </tr>
        </tbody>
      </table>
    </div>
  );
}
