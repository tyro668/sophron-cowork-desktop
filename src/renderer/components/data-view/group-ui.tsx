/**
 * Shared grouping UI for the data lists (pipelines / input tables / output
 * tables): section chunking, collapsible group header rows, and the
 * move-to-group / rename dialogs. All pieces are presentational — IPC stays
 * in the page's action layer.
 */
import { Fragment, useEffect, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronLeft, ChevronRight, Folder, MoreVertical } from 'lucide-react';
/** Minimal group shape — DataGroup and AutomationGroup both satisfy it. */
export interface DataListGroup {
  id: string;
  name: string;
}
import {
  Button,
  cn,
  Dialog,
  DialogBody,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
} from '../ui';

export interface GroupSection<T> {
  key: string;
  group: DataListGroup | null;
  rows: T[];
}

/**
 * Chunks a page of rows (already ordered grouped-first by the dashboard
 * query) into consecutive sections. Rows whose groupId no longer resolves
 * fall into the ungrouped section.
 */
export function buildGroupSections<T>(
  rows: T[],
  groups: DataListGroup[],
  getGroupId: (row: T) => string | null
): GroupSection<T>[] {
  const byId = new Map(groups.map((group) => [group.id, group]));
  const groupOrder = new Map(groups.map((group, index) => [group.id, index]));

  // Sort by group order (known groups first, unknown groups after, ungrouped last)
  // so all ungrouped rows form a single section and group headers render consistently.
  const sortedRows = [...rows].sort((a, b) => {
    const aId = getGroupId(a);
    const bId = getGroupId(b);
    if (aId === bId) return 0;
    if (!aId) return 1;
    if (!bId) return -1;
    const aOrder = groupOrder.get(aId) ?? groups.length;
    const bOrder = groupOrder.get(bId) ?? groups.length;
    return aOrder - bOrder;
  });

  const sections: GroupSection<T>[] = [];
  for (const row of sortedRows) {
    const groupId = getGroupId(row);
    const group = groupId ? (byId.get(groupId) ?? null) : null;
    const key = group ? `g:${group.id}` : 'ungrouped';
    const last = sections[sections.length - 1];
    if (last && last.key === key) {
      last.rows.push(row);
    } else {
      sections.push({ key, group, rows: [row] });
    }
  }
  return sections;
}

/** Whether any section (including the ungrouped section) exists. */
export function hasNamedSections<T>(sections: GroupSection<T>[]): boolean {
  return sections.length > 0;
}

export function toggleCollapsed(set: Set<string>, key: string): Set<string> {
  const next = new Set(set);
  if (next.has(key)) {
    next.delete(key);
  } else {
    next.add(key);
  }
  return next;
}

export function GroupPager({
  label,
  page,
  totalPages,
  onPageChange,
}: {
  label: string;
  page: number;
  totalPages: number;
  onPageChange?: (page: number) => void;
}) {
  const { t } = useTranslation();
  if (totalPages <= 1 || !onPageChange) return null;
  return (
    <div
      role="group"
      aria-label={label}
      className="group-pager flex shrink-0 items-center gap-0.5 tabular-nums"
    >
      <button
        type="button"
        disabled={page <= 1}
        onClick={() => onPageChange(page - 1)}
        className="flex h-6 w-6 items-center justify-center rounded-md text-text-muted hover:bg-accent-muted hover:text-accent disabled:cursor-not-allowed disabled:opacity-40"
        aria-label={t('data.groups.prevPage')}
      >
        <ChevronLeft className="h-3 w-3" />
      </button>
      <span className="min-w-[2rem] text-center text-xs text-text-muted">
        {page}/{totalPages}
      </span>
      <button
        type="button"
        disabled={page >= totalPages}
        onClick={() => onPageChange(page + 1)}
        className="flex h-6 w-6 items-center justify-center rounded-md text-text-muted hover:bg-accent-muted hover:text-accent disabled:cursor-not-allowed disabled:opacity-40"
        aria-label={t('data.groups.nextPage')}
      >
        <ChevronRight className="h-3 w-3" />
      </button>
    </div>
  );
}

export function GroupHeaderRow({
  colSpan,
  group,
  count,
  collapsed,
  onToggle,
  onRename,
  onDelete,
  page = 1,
  totalPages = 1,
  onPageChange,
  appearance = 'default',
}: {
  colSpan: number;
  group: DataListGroup | null;
  count: number;
  collapsed: boolean;
  onToggle: () => void;
  onRename?: (group: DataListGroup) => void;
  onDelete?: (group: DataListGroup) => void;
  page?: number;
  totalPages?: number;
  onPageChange?: (page: number) => void;
  appearance?: 'default' | 'picker';
}) {
  const { t } = useTranslation();
  const isPicker = appearance === 'picker';
  return (
    <tr
      className={cn(
        'border-b border-border-muted/85',
        isPicker ? 'bg-surface-muted' : 'bg-surface-muted/50'
      )}
    >
      <td colSpan={colSpan} className={isPicker ? 'px-4' : 'px-3'}>
        <div
          className={cn(
            'group-header-content flex items-center gap-1.5',
            isPicker ? 'h-10' : 'h-8'
          )}
        >
          <button
            type="button"
            onClick={onToggle}
            className="flex min-w-0 items-center gap-1.5 text-left"
            aria-expanded={!collapsed}
          >
            <ChevronRight
              className={cn(
                'flex-shrink-0 text-text-muted transition-transform',
                isPicker ? 'h-4 w-4' : 'h-3.5 w-3.5',
                !collapsed && 'rotate-90'
              )}
            />
            <Folder
              className={cn('flex-shrink-0 text-accent', isPicker ? 'h-4 w-4' : 'h-3.5 w-3.5')}
            />
            <span
              className={cn(
                'truncate text-text-primary',
                isPicker ? 'text-[13px] font-semibold' : 'text-xs font-medium'
              )}
            >
              {group ? group.name : t('data.groups.ungrouped')}
            </span>
            {isPicker ? (
              <span className="ml-1 inline-flex h-5 min-w-[1.25rem] flex-shrink-0 items-center justify-center bg-background px-1.5 text-[11px] font-medium tabular-nums text-text-secondary">
                {count}
              </span>
            ) : (
              <span className="flex-shrink-0 text-xs text-text-muted">{count}</span>
            )}
          </button>
          <div className="ml-auto flex flex-shrink-0 items-center gap-1">
            {group && (onRename || onDelete) && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="flex h-6 w-6 items-center justify-center rounded-md text-text-muted hover:bg-accent-muted hover:text-accent"
                    aria-label={t('data.groups.actions')}
                  >
                    <MoreVertical className="h-3 w-3" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {onRename && (
                    <DropdownMenuItem onClick={() => onRename(group)}>
                      {t('data.groups.rename')}
                    </DropdownMenuItem>
                  )}
                  {onDelete && (
                    <DropdownMenuItem
                      onClick={() => onDelete(group)}
                      className="text-error focus:text-error"
                    >
                      {t('data.groups.delete')}
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            <GroupPager
              label={group?.name ?? t('data.groups.ungrouped')}
              page={page}
              totalPages={totalPages}
              onPageChange={onPageChange}
            />
          </div>
        </div>
      </td>
    </tr>
  );
}

export function GroupSectionRows<T>({
  colSpan,
  section,
  grouped,
  collapsed,
  onToggle,
  onRename,
  onDelete,
  count,
  page,
  pageSize,
  pinnedCount = 0,
  onPageChange,
  renderRow,
  headerAppearance = 'default',
}: {
  colSpan: number;
  section: GroupSection<T>;
  grouped: boolean;
  collapsed: boolean;
  onToggle: () => void;
  onRename?: (group: DataListGroup) => void;
  onDelete?: (group: DataListGroup) => void;
  count: number;
  page: number;
  pageSize: number;
  pinnedCount?: number;
  onPageChange: (page: number) => void;
  renderRow: (row: T, index: number, indented: boolean) => ReactNode;
  headerAppearance?: 'default' | 'picker';
}) {
  const totalPages = Math.max(1, Math.ceil(count / pageSize));
  return (
    <Fragment key={section.key}>
      {grouped && (
        <GroupHeaderRow
          colSpan={colSpan}
          group={section.group}
          count={count + pinnedCount}
          collapsed={collapsed}
          onToggle={onToggle}
          onRename={onRename}
          onDelete={onDelete}
          page={page}
          totalPages={totalPages}
          onPageChange={onPageChange}
          appearance={headerAppearance}
        />
      )}
      {!collapsed && section.rows.map((row, index) => renderRow(row, index, grouped))}
    </Fragment>
  );
}

const NEW_GROUP_VALUE = '__new__';

function isGroupSubmitKey(event: KeyboardEvent<HTMLInputElement>, busy?: boolean): boolean {
  return event.key === 'Enter' && !busy && !event.repeat && !event.nativeEvent.isComposing;
}

export interface AssignGroupTarget {
  /** Resolved existing group id, or null for the ungrouped section. */
  groupId: string | null;
  /** When set, the caller creates the group first and assigns into it. */
  newGroupName?: string;
}

export function AssignGroupDialog({
  open,
  onOpenChange,
  groups,
  currentGroupId,
  startNew = false,
  busy,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groups: DataListGroup[];
  currentGroupId: string | null;
  startNew?: boolean;
  busy?: boolean;
  onSubmit: (target: AssignGroupTarget) => void;
}) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState(currentGroupId ?? '');
  const [newName, setNewName] = useState('');

  useEffect(() => {
    if (open) {
      setSelected(startNew ? NEW_GROUP_VALUE : (currentGroupId ?? ''));
      setNewName('');
    }
  }, [open, currentGroupId, startNew]);

  const isNew = selected === NEW_GROUP_VALUE;
  const canSubmit = !isNew || newName.trim().length > 0;

  const optionClass = (value: string) =>
    cn(
      'flex h-9 cursor-pointer items-center gap-2.5 rounded-xl px-3 text-[13px] font-medium transition-colors',
      selected === value
        ? 'bg-accent-muted text-accent'
        : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary'
    );

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      busy={busy}
      ariaLabel={t('data.groups.assignTitle')}
      className="ui-dialog-pad max-w-sm"
    >
      <DialogHeader>
        <DialogTitle>{t('data.groups.assignTitle')}</DialogTitle>
      </DialogHeader>
      <DialogBody className="flex flex-col gap-2.5">
        <div className="ui-group flex flex-col gap-1 bg-surface p-1.5">
          <label className={optionClass('')}>
            <input
              type="radio"
              name="assign-group"
              checked={selected === ''}
              onChange={() => setSelected('')}
              className="h-3.5 w-3.5 accent-accent"
            />
            {t('data.groups.ungrouped')}
          </label>
          {groups.map((group) => (
            <label key={group.id} className={optionClass(group.id)}>
              <input
                type="radio"
                name="assign-group"
                checked={selected === group.id}
                onChange={() => setSelected(group.id)}
                className="h-3.5 w-3.5 accent-accent"
              />
              <Folder className="h-3.5 w-3.5 flex-shrink-0 text-accent" />
              <span className="truncate">{group.name}</span>
            </label>
          ))}
          <label className={optionClass(NEW_GROUP_VALUE)}>
            <input
              type="radio"
              name="assign-group"
              checked={isNew}
              onChange={() => setSelected(NEW_GROUP_VALUE)}
              className="h-3.5 w-3.5 accent-accent"
            />
            {t('data.groups.newGroup')}
          </label>
        </div>
        {isNew && (
          <Input
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
            placeholder={t('data.groups.namePlaceholder')}
            data-autofocus
            className="h-8 text-[13px]"
            onKeyDown={(event) => {
              if (isGroupSubmitKey(event, busy) && canSubmit) {
                onSubmit({ groupId: null, newGroupName: newName.trim() });
              }
            }}
          />
        )}
      </DialogBody>
      <DialogFooter className="ui-footer-split">
        <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
          {t('common.cancel')}
        </Button>
        <Button
          variant="primary"
          disabled={!canSubmit || busy}
          onClick={() =>
            onSubmit(
              isNew
                ? { groupId: null, newGroupName: newName.trim() }
                : { groupId: selected || null }
            )
          }
        >
          {t('data.groups.move')}
        </Button>
      </DialogFooter>
    </Dialog>
  );
}

export function GroupNameDialog({
  open,
  onOpenChange,
  initialName,
  busy,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialName: string;
  busy?: boolean;
  onSubmit: (name: string) => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(initialName);

  useEffect(() => {
    if (open) {
      setName(initialName);
    }
  }, [open, initialName]);

  const trimmed = name.trim();
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      busy={busy}
      ariaLabel={t('data.groups.rename')}
      className="ui-dialog-pad max-w-sm"
    >
      <DialogHeader>
        <DialogTitle>{t('data.groups.rename')}</DialogTitle>
      </DialogHeader>
      <div className="ui-group bg-surface">
        <div className="ui-form-row">
          <span className="ui-form-label items-center">{t('data.groups.nameLabel')}</span>
          <div className="ui-form-value">
            <Input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={t('data.groups.namePlaceholder')}
              data-autofocus
              className="h-8 text-[13px]"
              onKeyDown={(event) => {
                if (isGroupSubmitKey(event, busy) && trimmed) {
                  onSubmit(trimmed);
                }
              }}
            />
          </div>
        </div>
      </div>
      <DialogFooter className="ui-footer-split">
        <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
          {t('common.cancel')}
        </Button>
        <Button variant="primary" disabled={!trimmed || busy} onClick={() => onSubmit(trimmed)}>
          {t('common.save')}
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
