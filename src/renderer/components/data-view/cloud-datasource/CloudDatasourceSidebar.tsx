/**
 * 云空间 › 云数据源：左侧逻辑分组与引用表树。
 */
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ChevronRight,
  Folder,
  FolderPlus,
  Loader2,
  MoreVertical,
  PlugZap,
  RefreshCw,
  ScrollText,
  Settings2,
  Table2,
  Unplug,
} from 'lucide-react';

import type {
  CloudDatasourceGroup,
  CloudDatasourceRefStatus,
  CloudDatasourceState,
} from '../../../../shared/contracts';
import { isCloudDatasourceRefNameConfirmed } from '../../../../shared/contracts';
import { cloudDatasourceClient } from '../../../features/cloud-datasource/api/cloud-datasource-client';
import { isLiveStatus } from '../../../features/cloud-datasource/hooks/use-cloud-datasource';
import { GlassDropdownMenu, GlassMenuItem, GlassMenuSeparator } from '../../GlassDropdownMenu';
import { Badge, cn } from '../../ui';
import { fixedTabGroupWidth } from '../shared';
import type { CloudDatasourceRun, CloudDatasourceSelection } from './cloud-datasource-forms';

function statusLabel(t: (key: string) => string, status: CloudDatasourceRefStatus) {
  if (status === 'ok') return t('cloudDatasource.ds.statusOk');
  if (status === 'missing') return t('cloudDatasource.ds.statusMissing');
  if (status === 'unmaterialized') return t('cloudDatasource.ds.statusUnmaterialized');
  if (status === 'abnormal') return t('cloudDatasource.ds.statusAbnormal');
  return t('cloudDatasource.ds.statusPending');
}

function statusTone(status: CloudDatasourceRefStatus): 'success' | 'error' | 'warning' | 'default' {
  if (status === 'ok') return 'success';
  if (status === 'missing' || status === 'abnormal') return 'error';
  if (status === 'unmaterialized') return 'warning';
  return 'default';
}

export function CloudDatasourceSidebar({
  state,
  busy,
  run,
  selection,
  collapsedGroups,
  statusBadge,
  onBackToRoot,
  onAddGroup,
  onToggleGroup,
  onSelectGroup,
  onSelectTable,
  onOpenSettings,
  onOpenLog,
}: {
  state: CloudDatasourceState;
  busy: string | null;
  run: CloudDatasourceRun;
  selection: CloudDatasourceSelection;
  collapsedGroups: Set<string>;
  statusBadge: ReactNode;
  onBackToRoot: () => void;
  onAddGroup: () => void;
  onToggleGroup: (groupId: string) => void;
  onSelectGroup: (groupId: string) => void;
  onSelectTable: (groupId: string, reportName: string) => void;
  onOpenSettings: () => void;
  onOpenLog: () => void;
}) {
  const { t } = useTranslation();
  const live = isLiveStatus(state);

  const tableCount = (group: CloudDatasourceGroup) =>
    group.entries.length > 0 ? group.entries.length : group.tables.length;

  return (
    <aside
      className="flex min-h-0 flex-shrink-0 flex-col border-r border-border-subtle"
      style={{ width: fixedTabGroupWidth(3) }}
      data-testid="cloud-datasource-group-tree"
    >
      <div
        className="flex h-12 flex-shrink-0 items-center justify-between gap-2 border-b border-border-subtle pl-3 pr-2"
        data-testid="cloud-datasource-tree-header"
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <nav
            aria-label={t('cloudSpace.title')}
            data-testid="cloud-space-breadcrumb"
            className="flex min-w-0 items-center text-xs"
          >
            <button
              type="button"
              onClick={onBackToRoot}
              data-testid="cloud-space-breadcrumb-root"
              className="flex-shrink-0 font-normal text-text-muted transition-colors hover:text-accent"
            >
              {t('cloudSpace.title')}
            </button>
            <ChevronRight aria-hidden className="mx-1 h-3.5 w-3.5 flex-shrink-0 text-text-muted" />
            <span
              aria-current="page"
              data-testid="cloud-space-breadcrumb-current"
              title={t('cloudDatasource.title')}
              className="min-w-0 truncate font-semibold text-text-primary"
            >
              {t('cloudDatasource.title')}
            </span>
          </nav>
          {statusBadge}
        </div>
        <div className="flex flex-shrink-0 items-center gap-0.5">
          <button
            type="button"
            className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[12px] font-medium text-text-muted transition-colors hover:bg-surface-hover hover:text-text-primary"
            data-testid="cloud-datasource-add-group"
            onClick={onAddGroup}
          >
            <FolderPlus className="h-3.5 w-3.5" />
            {t('cloudDatasource.ds.addGroup')}
          </button>
          <GlassDropdownMenu
            align="end"
            contentClassName="w-44"
            trigger={
              <button
                type="button"
                className="inline-flex h-6 w-6 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-surface-hover hover:text-text-primary"
                aria-label={t('data.actions.more')}
                title={t('data.actions.more')}
                data-testid="cloud-datasource-more"
              >
                {busy === 'refresh' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <MoreVertical className="h-3.5 w-3.5" />
                )}
              </button>
            }
          >
            <GlassMenuItem icon={<Settings2 className="h-3.5 w-3.5" />} onSelect={onOpenSettings}>
              {t('cloudDatasource.actions.openSettings')}
            </GlassMenuItem>
            {live ? (
              <GlassMenuItem
                icon={<Unplug className="h-3.5 w-3.5" />}
                disabled={busy !== null}
                danger
                onSelect={() => void run('disconnect', cloudDatasourceClient.disconnect)}
              >
                {t('cloudDatasource.actions.disconnect')}
              </GlassMenuItem>
            ) : (
              <GlassMenuItem
                icon={<PlugZap className="h-3.5 w-3.5" />}
                disabled={busy !== null}
                onSelect={() => void run('connect', cloudDatasourceClient.connect)}
              >
                {t('cloudDatasource.actions.connect')}
              </GlassMenuItem>
            )}
            <GlassMenuSeparator />
            <GlassMenuItem
              icon={<RefreshCw className="h-3.5 w-3.5" />}
              disabled={busy !== null || state.groups.length === 0}
              onSelect={() => void run('refresh', () => cloudDatasourceClient.refreshTables())}
            >
              {t('cloudDatasource.actions.refresh')}
            </GlassMenuItem>
            <GlassMenuSeparator />
            <GlassMenuItem icon={<ScrollText className="h-3.5 w-3.5" />} onSelect={onOpenLog}>
              {t('cloudDatasource.actions.activityLog')}
            </GlassMenuItem>
          </GlassDropdownMenu>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {state.groups.length === 0 ? (
          <div className="px-2 py-6 text-[13px] text-text-muted">
            {t('cloudDatasource.ds.emptyGroups')}
          </div>
        ) : (
          <div className="space-y-3">
            {state.groups.map((group) => {
              const open = !collapsedGroups.has(group.id);
              const groupActive = selection.kind === 'group' && selection.groupId === group.id;
              return (
                <section key={group.id} className="space-y-1">
                  <button
                    type="button"
                    onClick={() => onSelectGroup(group.id)}
                    className={cn(
                      'flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-surface-hover',
                      groupActive && 'bg-accent-muted ring-1 ring-inset ring-accent/15'
                    )}
                  >
                    <ChevronRight
                      className={cn(
                        'h-3.5 w-3.5 flex-shrink-0 text-text-muted transition-transform',
                        open && 'rotate-90'
                      )}
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleGroup(group.id);
                      }}
                    />
                    <Folder className="h-3.5 w-3.5 flex-shrink-0 text-accent-text" />
                    <span className="min-w-0 flex-1 truncate text-[12px] font-semibold text-text-primary">
                      {group.sourceName}
                    </span>
                    {group.entriesStatus === 'pending' ? (
                      <Loader2 className="h-3.5 w-3.5 flex-shrink-0 animate-spin text-text-muted" />
                    ) : (
                      <span className="flex-shrink-0 text-[11px] font-medium text-text-muted">
                        {t('cloudDatasource.ds.tableCount', { count: tableCount(group) })}
                      </span>
                    )}
                  </button>
                  {open && (
                    <div className="ml-[21px] space-y-0.5 border-l border-border-subtle pl-2">
                      {group.tables.map((table) => {
                        const tableActive =
                          selection.kind === 'table' &&
                          selection.groupId === group.id &&
                          selection.reportName === table.reportName;
                        return (
                          <button
                            type="button"
                            key={`m-${table.reportName}`}
                            className={cn(
                              'flex h-8 w-full items-center gap-2 rounded-lg px-2 text-left text-[13px] font-medium transition-colors',
                              tableActive
                                ? 'bg-accent-muted text-accent-text ring-1 ring-inset ring-accent/15'
                                : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary'
                            )}
                            onClick={() => onSelectTable(group.id, table.reportName)}
                          >
                            <Table2 className="h-3.5 w-3.5 flex-shrink-0" />
                            <span className="min-w-0 flex-1 truncate">{table.reportName}</span>
                            {isCloudDatasourceRefNameConfirmed(table) ? (
                              <Badge tone={statusTone(table.status)}>
                                {statusLabel(t, table.status)}
                              </Badge>
                            ) : (
                              <Badge tone="warning" data-testid="cloud-datasource-ref-pending">
                                {t('cloudDatasource.ds.namePending')}
                              </Badge>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}
