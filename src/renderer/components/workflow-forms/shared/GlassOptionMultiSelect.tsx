import { useCallback, useEffect, useMemo, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, CircleX } from 'lucide-react';
import { computeDropdownPlacement, useDropdown } from '../../../hooks/useDropdown';
import { useFormTranslation } from '../../../hooks/useFormTranslation';
import { computeDropdownWidth, measureMaxTextWidth } from './dropdownWidth';
import { GlassFieldMultiSelect, type SelectionMode } from './GlassFieldMultiSelect';
import { GlassOverflowTagList } from './GlassOverflowTagList';
import { GlassValueChip } from './GlassValueChip';

interface GlassOptionMultiSelectProps {
  options: string[];
  selected: string[];
  onChange: (selected: string[]) => void;
  /** Per-value remove override; defaults to dropping the value via onChange. */
  onRemove?: (item: string) => void;
  /** Renders the clear-all button when provided. */
  onClear?: () => void;
  /** Type badge per option (field type names); rendered by the option list. */
  optionTypes?: Record<string, string>;
  placeholder?: string;
  disabled?: boolean;
  maxHeight?: string;
  /** Chip row behavior: collapse into a "+N" badge (compact field rows) or
   *  scroll horizontally inline. */
  overflow?: 'collapse' | 'scroll';
  /** Controlled open state — pass `open` + `onToggle` together; omit both for
   *  the self-managed dropdown. */
  open?: boolean;
  onToggle?: () => void;
  /** `portal` mounts the list on document.body (escapes overflow containers);
   *  `inline` expands below the trigger inside the layout flow. */
  dropdown?: 'portal' | 'inline';
  selectionMode?: SelectionMode;
  variant?: 'flat' | 'glass';
  itemExtras?: (option: string) => ReactNode;
  optionLabel?: (option: string) => string;
  className?: string;
}

/**
 * The single multi-select control — generic counterpart of
 * GlassOptionSingleSelect: bordered h-8 trigger (optional clear-all,
 * GlassValueChip row, segmented chevron) plus an option list rendered either
 * as a floating portal panel or inline below the trigger.
 */
export function GlassOptionMultiSelect({
  options,
  selected,
  onChange,
  onRemove,
  onClear,
  optionTypes,
  placeholder,
  disabled = false,
  maxHeight = '220px',
  overflow = 'collapse',
  open,
  onToggle,
  dropdown = 'portal',
  selectionMode,
  variant,
  itemExtras,
  optionLabel,
  className = '',
}: GlassOptionMultiSelectProps) {
  const tr = useFormTranslation('fieldPicker');
  const internal = useDropdown<HTMLDivElement>();
  const isControlled = open !== undefined;
  const isOpen = !disabled && (open ?? internal.open);

  const updatePosition = useCallback(() => {
    const rect = internal.triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const contentWidth = measureMaxTextWidth(options);
    const dropdownWidth = computeDropdownWidth(rect.width, contentWidth);
    const placement = computeDropdownPlacement(rect);
    internal.setMaxHeight(placement.maxHeight);
    internal.setPosition({
      left: rect.left,
      top: placement.top,
      bottom: placement.bottom,
      width: rect.width,
      ...dropdownWidth,
    });
  }, [options, internal]);

  const toggle = useCallback(() => {
    if (disabled) return;
    if (isControlled) {
      onToggle?.();
      return;
    }
    if (isOpen) {
      internal.close();
    } else {
      updatePosition();
      internal.setOpen(true);
    }
  }, [disabled, isControlled, isOpen, onToggle, internal, updatePosition]);

  useEffect(() => {
    if (disabled && internal.open && !isControlled) internal.close();
  }, [disabled, isControlled, internal]);

  const removeItem = useCallback(
    (item: string) => {
      if (onRemove) {
        onRemove(item);
      } else {
        onChange(selected.filter((value) => value !== item));
      }
    },
    [onRemove, onChange, selected]
  );

  // Configured values absent from the option list stay visible as flagged
  // chips — "pending inference" when no options resolved yet, otherwise
  // "not found" so stale config can be repaired instead of silently dropped.
  const missingValues = useMemo(
    () => new Set(selected.filter((value) => !options.includes(value))),
    [options, selected]
  );
  const missingTitle = options.length === 0 ? tr('fieldPendingInference') : tr('fieldNotFound');

  const list = (
    <GlassFieldMultiSelect
      columns={options}
      selected={selected}
      onChange={onChange}
      columnTypes={optionTypes}
      maxHeight={maxHeight}
      selectionMode={selectionMode}
      variant={variant}
      borderless={dropdown === 'portal'}
      itemExtras={itemExtras}
      columnLabel={optionLabel}
      className={dropdown === 'inline' ? '-mt-px rounded-t-none' : ''}
    />
  );

  return (
    <div className="grid min-w-0 gap-0">
      <div
        ref={internal.triggerRef}
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled}
        aria-expanded={isOpen}
        onMouseDown={(event) => {
          if (event.button !== 0) return;
          if (disabled) return;
          if ((event.target as HTMLElement).closest('button')) return;
          event.preventDefault();
          toggle();
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'ArrowDown') return;
          if ((event.target as HTMLElement).closest('button')) return;
          event.preventDefault();
          toggle();
        }}
        className={`group relative flex h-8 min-h-8 w-full min-w-0 items-center overflow-hidden rounded-md border border-border-muted bg-surface pl-[5px] text-ui-body outline-none transition-colors focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/30 ${
          isOpen && dropdown === 'inline' ? 'rounded-b-none' : ''
        } ${
          disabled ? 'cursor-not-allowed opacity-40' : 'cursor-pointer hover:bg-surface-hover'
        } ${className}`}
      >
        {overflow === 'scroll' ? (
          <div className="scrollbar-hover flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto">
            {selected.length === 0 && placeholder && (
              <span className="flex-shrink-0 whitespace-nowrap text-ui-label italic text-text-muted">
                {placeholder}
              </span>
            )}
            {selected.map((item, index) => (
              <GlassValueChip
                key={`${item}-${index}`}
                label={item}
                missing={missingValues.has(item)}
                missingTitle={missingTitle}
                disabled={disabled}
                onRemove={() => removeItem(item)}
                removeAriaLabel={tr('removeField')}
              />
            ))}
          </div>
        ) : (
          <GlassOverflowTagList
            values={selected}
            onRemove={(index) => removeItem(selected[index])}
            disabled={disabled}
            placeholder={placeholder}
            missing={missingValues}
            missingTitle={missingTitle}
          />
        )}

        {onClear && selected.length > 0 && (
          <button
            type="button"
            disabled={disabled}
            onClick={onClear}
            className="invisible inline-flex h-8 w-6 flex-shrink-0 items-center justify-center self-center rounded text-text-muted outline-none transition-colors hover:bg-error/10 hover:text-error focus-visible:ring-2 focus-visible:ring-accent/30 group-hover:visible"
            title={tr('clearAll')}
            aria-label={tr('clearAll')}
          >
            <CircleX className="h-3.5 w-3.5" />
          </button>
        )}

        <button
          type="button"
          disabled={disabled}
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => {
            event.stopPropagation();
            toggle();
          }}
          className="flex h-7 w-7 flex-shrink-0 items-center justify-center self-center rounded-full text-text-muted outline-none transition-colors hover:bg-surface-hover hover:text-text-primary focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/30"
          aria-label={tr('selectField')}
        >
          <ChevronDown
            className={`h-3.5 w-3.5 transition-transform ${isOpen ? 'rotate-180' : ''}`}
          />
        </button>
      </div>

      {dropdown === 'inline' && isOpen && <div ref={internal.dropdownRef}>{list}</div>}

      {dropdown === 'portal' &&
        isOpen &&
        internal.position &&
        createPortal(
          <div
            ref={internal.dropdownRef}
            onKeyDown={(event) => {
              if (event.key !== 'Escape') return;
              event.preventDefault();
              if (isControlled) {
                onToggle?.();
              } else {
                internal.close();
              }
            }}
            style={{
              left: internal.position.left,
              top: internal.position.top ?? undefined,
              bottom: internal.position.bottom ?? undefined,
              width: internal.position.width,
              minWidth: internal.position.minWidth,
              maxWidth: internal.position.maxWidth,
              maxHeight: internal.maxHeight,
            }}
            className="operator-ui fixed z-[10000] overflow-hidden rounded-2xl border border-border bg-surface shadow-elevated"
          >
            {list}
          </div>,
          document.body
        )}
    </div>
  );
}
