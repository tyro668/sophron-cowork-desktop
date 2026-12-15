/**
 * Hierarchical picker tree used by RawTableTree / ResultTableTree in `variant="picker"`.
 * Groups (and raw-source file nodes) are expandable parents; only table leaves are
 * independently selectable.
 * - `selectionMode="multi"`: shows tri-state parent checkboxes and leaf checkboxes.
 * - `selectionMode="single"`: hides checkboxes, highlights the active leaf with a trailing check.
 */
import { useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Check, ChevronRight } from 'lucide-react';
import { cn } from '../ui';
import { PickerCheck } from './picker-check';

export type TablePickerNodeKind = 'group' | 'source' | 'table';

export interface TablePickerTreeNode {
  id: string;
  kind: TablePickerNodeKind;
  name: string;
  icon: ReactNode;
  disabled?: boolean;
  referenced?: boolean;
  referencedLabel?: string;
  /** Table id for leaf nodes (selection keys). */
  tableId?: string;
  children?: TablePickerTreeNode[];
}

export function TablePickerTree({
  nodes,
  selectedIds,
  onSelectedIdsChange,
  selectionMode = 'multi',
  leafTestId,
  sourceTestId,
  groupTestId = 'table-picker-tree-group',
  referencedLabel,
}: {
  nodes: TablePickerTreeNode[];
  selectedIds: readonly string[];
  onSelectedIdsChange?: (ids: string[]) => void;
  selectionMode?: 'single' | 'multi';
  leafTestId: string;
  sourceTestId?: string;
  groupTestId?: string;
  referencedLabel: string;
}) {
  const isSingle = selectionMode === 'single';
  const selected = useMemo(
    () => new Set(isSingle ? selectedIds.slice(0, 1) : selectedIds),
    [isSingle, selectedIds]
  );
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [focusedId, setFocusedId] = useState<string | null>(null);

  const visible = useMemo(() => flattenVisible(nodes, collapsed), [nodes, collapsed]);

  const tabStop = visible.some((row) => row.node.id === focusedId)
    ? focusedId
    : visible[0]?.node.id;
  const toggleCollapsed = (id: string) => {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const applyTableIds = (ids: string[], mode: 'select' | 'clear' | 'toggle') => {
    if (!onSelectedIdsChange || ids.length === 0) return;
    if (isSingle) {
      onSelectedIdsChange([ids[0]]);
      return;
    }
    const next = new Set(selected);
    if (mode === 'clear') {
      for (const id of ids) next.delete(id);
    } else if (mode === 'select') {
      for (const id of ids) next.add(id);
    } else {
      const allOn = ids.every((id) => next.has(id));
      for (const id of ids) {
        if (allOn) next.delete(id);
        else next.add(id);
      }
    }
    onSelectedIdsChange([...next]);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>, node: FlatPickerNode) => {
    const index = visible.findIndex((item) => item.node.id === node.node.id);
    if (index < 0) return;
    const focusRow = (id: string) => {
      const target = visible.findIndex((row) => row.node.id === id);
      const row = event.currentTarget.parentElement?.children[target];
      if (row instanceof HTMLElement) row.focus();
    };
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      const next = visible[Math.min(visible.length - 1, index + 1)];
      if (next) focusRow(next.node.id);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      const next = visible[Math.max(0, index - 1)];
      if (next) focusRow(next.node.id);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      if (hasChildren(node.node) && collapsed.has(node.node.id)) toggleCollapsed(node.node.id);
      else if (hasChildren(node.node) && visible[index + 1]) focusRow(visible[index + 1].node.id);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      if (hasChildren(node.node) && !collapsed.has(node.node.id)) toggleCollapsed(node.node.id);
      else if (node.parentId) focusRow(node.parentId);
    } else if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      if (node.node.kind === 'table' && node.node.tableId && !node.node.disabled) {
        applyTableIds([node.node.tableId], 'toggle');
      } else if (isSingle) {
        if (hasChildren(node.node)) toggleCollapsed(node.node.id);
      } else {
        const selectable = selectableChildIds(node.node);
        if (selectable.length > 0) {
          const allOn = selectable.every((id) => selected.has(id));
          applyTableIds(selectable, allOn ? 'clear' : 'select');
        }
      }
    }
  };

  return (
    <div
      role="tree"
      aria-multiselectable={isSingle ? 'false' : 'true'}
      className="jade-picker-tree flex flex-col gap-0.5 py-px"
    >
      {visible.map((item) => {
        const { node, level } = item;
        const childful = hasChildren(node);
        const expanded = childful && !collapsed.has(node.id);
        const selectable = selectableChildIds(node);
        const selectedCount = selectable.filter((id) => selected.has(id)).length;
        const isLeaf = node.kind === 'table';
        const isSelected = Boolean(isLeaf && node.tableId && selected.has(node.tableId));
        const isIndeterminate = !isLeaf && selectedCount > 0 && selectedCount < selectable.length;
        const isChecked = isLeaf
          ? isSelected
          : selectable.length > 0 && selectedCount === selectable.length;
        const checkDisabled = isLeaf ? Boolean(node.disabled) : selectable.length === 0;
        const testId = isLeaf ? leafTestId : node.kind === 'source' ? sourceTestId : groupTestId;
        return (
          <div
            key={node.id}
            role="treeitem"
            aria-expanded={childful ? expanded : undefined}
            aria-selected={isLeaf ? isSelected : undefined}
            aria-disabled={node.disabled ? true : undefined}
            aria-level={level + 1}
            data-testid={testId}
            data-table-id={node.tableId}
            tabIndex={tabStop === node.id ? 0 : -1}
            className={cn(
              'relative flex h-8 cursor-pointer items-center gap-2 rounded-[10px] pr-3 text-[13px] outline-none transition-colors focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent',
              isSelected && !node.disabled && 'bg-[var(--jade-selected-row)]',
              !isSelected && !node.disabled && 'hover:bg-surface-hover',
              node.disabled && 'cursor-not-allowed'
            )}
            style={{ paddingLeft: 12 + level * 22 }}
            onClick={() => {
              setFocusedId(node.id);
              if (childful) toggleCollapsed(node.id);
              else if (isLeaf && node.tableId && !node.disabled) {
                applyTableIds([node.tableId], 'toggle');
              }
            }}
            onKeyDown={(event) => onKeyDown(event, item)}
            onFocus={() => setFocusedId(node.id)}
          >
            <span
              className="flex h-4 w-4 flex-shrink-0 items-center justify-center text-text-muted"
              onClick={(event) => {
                if (!childful) return;
                event.stopPropagation();
                setFocusedId(node.id);
                toggleCollapsed(node.id);
              }}
            >
              {childful ? (
                <ChevronRight
                  className={cn('h-4 w-4 transition-transform', expanded && 'rotate-90')}
                />
              ) : null}
            </span>
            {!isSingle && (
              <PickerCheck
                checked={isChecked}
                indeterminate={isIndeterminate}
                disabled={checkDisabled}
                label={node.name}
                onChange={() => {
                  setFocusedId(node.id);
                  if (isLeaf && node.tableId && !node.disabled) {
                    applyTableIds([node.tableId], 'toggle');
                    return;
                  }
                  if (selectable.length === 0) return;
                  applyTableIds(selectable, isChecked ? 'clear' : 'select');
                }}
              />
            )}
            <span
              className={cn(
                'flex flex-shrink-0 items-center justify-center',
                isSingle && !node.disabled && 'jade-row-label',
                node.kind !== 'table' || (isSelected && !node.disabled)
                  ? 'text-accent'
                  : 'text-text-secondary',
                node.disabled && 'opacity-50'
              )}
            >
              {node.icon}
            </span>
            <div
              title={node.name}
              className={cn(
                'min-w-0 flex-1 truncate',
                node.disabled
                  ? 'text-text-muted'
                  : isSingle && isSelected
                    ? 'text-accent'
                    : 'text-text-primary',
                node.kind === 'group' ? 'font-medium' : 'font-normal'
              )}
            >
              {node.name}
            </div>
            {node.referenced && (
              <span className="flex-shrink-0 rounded-full border border-border-subtle bg-surface-muted px-1.5 py-0.5 text-[11px] font-medium text-text-secondary">
                {node.referencedLabel ?? referencedLabel}
              </span>
            )}
            {isSingle && isLeaf && isSelected && !node.disabled && (
              <Check
                className="h-3.5 w-3.5 flex-shrink-0 text-accent"
                data-testid="table-picker-single-check"
                aria-hidden
              />
            )}
            {childful && (
              <span className="inline-flex h-5 min-w-7 flex-shrink-0 items-center justify-center rounded-full bg-surface-muted px-1.5 text-[11px] font-medium tabular-nums text-text-secondary">
                {countLeaves(node)}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

type FlatPickerNode = {
  node: TablePickerTreeNode;
  level: number;
  parentId: string | null;
};

function hasChildren(node: TablePickerTreeNode): boolean {
  return (node.children?.length ?? 0) > 0;
}

function flattenVisible(
  nodes: TablePickerTreeNode[],
  collapsed: ReadonlySet<string>,
  level = 0,
  parentId: string | null = null
): FlatPickerNode[] {
  const rows: FlatPickerNode[] = [];
  nodes.forEach((node) => {
    rows.push({ node, level, parentId });
    if (hasChildren(node) && !collapsed.has(node.id)) {
      rows.push(...flattenVisible(node.children ?? [], collapsed, level + 1, node.id));
    }
  });
  return rows;
}

function walkTables(node: TablePickerTreeNode, visit: (node: TablePickerTreeNode) => void) {
  if (node.kind === 'table') visit(node);
  for (const child of node.children ?? []) walkTables(child, visit);
}

function selectableChildIds(node: TablePickerTreeNode): string[] {
  const ids: string[] = [];
  walkTables(node, (table) => {
    if (!table.disabled && table.tableId) ids.push(table.tableId);
  });
  return ids;
}

function countLeaves(node: TablePickerTreeNode): number {
  let count = 0;
  walkTables(node, () => {
    count += 1;
  });
  return count;
}
