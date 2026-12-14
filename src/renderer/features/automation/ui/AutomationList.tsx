import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowDownUp,
  ArrowRight,
  CalendarClock,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Ellipsis,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  ListChecks,
  ListCollapse,
  Play,
  Plus,
  RefreshCw,
  Settings2,
  Table2,
  Trash2,
  Workflow,
} from 'lucide-react';
import { getAutomationTableBindings } from '../../../../shared/automation/table-bindings';
import type { Automation } from '../../../types';
import { GlassDropdownMenu, GlassMenuItem } from '../../../components/GlassDropdownMenu';
import { GlassSelect } from '../../../components/GlassSelect';
import { Dialog } from '../../../components/ui/dialog';
import { Switch } from '../../../components/ui/switch';
import {
  AssignGroupDialog,
  GroupNameDialog,
  toggleCollapsed,
  type DataListGroup,
} from '../../../components/data-view/group-ui';
import type { GroupPagedListProps } from '../../../components/settings/schedule/listPanels';
import { formatAutomationTriggerSummary } from '../../../components/settings/schedule/trigger-summary';
import { SearchBox, stamp } from './shared';

export type ListProps = Omit<
  GroupPagedListProps,
  | 'groupPages'
  | 'groupCounts'
  | 'onGroupPageChange'
  | 'selectedAutomation'
  | 'onRun'
  | 'onEdit'
  | 'onDelete'
> & {
  onRun: (task: Automation) => void;
  onEdit: (task: Automation) => void;
  onDelete: (task: Automation) => void;
  onNewGroup: (name: string) => Promise<boolean>;
};

function StartHere({ onCreate }: { onCreate: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="au-card au-start">
      <div className="au-hero">
        <h2>{t('automationUI.emptyTitle')}</h2>
        <p>{t('automationUI.emptyHint')}</p>
      </div>
      <div className="au-steps">
        {[CalendarClock, Workflow, ListChecks].map((Icon, i) => {
          const key = ['choose', 'add', 'check'][i];
          return (
            <div key={key}>
              <span className="au-tile">
                <Icon size={26} />
              </span>
              <div>
                <h3>{t(`automationUI.${key}`)}</h3>
                <p>{t(`automationUI.${key}Hint`)}</p>
              </div>
              {i < 2 && <ArrowRight size={22} />}
            </div>
          );
        })}
      </div>
      <button className="au-btn au-primary" onClick={onCreate}>
        <Plus />
        {t('schedule.newAutomation')}
      </button>
    </div>
  );
}

function TaskRow({
  task,
  active,
  actions,
  menu,
}: {
  task: Automation;
  active: boolean;
  actions: ListProps;
  menu: React.ReactNode;
}) {
  const { t } = useTranslation();
  const linked = getAutomationTableBindings(task).some((b) => b.runOnChange);
  const kind = task.trigger.kind;
  const Icon = linked
    ? Table2
    : kind === 'manual'
      ? Workflow
      : kind === 'monthly'
        ? CalendarDays
        : kind === 'interval'
          ? RefreshCw
          : Clock3;
  const summary = [
    linked && kind === 'manual'
      ? t('schedule.outputChangeTrigger')
      : formatAutomationTriggerSummary(task.trigger, t),
    task.description,
  ]
    .filter(Boolean)
    .join(' · ');
  const next = !task.enabled
    ? '—'
    : kind === 'manual' && linked
      ? t('automationUI.tableUpdated')
      : stamp(task.nextRunAt);
  return (
    <div
      className="au-grid au-task"
      data-selected={active}
      onClick={() => actions.onSelect(task)}
      onDoubleClick={() => actions.onEdit(task)}
    >
      <button
        className="au-name"
        title={task.name}
        aria-pressed={active}
        onClick={(e) => {
          e.stopPropagation();
          actions.onEdit(task);
        }}
      >
        <Icon size={17} />
        <span>{task.name}</span>
      </button>
      <span
        className="au-status"
        data-status={task.status}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        <Switch
          className="au-switch"
          size="sm"
          checked={task.enabled && task.status !== 'paused'}
          aria-label={`${task.name} ${t('schedule.toggleEnabled')}`}
          onCheckedChange={(enabled) => actions.onToggleEnabled?.(task, enabled)}
        />
        {t(`schedule.status.${task.status}`)}
      </span>
      <span className="au-cut" title={summary}>
        {summary}
      </span>
      <span>{task.actionGraph.nodes.length}</span>
      <span>{next}</span>
      <span>{stamp(task.updatedAt)}</span>
      <span className="au-tools" onDoubleClick={(e) => e.stopPropagation()}>
        <button
          className="au-icon"
          disabled={!!task.lockedRunId || task.status === 'running'}
          title={t('schedule.runNow')}
          onClick={() => actions.onRun(task)}
        >
          <Play />
        </button>
        <button
          className="au-icon"
          title={t('schedule.configure')}
          onClick={() => actions.onEdit(task)}
        >
          <Settings2 />
        </button>
        {menu}
      </span>
    </div>
  );
}

export function AutomationList(props: ListProps) {
  const {
    automations,
    groups,
    searchQuery,
    selectedId,
    isLoading,
    onCreate,
    onSelect,
    onSearchChange,
    onNewGroup,
    onRun,
    onEdit,
    onDelete,
    onRefresh,
    onAssignToGroup,
    onRenameGroup,
    onDeleteGroup,
    tr,
  } = props;
  const { t } = useTranslation();
  const [collapsed, setCollapsed] = useState(new Set<string>());
  const [filter, setFilter] = useState('');
  const [ascending, setAscending] = useState(false);
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [assign, setAssign] = useState<Automation | null>(null);
  const [rename, setRename] = useState<DataListGroup | null>(null);
  const allGroups = [
    ...groups.map((group) => ({ key: `g:${group.id}`, group, label: group.name })),
    { key: 'ungrouped', group: null, label: tr('data.groups.ungrouped') },
  ];
  const currentFilter = allGroups.some((g) => g.key === filter) ? filter : '';
  const buckets = new Map(allGroups.map((g) => [g.key, [] as Automation[]]));
  for (const task of automations) {
    const bucket = buckets.get(`g:${task.groupId}`) ?? buckets.get('ungrouped');
    bucket?.push(task);
  }
  const sections = allGroups.filter(
    ({ key, group }) =>
      (!currentFilter || key === currentFilter) &&
      (buckets.get(key)?.length || (group && !searchQuery.trim()))
  );
  const total = sections.reduce((n, s) => n + (buckets.get(s.key)?.length ?? 0), 0);
  const pages = Math.max(1, Math.ceil(total / size));
  const current = Math.min(page, pages);
  const start = (current - 1) * size;
  let offset = 0;
  const paged = sections.flatMap((section) => {
    const rows = buckets.get(section.key) ?? [];
    rows.sort((a, b) => (ascending ? a.updatedAt - b.updatedAt : b.updatedAt - a.updatedAt));
    const slice = rows.slice(Math.max(0, start - offset), Math.max(0, start + size - offset));
    offset += rows.length;
    return slice.length || (!rows.length && current === 1)
      ? [{ ...section, rows: slice, count: rows.length }]
      : [];
  });
  const visible = paged.flatMap((s) => (collapsed.has(s.key) ? [] : s.rows));
  const selected = visible.find((task) => task.id === selectedId);
  const allClosed = sections.length > 0 && sections.every((s) => collapsed.has(s.key));
  const menu = (task?: Automation) => (
    <GlassDropdownMenu
      trigger={
        <button
          className="au-icon"
          title={tr('data.actions.more')}
          onPointerDown={() => {
            if (task) onSelect(task);
          }}
        >
          <Ellipsis />
        </button>
      }
    >
      <GlassMenuItem icon={<RefreshCw size={16} />} onSelect={onRefresh}>
        {tr('common.refresh')}
      </GlassMenuItem>
      {task && (
        <GlassMenuItem
          icon={<FolderInput size={16} />}
          onSelect={() => {
            onSelect(task);
            setAssign(task);
          }}
        >
          {tr('data.groups.moveToGroup')}
        </GlassMenuItem>
      )}
      {task && (
        <GlassMenuItem danger icon={<Trash2 size={16} />} onSelect={() => onDelete(task)}>
          {tr('common.delete')}
        </GlassMenuItem>
      )}
    </GlassDropdownMenu>
  );
  return (
    <>
      <div className="au-toolbar">
        <SearchBox
          value={searchQuery}
          onChange={(value) => {
            setPage(1);
            onSearchChange(value);
          }}
          placeholder={tr(
            !groups.length && !automations.length && !searchQuery
              ? 'schedule.searchPlaceholder'
              : 'automationUI.search'
          ).replace(/\.{3}$|…$/, '')}
        />
        {(groups.length > 0 || automations.length > 0 || searchQuery) && (
          <>
            <GlassSelect
              triggerClassName="au-filter"
              ariaLabel={tr('automationUI.groups')}
              options={[
                { value: '', label: tr('automationUI.groups') },
                ...allGroups.map((g) => ({ label: g.label, value: g.key })),
              ]}
              value={currentFilter}
              onValueChange={(value) => {
                setPage(1);
                setFilter(value);
              }}
            />
            <button className="au-btn au-new-group" onClick={() => setCreating(true)}>
              <FolderPlus />
              {tr('data.groups.newGroup')}
            </button>
          </>
        )}
        <button className="au-btn au-primary au-new" onClick={onCreate}>
          <Plus />
          {tr('schedule.newAutomation')}
        </button>
      </div>
      {!automations.length && !groups.length && !searchQuery.trim() && !isLoading ? (
        <StartHere onCreate={onCreate} />
      ) : (
        <section className="au-card au-list">
          <header className="au-list-heading">
            <h3>{tr('automationUI.all')}</h3>
            <span className="au-count">{total}</span>
            <button
              disabled={!selected || !!selected.lockedRunId || selected.status === 'running'}
              onClick={() => selected && onRun(selected)}
            >
              <Play />
              {tr('schedule.runNow')}
            </button>
            <button disabled={!selected} onClick={() => selected && onEdit(selected)}>
              <Settings2 />
              {tr('schedule.configure')}
            </button>
            <button disabled={!selected} onClick={() => selected && setAssign(selected)}>
              <FolderInput />
              {tr('data.groups.moveToGroup')}
            </button>
            <button
              onClick={() => setCollapsed(new Set(allClosed ? [] : sections.map((s) => s.key)))}
            >
              <ListCollapse />
              {tr(allClosed ? 'automationUI.expand' : 'automationUI.collapse')}
            </button>
            {menu(selected)}
          </header>
          <div className="au-scroll" key={`${current}-${currentFilter}-${size}`}>
            <div className="au-grid au-columns">
              {['name', 'status', 'trigger', 'actions', 'nextRun'].map((key) => (
                <span key={key}>{tr(`schedule.columns.${key}`)}</span>
              ))}
              <button aria-pressed={ascending} onClick={() => setAscending((v) => !v)}>
                {tr('schedule.columns.updatedAt')}
                <ArrowDownUp size={14} />
              </button>
              <span>{tr('data.columns.actions')}</span>
            </div>
            {paged.map(({ key, group, label, rows, count }) => {
              const closed = collapsed.has(key);
              const Arrow = closed ? ChevronRight : ChevronDown;
              const FolderIcon = closed ? Folder : FolderOpen;
              return (
                <section key={key} className="au-section">
                  <header>
                    <button
                      aria-expanded={!closed}
                      onClick={() => setCollapsed((prev) => toggleCollapsed(prev, key))}
                    >
                      <Arrow size={16} />
                      <FolderIcon size={17} />
                      <span className="au-cut">{label}</span>
                      <span className="au-count">{count}</span>
                    </button>
                    {group && (
                      <GlassDropdownMenu
                        trigger={
                          <button className="au-icon" title={tr('data.groups.actions')}>
                            <Ellipsis />
                          </button>
                        }
                      >
                        <GlassMenuItem onSelect={() => setRename(group)}>
                          {tr('data.groups.rename')}
                        </GlassMenuItem>
                        <GlassMenuItem danger onSelect={() => onDeleteGroup(group)}>
                          {tr('data.groups.delete')}
                        </GlassMenuItem>
                      </GlassDropdownMenu>
                    )}
                  </header>
                  {!closed &&
                    rows.map((task) => (
                      <TaskRow
                        key={task.id}
                        task={task}
                        active={task.id === selectedId}
                        actions={props}
                        menu={menu(task)}
                      />
                    ))}
                </section>
              );
            })}
            {!paged.length && (
              <p className="au-empty">
                {tr(isLoading ? 'common.loading' : 'automationUI.noResults')}
              </p>
            )}
          </div>
          <footer className="au-pager">
            <span>{t('automationUI.total', { total, visible: visible.length })}</span>
            <span>
              {t('automationUI.enabled', {
                count: automations.filter(
                  (a) =>
                    a.enabled &&
                    a.status !== 'paused' &&
                    (!currentFilter ||
                      (a.groupId ? `g:${a.groupId}` : 'ungrouped') === currentFilter)
                ).length,
              })}
            </span>
            <GlassSelect
              triggerClassName="au-page-size"
              ariaLabel={t('automationUI.page', { count: size })}
              options={[10, 20, 50, 100].map((count) => ({
                label: t('automationUI.page', { count }),
                value: String(count),
              }))}
              value={String(size)}
              onValueChange={(v) => {
                setSize(Number(v));
                setPage(1);
              }}
            />
            <button
              className="au-icon"
              title={tr('data.groups.prevPage')}
              disabled={current <= 1}
              onClick={() => setPage(current - 1)}
            >
              <ChevronLeft />
            </button>
            <b>{current}</b>
            <button
              className="au-icon"
              title={tr('data.groups.nextPage')}
              disabled={current >= pages}
              onClick={() => setPage(current + 1)}
            >
              <ChevronRight />
            </button>
          </footer>
        </section>
      )}
      <Dialog
        open={creating}
        onOpenChange={setCreating}
        busy={busy}
        ariaLabel={tr('data.groups.newGroup')}
      >
        <form
          className="flex flex-col gap-4"
          onSubmit={async (event) => {
            event.preventDefault();
            const name = String(new FormData(event.currentTarget).get('name') ?? '').trim();
            if (!name || busy) return;
            setBusy(true);
            try {
              if (!(await onNewGroup(name))) return;
              setCreating(false);
              setFilter('');
              setPage(1);
              onSearchChange('');
            } finally {
              setBusy(false);
            }
          }}
        >
          <strong>{tr('data.groups.newGroup')}</strong>
          <input
            className="rounded-xl border border-border bg-surface p-3"
            data-autofocus
            required
            name="name"
            placeholder={tr('data.groups.namePlaceholder')}
            aria-label={tr('data.groups.nameLabel')}
          />
          <div className="flex justify-end gap-3">
            <button type="button" onClick={() => setCreating(false)} disabled={busy}>
              {tr('common.cancel')}
            </button>
            <button className="rounded-xl bg-accent px-4 py-2 text-white" disabled={busy}>
              {tr('common.confirm')}
            </button>
          </div>
        </form>
      </Dialog>
      <AssignGroupDialog
        open={!!assign}
        groups={groups}
        currentGroupId={assign?.groupId ?? null}
        onOpenChange={(open) => {
          if (!open) setAssign(null);
        }}
        onSubmit={(target) => {
          onAssignToGroup(target);
          setAssign(null);
        }}
      />
      <GroupNameDialog
        open={!!rename}
        initialName={rename?.name ?? ''}
        onOpenChange={(open) => {
          if (!open) setRename(null);
        }}
        onSubmit={(name) => {
          if (rename) onRenameGroup(rename, name);
          setRename(null);
        }}
      />
    </>
  );
}
