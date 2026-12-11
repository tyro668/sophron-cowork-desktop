import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useFormTranslation } from '../../../hooks/useFormTranslation';

import { Search } from 'lucide-react';
import { useDataFieldTypeLabel } from '../../../hooks/useDataFieldTypeLabel';
import { DataTypeIcon } from './DataTypeIcon';

export type SelectionMode = 'single' | 'multi';

export interface GlassFieldMultiSelectProps {
  columns: string[];
  selected: string[];
  onChange: (selected: string[]) => void;
  columnTypes?: Record<string, string>;
  maxHeight?: string;
  selectionMode?: SelectionMode;
  variant?: 'flat' | 'glass';
  className?: string;
  searchBordered?: boolean;
  /** Strip the outer rounded border/background so the list can sit inside an
   *  already-framed container (e.g. a dropdown popup). */
  borderless?: boolean;
  itemExtras?: (column: string) => ReactNode;
  columnLabel?: (column: string) => string;
}

export const GlassFieldMultiSelect = memo(function GlassFieldMultiSelect({
  columns,
  selected,
  onChange,
  columnTypes,
  maxHeight = '160px',
  selectionMode = 'multi',
  variant = 'flat',
  className = '',
  searchBordered = false,
  borderless = false,
  itemExtras,
  columnLabel,
}: GlassFieldMultiSelectProps) {
  const tr = useFormTranslation('fieldPicker');
  const dataTypeLabel = useDataFieldTypeLabel();

  const [search, setSearch] = useState('');
  const listRef = useRef<HTMLDivElement | null>(null);
  const pendingScrollTopRef = useRef<number | null>(null);
  const restoreFramesRef = useRef(0);

  const lockScrollTop = useCallback(() => {
    const listEl = listRef.current;
    if (!listEl) return;
    pendingScrollTopRef.current = listEl.scrollTop;
    restoreFramesRef.current = 6;
  }, []);

  const restoreScrollTop = useCallback(() => {
    const listEl = listRef.current;
    const pendingScrollTop = pendingScrollTopRef.current;
    if (!listEl || pendingScrollTop === null) return;

    const maxScrollTop = Math.max(0, listEl.scrollHeight - listEl.clientHeight);
    const target = Math.max(0, Math.min(pendingScrollTop, maxScrollTop));
    if (listEl.scrollTop !== target) {
      listEl.scrollTop = target;
    }

    restoreFramesRef.current -= 1;
    if (restoreFramesRef.current <= 0) {
      pendingScrollTopRef.current = null;
    }
  }, []);

  useLayoutEffect(() => {
    if (restoreFramesRef.current > 0) {
      restoreScrollTop();
    }
  });

  useEffect(() => {
    if (restoreFramesRef.current > 0) {
      restoreScrollTop();
    }
  });

  useEffect(() => {
    pendingScrollTopRef.current = null;
    restoreFramesRef.current = 0;
  }, [search]);

  const filtered = useMemo(() => {
    const lower = search.toLowerCase().trim();
    if (!lower) return columns;
    return columns.filter((c) => {
      if (c.toLowerCase().includes(lower)) return true;
      const type = columnTypes?.[c];
      if (!type) return false;
      if (type.toLowerCase().includes(lower)) return true;
      return dataTypeLabel(type).toLowerCase().includes(lower);
    });
  }, [columns, columnTypes, dataTypeLabel, search]);

  // Selected values absent from the option list stay listed (and removable)
  // so stale config can be repaired instead of silently dropped.
  const filteredMissing = useMemo(() => {
    const missing = selected.filter((c) => !columns.includes(c));
    const lower = search.toLowerCase().trim();
    return lower ? missing.filter((c) => c.toLowerCase().includes(lower)) : missing;
  }, [columns, search, selected]);
  const missingLabel = columns.length === 0 ? tr('fieldPendingInference') : tr('fieldNotFound');

  const allFilteredSelected = filtered.length > 0 && filtered.every((c) => selected.includes(c));
  const someFilteredSelected = filtered.some((c) => selected.includes(c));
  const selectAllIndeterminate = someFilteredSelected && !allFilteredSelected;

  const selectAllRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = selectAllIndeterminate;
    }
  }, [selectAllIndeterminate]);

  const isGlass = variant === 'glass';

  function toggleAll() {
    if (filtered.length === 0) return;

    if (allFilteredSelected) {
      const filteredSet = new Set(filtered);
      onChange(selected.filter((c) => !filteredSet.has(c)));
    } else {
      const toAdd = filtered.filter((c) => !selected.includes(c));
      onChange([...selected, ...toAdd]);
    }
  }

  function selectItem(col: string) {
    lockScrollTop();
    if (selectionMode === 'single') {
      onChange([col]);
    } else {
      if (selected.includes(col)) {
        onChange(selected.filter((c) => c !== col));
      } else {
        onChange([...selected, col]);
      }
    }
  }

  return (
    <div
      className={`flex min-h-0 min-w-0 max-w-full flex-1 flex-col overflow-hidden ${
        borderless
          ? ''
          : `rounded-2xl border ${
              isGlass ? 'border-border-subtle bg-surface' : 'border-border-muted bg-surface'
            }`
      } ${className}`}
    >
      <div
        className={`flex min-h-9 min-w-0 max-w-full items-center overflow-hidden px-3 py-1 ${
          searchBordered
            ? 'mb-2 rounded-xl border border-border-muted bg-surface'
            : 'border-b border-border-subtle bg-surface'
        } ${isGlass ? 'gap-1.5' : 'gap-2'}`}
      >
        <Search
          className={`flex-shrink-0 text-text-muted ${isGlass ? 'h-3 w-3' : 'h-3.5 w-3.5'}`}
        />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={tr('searchField')}
          className="h-8 min-w-0 flex-1 bg-transparent text-ui-body text-text-primary outline-none placeholder:text-text-muted"
        />
        {selectionMode === 'multi' && (
          <label
            className={`flex shrink-0 cursor-pointer items-center gap-1 ${
              isGlass
                ? 'text-ui-label text-text-muted hover:text-text-secondary'
                : 'text-ui-label text-text-secondary font-medium'
            }`}
            onMouseDown={(e) => {
              e.preventDefault();
              lockScrollTop();
            }}
          >
            <input
              ref={selectAllRef}
              type="checkbox"
              checked={allFilteredSelected}
              onChange={toggleAll}
              className="h-3.5 w-3.5 rounded border-border-muted accent-accent"
            />
            {tr('selectAll')}
          </label>
        )}
      </div>

      <div
        ref={listRef}
        className={`scrollbar-hover min-w-0 max-w-full space-y-0.5 overflow-x-hidden overflow-y-auto p-1.5 ${isGlass ? '' : 'flex-1 min-h-0'}`}
        style={{ maxHeight }}
      >
        {filteredMissing.map((col) => (
          <label
            key={`missing-${col}`}
            title={missingLabel}
            className={`flex min-h-8 cursor-pointer items-center gap-2 rounded-xl px-2.5 transition-colors hover:bg-surface-hover ${
              isGlass ? 'py-1.5 text-ui-body' : 'py-1 text-ui-body'
            } text-error`}
            onMouseDown={(e) => {
              e.preventDefault();
              lockScrollTop();
            }}
          >
            <input
              type={selectionMode === 'single' ? 'radio' : 'checkbox'}
              name="glass-field-select"
              checked
              onChange={() => selectItem(col)}
              className="h-3.5 w-3.5 flex-shrink-0 accent-accent"
            />
            <span className="flex-1 min-w-0 truncate">{columnLabel?.(col) ?? col}</span>
            <span className="shrink-0 rounded-full bg-error/10 px-2 py-0.5 text-[10px]">
              {missingLabel}
            </span>
          </label>
        ))}
        {filtered.length === 0 && filteredMissing.length === 0 ? (
          <div
            className={`px-3 text-center text-ui-label text-text-muted ${isGlass ? 'py-4' : 'py-8'}`}
          >
            {search ? tr('noMatch') : tr('noFields')}
          </div>
        ) : (
          filtered.map((col) => {
            const checked = selected.includes(col);
            return (
              <label
                key={col}
                className={`flex min-h-8 cursor-pointer items-center gap-2 rounded-xl px-2.5 transition-colors ${
                  isGlass ? 'py-1.5 text-ui-body' : 'py-1 text-ui-body'
                } ${
                  checked
                    ? 'bg-accent-muted font-medium text-accent'
                    : 'text-text-primary hover:bg-surface-hover'
                }`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  lockScrollTop();
                }}
              >
                <input
                  type={selectionMode === 'single' ? 'radio' : 'checkbox'}
                  name="glass-field-select"
                  checked={checked}
                  onChange={() => selectItem(col)}
                  className="h-3.5 w-3.5 flex-shrink-0 accent-accent"
                />
                <DataTypeIcon type={columnTypes?.[col]} />
                <span className="flex-1 min-w-0 truncate">{columnLabel?.(col) ?? col}</span>
                {itemExtras?.(col)}
              </label>
            );
          })
        )}
      </div>
    </div>
  );
});
