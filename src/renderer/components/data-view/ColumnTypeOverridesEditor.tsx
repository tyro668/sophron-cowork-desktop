import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Eye, Plus, RefreshCw, Trash2, X } from 'lucide-react';
import {
  DATA_FIELD_TYPES,
  type DataColumnTypeInfo,
  type DataFieldType,
} from '../../../shared/data-field-types';
import { useDataFieldTypeLabel } from '../../hooks/useDataFieldTypeLabel';
import type { DataRawTableColumnTypeOverride } from '../../types';
import { GlassSelect } from '../GlassSelect';
import { Button } from '../ui/button';
import { Dialog } from '../ui/dialog';
import { pillAccentClass, roundIconButtonClass } from '../ui/pill-styles';
import { RawTableCheckbox } from './shared';

export function RawTableConfigRow({
  label,
  children,
  align = 'center',
}: {
  label: ReactNode;
  children: ReactNode;
  align?: 'start' | 'center';
}) {
  return (
    <div className="ui-form-row">
      <div className={`ui-form-label ${align === 'start' ? 'items-start pt-2.5' : 'items-center'}`}>
        {label}
      </div>
      <div className="ui-form-value">{children}</div>
    </div>
  );
}

export function ColumnTypeOverridesEditor({
  overrides,
  onChange,
  disabled,
  loadColumns,
}: {
  overrides: DataRawTableColumnTypeOverride[];
  onChange: (next: DataRawTableColumnTypeOverride[] | undefined) => void;
  disabled?: boolean;
  loadColumns: () => Promise<DataColumnTypeInfo[]>;
}) {
  const { t, i18n } = useTranslation();
  const dataTypeLabel = useDataFieldTypeLabel();
  const [fileColumns, setFileColumns] = useState<DataColumnTypeInfo[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerLoading, setPickerLoading] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const barRef = useRef<HTMLDivElement>(null);
  const statusRef = useRef<HTMLSpanElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  const fullNeededWidthRef = useRef(0);
  const [iconOnly, setIconOnly] = useState(false);
  const statusText =
    overrides.length > 0
      ? t('data.rawTables.editor.columnTypesCount', { count: overrides.length })
      : t('data.rawTables.editor.columnTypesAuto');
  const pickLabel = t('data.rawTables.editor.pickColumnsFromFile');
  const addLabel = t('data.rawTables.editor.addColumnType');

  // Re-measure full-label width when copy changes so narrow sidebars switch cleanly to icon-only.
  useLayoutEffect(() => {
    fullNeededWidthRef.current = 0;
    setIconOnly(false);
  }, [statusText, pickLabel, addLabel, i18n.language]);

  useLayoutEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const syncLayout = () => {
      const available = bar.clientWidth;
      if (available <= 0) return;
      const status = statusRef.current;
      const actions = actionsRef.current;
      if (!status || !actions) return;
      if (!iconOnly) {
        const needed = Math.ceil(status.scrollWidth + actions.scrollWidth + 6);
        fullNeededWidthRef.current = needed;
        if (needed > available) {
          setIconOnly(true);
        }
      } else if (fullNeededWidthRef.current > 0 && available >= fullNeededWidthRef.current + 4) {
        setIconOnly(false);
      }
    };
    syncLayout();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(syncLayout);
    observer.observe(bar);
    return () => observer.disconnect();
  }, [iconOnly, statusText, pickLabel, addLabel]);
  const configuredNames = useMemo(
    () => new Set(overrides.map((entry) => entry.name.trim()).filter(Boolean)),
    [overrides]
  );
  const setOverride = (index: number, patch: Partial<DataRawTableColumnTypeOverride>) => {
    onChange(overrides.map((entry, i) => (i === index ? { ...entry, ...patch } : entry)));
  };
  const openPicker = async () => {
    setPicked(new Set());
    setPickerOpen(true);
    setPickerLoading(true);
    try {
      const columns = await loadColumns();
      setFileColumns(columns);
    } finally {
      setPickerLoading(false);
    }
  };
  const selectableColumns = fileColumns.filter((column) => !configuredNames.has(column.name));
  const confirmPicked = () => {
    const additions = fileColumns
      .filter((column) => picked.has(column.name) && !configuredNames.has(column.name))
      .map((column) => ({ name: column.name, type: column.type }));
    if (additions.length > 0) {
      onChange([...overrides, ...additions]);
    }
    setPickerOpen(false);
  };
  return (
    <div className="flex flex-1 flex-col gap-2" data-testid="column-type-overrides">
      {overrides.map((entry, index) => (
        <div key={index} className="grid grid-cols-[minmax(0,1fr)_9rem_32px] items-center gap-2">
          <input
            type="text"
            value={entry.name}
            placeholder={t('data.rawTables.editor.columnTypeNamePlaceholder')}
            disabled={disabled}
            onChange={(event) => setOverride(index, { name: event.target.value })}
            className="h-9 w-full rounded-xl border border-border-muted bg-surface px-3 text-[13px] text-text-primary outline-none placeholder:text-text-muted hover:border-border focus:border-accent focus:ring-2 focus:ring-accent/20 disabled:cursor-not-allowed disabled:opacity-60"
          />
          <GlassSelect
            value={entry.type}
            onValueChange={(value) => setOverride(index, { type: value as DataFieldType })}
            options={DATA_FIELD_TYPES.map((type) => ({
              value: type,
              label: dataTypeLabel(type),
            }))}
            disabled={disabled}
            triggerClassName="h-9 w-full justify-between rounded-xl border border-border-muted bg-surface px-3 text-text-primary hover:border-border hover:bg-surface-hover disabled:opacity-60"
            contentClassName="w-[var(--radix-select-trigger-width)]"
          />
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              const next = overrides.filter((_, i) => i !== index);
              onChange(next.length > 0 ? next : undefined);
            }}
            aria-label={t('data.rawTables.editor.removeColumnType')}
            title={t('data.rawTables.editor.removeColumnType')}
            className={`${roundIconButtonClass} h-8 w-8 hover:bg-error/10 hover:text-error`}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
      <div
        ref={barRef}
        className="dw-col-type-bar"
        data-testid="column-type-actions-bar"
        data-icon-only={iconOnly ? 'true' : 'false'}
      >
        <span ref={statusRef} className="ui-flush-text dw-col-type-status" title={statusText}>
          {statusText}
        </span>
        <div ref={actionsRef} className="dw-col-type-actions">
          <button
            type="button"
            disabled={disabled}
            onClick={() => void openPicker()}
            title={pickLabel}
            aria-label={pickLabel}
            className={`${pillAccentClass} dw-col-type-btn flex-shrink-0`}
          >
            <Eye className="h-3.5 w-3.5 shrink-0" />
            <span className="dw-col-type-btn-label">{pickLabel}</span>
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange([...overrides, { name: '', type: 'text' }])}
            title={addLabel}
            aria-label={addLabel}
            className={`${pillAccentClass} dw-col-type-btn flex-shrink-0`}
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span className="dw-col-type-btn-label">{addLabel}</span>
          </button>
        </div>
      </div>
      <Dialog
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        ariaLabel={t('data.rawTables.editor.pickColumnsTitle')}
        className="w-full max-w-md p-5"
      >
        <div className="mb-3 flex items-center justify-between">
          <div className="text-[14px] font-semibold text-text-primary">
            {t('data.rawTables.editor.pickColumnsTitle')}
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setPickerOpen(false)}
            className="text-text-muted hover:bg-accent-muted hover:text-accent"
            title={t('common.close')}
            aria-label={t('common.close')}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
        <div className="max-h-72 overflow-y-auto">
          {pickerLoading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-[12px] text-text-muted">
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              {t('data.rawTables.editor.columnsLoading')}
            </div>
          ) : fileColumns.length === 0 ? (
            <div className="py-10 text-center text-[12px] text-text-muted">
              {t('data.rawTables.editor.columnsEmpty')}
            </div>
          ) : (
            <div className="grid gap-0.5">
              {fileColumns.map((column) => {
                const isConfigured = configuredNames.has(column.name);
                const isPicked = picked.has(column.name);
                return (
                  <label
                    key={column.name}
                    className={`flex h-8 items-center gap-2 rounded-md px-2 text-[13px] ${
                      isConfigured
                        ? 'cursor-not-allowed text-text-muted/60'
                        : 'cursor-pointer text-text-primary hover:bg-surface-hover'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isConfigured || isPicked}
                      disabled={isConfigured}
                      onChange={(event) => {
                        setPicked((current) => {
                          const next = new Set(current);
                          if (event.target.checked) {
                            next.add(column.name);
                          } else {
                            next.delete(column.name);
                          }
                          return next;
                        });
                      }}
                      className="h-4 w-4 rounded border-border-muted text-accent focus:ring-accent/20 disabled:cursor-not-allowed disabled:opacity-50"
                    />
                    <span className="min-w-0 flex-1 truncate font-medium">{column.name}</span>
                    <span className="flex-shrink-0 text-[11px] text-text-muted">
                      {isConfigured
                        ? t('data.rawTables.editor.columnTypeAdded')
                        : dataTypeLabel(column.type)}
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </div>
        <div className="mt-4 flex items-center justify-between">
          <RawTableCheckbox
            checked={
              selectableColumns.length > 0 && selectableColumns.every((c) => picked.has(c.name))
            }
            disabled={pickerLoading || selectableColumns.length === 0}
            label={t('common.selectAll')}
            onChange={(checked) =>
              setPicked(checked ? new Set(selectableColumns.map((c) => c.name)) : new Set())
            }
          />
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => setPickerOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={picked.size === 0}
              onClick={confirmPicked}
            >
              {t('data.rawTables.editor.confirmAddColumns', { count: picked.size })}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
