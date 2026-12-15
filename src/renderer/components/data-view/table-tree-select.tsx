import { useId, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Check, ChevronDown, Database, Loader2, Search, Table2, X } from 'lucide-react';
import { isRawTableUnavailable } from '../../../shared/contracts';
import { useDropdown } from '../../hooks/useDropdown';
import type { DataGroup, DataResultTable, DataRawSource, DataRawTable } from '../../types';
import { cn } from '../ui';
import { ResultTableTree } from './result-table-tree';
import { RawTableTree } from './raw-table-tree';
import { isMatchingSearchText } from './shared';

const POPOVER_MIN_WIDTH = 340;
const POPOVER_MAX_HEIGHT = 410;
const VIEWPORT_MARGIN = 12;
const TRIGGER_GAP = 6;

export interface TableSelectProps {
  value: string;
  groups: DataGroup[];
  loading?: boolean;
  disabled?: boolean;
  placeholder: string;
  loadingLabel?: string;
  allowClear?: boolean;
  clearLabel?: string;
  fallbackLabel?: string;
  fallbackMuted?: boolean;
  triggerIcon?: ReactNode;
  ariaLabel?: string;
  triggerClassName?: string;
  onValueChange: (tableId: string) => void;
  onOpenChange?: (open: boolean) => void;
}

type Kind = 'raw' | 'result';
export interface RawOptions {
  rawTables: DataRawTable[];
  sources: DataRawSource[];
}
export interface ResultOptions {
  resultTables: DataResultTable[];
  disabledIds?: readonly string[];
}
type Options =
  | ({ mode: 'raw' } & RawOptions)
  | ({ mode: 'result' } & ResultOptions)
  | ({ mode: 'both' } & RawOptions & ResultOptions);

function TableTabs({
  id,
  kind,
  label,
  onChange,
}: {
  id: string;
  kind: Kind;
  label?: string;
  onChange: (kind: Kind) => void;
}) {
  const { t } = useTranslation();
  return (
    <div
      className="mx-3 mb-2.5 flex shrink-0 rounded-full bg-surface-muted p-[3px]"
      role="tablist"
      aria-label={label}
    >
      {(['raw', 'result'] as const).map((key) => {
        const Icon = key === 'raw' ? Database : Table2;
        return (
          <button
            key={key}
            type="button"
            role="tab"
            id={`${id}-${key}`}
            aria-controls={`${id}-panel`}
            aria-selected={kind === key}
            tabIndex={kind === key ? 0 : -1}
            className={cn(
              'flex h-[30px] min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full text-[13px] font-medium focus-visible:ring-2 focus-visible:ring-accent',
              kind === key
                ? 'bg-surface text-accent shadow-sm'
                : 'text-text-secondary hover:text-text-primary'
            )}
            onClick={() => onChange(key)}
            onKeyDown={(e) => {
              if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
              e.preventDefault();
              e.stopPropagation();
              const next =
                e.key === 'Home'
                  ? 'raw'
                  : e.key === 'End'
                    ? 'result'
                    : key === 'result'
                      ? 'raw'
                      : 'result';
              onChange(next);
              document.getElementById(`${id}-${next}`)?.focus();
            }}
          >
            <Icon size={15} />
            {t(key === 'raw' ? 'data.tabs.rawTables' : 'data.tabs.resultTables')}
          </button>
        );
      })}
    </div>
  );
}

/** Single-kind fields return a plain table ID. Combined fields retain the binding's kind/id. */
export function TableTreeSelect(props: TableSelectProps & Options) {
  const {
    value,
    mode,
    loading = false,
    disabled = false,
    placeholder,
    loadingLabel,
    allowClear = false,
    clearLabel,
    fallbackLabel,
    fallbackMuted = false,
    triggerIcon,
    ariaLabel,
    triggerClassName,
    onValueChange,
    onOpenChange,
  } = props;
  const id = useId();
  const combined = mode === 'both';
  const [tab, setTab] = useState<Kind>('raw');
  const kind = combined ? tab : mode;
  const selectedId = combined
    ? value.startsWith(`${kind}/`)
      ? value.slice(kind.length + 1)
      : ''
    : value;
  const { t } = useTranslation();
  const dropdown = useDropdown<HTMLButtonElement>();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [queries, setQueries] = useState({ raw: '', result: '' });
  const query = queries[kind];
  const searchLabel = t(
    kind === 'raw' ? 'data.rawTables.searchPlaceholder' : 'data.resultTables.searchPlaceholder'
  );
  const setQuery = (text: string) => setQueries((prev) => ({ ...prev, [kind]: text }));

  useEffect(() => {
    onOpenChange?.(dropdown.open);
  }, [dropdown.open, onOpenChange]);

  useEffect(() => {
    if (disabled && dropdown.open) dropdown.close();
  }, [disabled, dropdown]);

  useEffect(() => {
    if (!dropdown.open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      dropdown.close();
      dropdown.triggerRef.current?.focus();
    };
    document.addEventListener('keydown', handleKeyDown, true);
    return () => document.removeEventListener('keydown', handleKeyDown, true);
  }, [dropdown]);

  useEffect(() => {
    if (!dropdown.open) return;
    const timer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [dropdown.open]);

  const selectedTable =
    mode === 'result'
      ? props.resultTables.find((row) => row.id === value)
      : mode === 'raw'
        ? props.rawTables.find((row) => row.id === value)
        : (props.rawTables.find((row) => `raw/${row.id}` === value) ??
          props.resultTables.find((row) => `result/${row.id}` === value));
  const updatePosition = () => {
    const rect = dropdown.triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const viewportWidth = window.innerWidth || 1024;
    const viewportHeight = window.innerHeight || 768;
    const width = Math.min(
      Math.max(rect.width, POPOVER_MIN_WIDTH),
      viewportWidth - 2 * VIEWPORT_MARGIN
    );
    const maxLeft = viewportWidth - width - VIEWPORT_MARGIN;
    const left = Math.min(Math.max(VIEWPORT_MARGIN, rect.left), maxLeft);
    const spaceBelow = viewportHeight - rect.bottom - VIEWPORT_MARGIN;
    const spaceAbove = rect.top - VIEWPORT_MARGIN;
    const preferDown = spaceBelow >= POPOVER_MAX_HEIGHT + TRIGGER_GAP || spaceBelow >= spaceAbove;
    const maxHeight = Math.min(
      POPOVER_MAX_HEIGHT,
      Math.max(0, (preferDown ? spaceBelow : spaceAbove) - TRIGGER_GAP)
    );
    dropdown.setMaxHeight(maxHeight);
    dropdown.setPosition({
      left,
      top: preferDown ? rect.bottom + TRIGGER_GAP : undefined,
      bottom: preferDown ? undefined : viewportHeight - rect.top + TRIGGER_GAP,
      width,
    });
  };

  const toggleOpen = () => {
    if (disabled || loading) return;
    if (dropdown.open) {
      dropdown.close();
      return;
    }
    setQueries({ raw: '', result: '' });
    if (combined)
      setTab(
        value.startsWith('result/') ||
          (!value && !props.rawTables.length && props.resultTables.length)
          ? 'result'
          : 'raw'
      );
    updatePosition();
    dropdown.setOpen(true);
  };

  const displayLabel = loading
    ? (loadingLabel ?? placeholder)
    : selectedTable
      ? selectedTable.name
      : (fallbackLabel ?? (value || placeholder));

  return (
    <>
      <button
        ref={dropdown.triggerRef}
        type="button"
        role="combobox"
        aria-expanded={dropdown.open}
        aria-haspopup={combined ? 'dialog' : 'tree'}
        aria-controls={dropdown.open ? id : undefined}
        aria-label={ariaLabel}
        disabled={disabled || loading}
        data-testid={`${mode}-table-tree-select-trigger`}
        onClick={toggleOpen}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && !dropdown.open) {
            event.preventDefault();
            toggleOpen();
          }
        }}
        className={cn(
          'flex w-full min-w-0 rounded-xl focus-visible:ring-2 focus-visible:ring-accent items-center justify-between gap-2 text-left text-[13px] outline-none transition-colors',
          dropdown.open && 'bg-surface-hover',
          (selectedTable || value) && !fallbackMuted ? 'text-text-primary' : 'text-text-muted',
          triggerClassName
        )}
      >
        {triggerIcon}
        <span className="min-w-0 flex-1 truncate">{displayLabel}</span>
        {loading ? (
          <Loader2 className="h-3.5 w-3.5 flex-shrink-0 animate-spin text-text-muted" />
        ) : (
          <ChevronDown
            className={cn(
              'h-3.5 w-3.5 flex-shrink-0 text-text-muted transition-transform',
              dropdown.open && 'rotate-180'
            )}
          />
        )}
      </button>

      {dropdown.open &&
        dropdown.position &&
        createPortal(
          <div
            ref={dropdown.dropdownRef}
            id={id}
            role={combined ? 'dialog' : undefined}
            aria-label={ariaLabel}
            data-testid={`${mode}-table-tree-select-popover`}
            style={{
              left: dropdown.position.left,
              top: dropdown.position.top,
              bottom: dropdown.position.bottom,
              width: dropdown.position.width,
              maxHeight: dropdown.maxHeight,
            }}
            className="fixed z-[10000] flex flex-col overflow-hidden rounded-[16px] border border-border bg-surface pb-2 pt-3 text-text-primary shadow-elevated"
          >
            {combined && <TableTabs id={id} kind={kind} label={ariaLabel} onChange={setTab} />}
            <div
              role={combined ? 'tabpanel' : undefined}
              id={`${id}-panel`}
              aria-labelledby={combined ? `${id}-${kind}` : undefined}
              className="flex min-h-0 flex-col"
            >
              <div className="relative mx-3 mb-2 flex flex-shrink-0 items-center rounded-full bg-surface-muted focus-within:ring-1 focus-within:ring-accent/40">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" />
                <input
                  ref={searchInputRef}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={searchLabel}
                  aria-label={searchLabel}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      dropdown.dropdownRef.current
                        ?.querySelector<HTMLElement>('[role=treeitem][tabindex="0"]')
                        ?.focus();
                    }
                  }}
                  data-testid={`${mode}-table-tree-select-search`}
                  className="h-[34px] w-full rounded-full border-0 bg-transparent pl-8 pr-8 text-[13px] text-text-primary outline-none placeholder:text-text-muted"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('');
                      searchInputRef.current?.focus();
                    }}
                    aria-label={t('common.clear')}
                    className="absolute right-2 inline-flex h-5 w-5 items-center justify-center text-text-muted hover:text-text-primary"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div
                key={`${kind}-${query.trim() ? 'filtered' : 'all'}`}
                className="min-h-0 overflow-y-auto overscroll-contain px-2"
                data-testid={`${mode}-table-tree-select-list`}
              >
                {allowClear && !query.trim() && (
                  <button
                    type="button"
                    role="option"
                    aria-selected={!value}
                    data-testid={`${mode}-table-tree-select-clear`}
                    onClick={() => {
                      onValueChange('');
                      dropdown.close();
                      dropdown.triggerRef.current?.focus();
                    }}
                    className={cn(
                      'flex h-8 w-full items-center justify-between gap-2 rounded-[10px] px-3 text-left text-[13px] transition-colors',
                      !value
                        ? 'bg-[var(--jade-selected-row)] text-accent'
                        : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary'
                    )}
                  >
                    <span className="truncate">{clearLabel ?? placeholder}</span>
                    {!value && <Check className="h-3.5 w-3.5 flex-shrink-0 text-accent" />}
                  </button>
                )}
                <TableChoices
                  options={props}
                  kind={kind}
                  query={query.trim()}
                  value={selectedId}
                  onPick={(tableId) => {
                    onValueChange(combined ? `${kind}/${tableId}` : tableId);
                    dropdown.close();
                    dropdown.triggerRef.current?.focus();
                  }}
                />
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}

function TableChoices({
  options,
  kind,
  query,
  value,
  onPick,
}: {
  options: Options & TableSelectProps;
  kind: Kind;
  query: string;
  value: string;
  onPick: (id: string) => void;
}) {
  const { t } = useTranslation();
  const groups = useMemo(
    () => options.groups.filter((g) => g.scope === kind),
    [options.groups, kind]
  );
  const names = useMemo(() => new Map(groups.map((g) => [g.id, g.name])), [groups]);
  const matches = (table: DataRawTable | DataResultTable) =>
    !query ||
    isMatchingSearchText(table.name, query) ||
    isMatchingSearchText(names.get(table.groupId ?? '') ?? '', query);
  const shared = {
    groups,
    variant: 'picker' as const,
    selectionMode: 'single' as const,
    selectedIds: value ? [value] : [],
  };
  if (kind === 'raw' && options.mode !== 'result') {
    const sources = new Map(options.sources.map((s) => [s.id, s.name]));
    const rows = !query
      ? options.rawTables
      : options.rawTables.filter(
          (row) =>
            matches(row) || isMatchingSearchText(sources.get(row.sourceId ?? '') ?? '', query)
        );
    if (rows.length)
      return (
        <RawTableTree
          {...shared}
          sources={options.sources}
          rawTables={rows}
          onSelectedIdsChange={([id]) => {
            const row = rows.find((item) => item.id === id);
            if (row && !isRawTableUnavailable(row)) onPick(id);
          }}
        />
      );
  } else if (kind === 'result' && options.mode !== 'raw') {
    const rows = query ? options.resultTables.filter(matches) : options.resultTables;
    if (rows.length)
      return (
        <ResultTableTree
          {...shared}
          resultTables={rows}
          disabledIds={options.disabledIds}
          onSelectedIdsChange={([id]) => {
            if (id && !options.disabledIds?.includes(id)) onPick(id);
          }}
        />
      );
  }
  return (
    <div className="flex flex-col items-center justify-center gap-1.5 px-4 py-8 text-center text-text-muted">
      <Table2 size={20} />
      <p className="text-[13px]">
        {query
          ? t('cloudDatasource.ds.pickerEmptySearch')
          : t(kind === 'raw' ? 'data.rawTables.empty' : 'data.resultTables.empty')}
      </p>
    </div>
  );
}
