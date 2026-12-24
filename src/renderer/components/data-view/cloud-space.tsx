import { useWorkspaceCopy } from './use-workspace-copy';
/**
 * 数据 → 云空间：顶部面包屑栏钻取导航。
 * - 根级（云空间）：并列展示「分析空间」与「云数据源」入口；
 * - 钻取后（云空间 › 分析空间 / 云空间 › 云数据源）：完整展开对应视图，点击面包屑「云空间」返回根级。
 */
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import { BarChart3, ChevronRight, Database, Layers, Loader2 } from 'lucide-react';

import { isCloudDatasourceBadgeClickable } from '../../../shared/contracts';
import { cloudDatasourceClient } from '../../features/cloud-datasource/api/cloud-datasource-client';
import {
  useCloudDatasource,
  waitForCloudDatasourceResult,
} from '../../features/cloud-datasource/hooks/use-cloud-datasource';
import { showToast } from '../../utils/toast';
import { Badge, Button } from '../ui';
import { RawTablePreviewDialog } from './raw-tables';
import { AnalysisSpaceContentList } from './analysis-space/AnalysisSpaceContentList';
import { AnalysisSpaceSidebar } from './analysis-space/AnalysisSpaceSidebar';
import { AnalysisSpaceUnconnectedState } from './analysis-space/AnalysisSpaceUnconnectedState';
import { useAnalysisSpace } from './analysis-space/use-analysis-space';
import type { AnalysisSpaceFocusTarget } from './analysis-space/helpers';
import {
  CloudDatasourceDetail,
  CloudDatasourceUnconfiguredState,
  type CloudDatasourceFocus,
  type CloudDatasourceSelection,
} from './cloud-datasource/cloud-datasource-forms';
import { CloudDatasourceSidebar } from './cloud-datasource/CloudDatasourceSidebar';
import {
  CloudDatasourceLogDialog,
  CloudDatasourceStatusBadge,
  useOpenCloudSpaceSettings,
} from './cloud-datasource/cloud-datasource-status';

export type { AnalysisSpaceFocusTarget, CloudDatasourceFocus };

export type CloudSpaceArea = 'analysis_space' | 'cloud_datasource';

export interface CloudSpaceAreaTarget {
  area: CloudSpaceArea | null;
  nonce: number;
}

export interface CloudSpaceSnapshot {
  activeArea: CloudSpaceArea | null;
  dsSelection: CloudDatasourceSelection;
  dsSearchQuery: string;
  dsCollapsedGroups: Set<string>;
  initializedCollapsed: boolean;
  appliedAreaTargetNonce: number | null;
  appliedDsFocusNonce: number | null;
}

export interface CloudSpacePanelProps {
  analysisFocusTarget?: AnalysisSpaceFocusTarget | null;
  datasourceFocus?: CloudDatasourceFocus | null;
  areaTarget?: CloudSpaceAreaTarget | null;
  initialArea?: CloudSpaceArea | null;
  /** 可选快照引用：在父级因打开全屏编辑器而临时卸载面板时保留当前子视图与选中状态。 */
  snapshotRef?: { current: CloudSpaceSnapshot | null };
  onCreateRawTable?: (groupId: string) => void;
}

export function CloudSpacePanel({
  analysisFocusTarget,
  datasourceFocus,
  areaTarget,
  initialArea = null,
  snapshotRef,
  onCreateRawTable,
}: CloudSpacePanelProps) {
  const { t } = useTranslation();
  const copy = useWorkspaceCopy();
  const openSettings = useOpenCloudSpaceSettings();

  const [activeArea, setActiveArea] = useState<CloudSpaceArea | null>(
    () => snapshotRef?.current?.activeArea ?? initialArea
  );

  const analysis = useAnalysisSpace({
    focusTarget: analysisFocusTarget,
    onFocusActivated: useCallback(() => {
      setActiveArea('analysis_space');
    }, []),
  });

  const { state: dsState, busy: dsBusy, run: dsRun } = useCloudDatasource();
  const [dsSelection, setDsSelection] = useState<CloudDatasourceSelection>(
    () => snapshotRef?.current?.dsSelection ?? { kind: 'none' }
  );
  const [dsSearchQuery, setDsSearchQuery] = useState(
    () => snapshotRef?.current?.dsSearchQuery ?? ''
  );
  const [dsCollapsedGroups, setDsCollapsedGroups] = useState<Set<string>>(
    () => new Set(snapshotRef?.current?.dsCollapsedGroups ?? [])
  );
  const [initializedCollapsed, setInitializedCollapsed] = useState(
    () => snapshotRef?.current?.initializedCollapsed ?? false
  );
  const [logOpen, setLogOpen] = useState(false);
  const [connectingFromBadge, setConnectingFromBadge] = useState(false);

  const appliedAreaTarget = useRef<number | null>(
    snapshotRef?.current?.appliedAreaTargetNonce ?? null
  );
  const appliedDsFocus = useRef<number | null>(snapshotRef?.current?.appliedDsFocusNonce ?? null);

  useEffect(() => {
    if (!snapshotRef) return;
    snapshotRef.current = {
      activeArea,
      dsSelection,
      dsSearchQuery,
      dsCollapsedGroups,
      initializedCollapsed,
      appliedAreaTargetNonce: appliedAreaTarget.current,
      appliedDsFocusNonce: appliedDsFocus.current,
    };
  }, [
    snapshotRef,
    activeArea,
    dsSelection,
    dsSearchQuery,
    dsCollapsedGroups,
    initializedCollapsed,
    areaTarget?.nonce,
    datasourceFocus?.nonce,
  ]);

  useEffect(() => {
    if (!areaTarget || appliedAreaTarget.current === areaTarget.nonce) return;
    appliedAreaTarget.current = areaTarget.nonce;
    setActiveArea(areaTarget.area);
  }, [areaTarget]);

  // 首次加载云数据源分组时默认折叠各分组。
  useEffect(() => {
    if (!dsState || initializedCollapsed) return;
    setInitializedCollapsed(true);
    setDsCollapsedGroups(new Set(dsState.groups.map((g) => g.id)));
  }, [dsState, initializedCollapsed]);

  useEffect(() => {
    if (!datasourceFocus || appliedDsFocus.current === datasourceFocus.nonce) return;
    setActiveArea('cloud_datasource');
    const group = dsState?.groups.find((g) => g.id === datasourceFocus.groupId);
    if (!group) return;
    setDsCollapsedGroups((current) => {
      if (!current.has(group.id)) return current;
      const next = new Set(current);
      next.delete(group.id);
      return next;
    });
    if (datasourceFocus.tableId) {
      const table = group.tables.find(
        (tb) => tb.kind === 'raw' && tb.tableId === datasourceFocus.tableId
      );
      if (!table) return;
      appliedDsFocus.current = datasourceFocus.nonce;
      setDsSelection({ kind: 'table', groupId: group.id, reportName: table.reportName });
      return;
    }
    appliedDsFocus.current = datasourceFocus.nonce;
    setDsSelection(
      datasourceFocus.showPicker
        ? { kind: 'newTable', groupId: group.id }
        : { kind: 'group', groupId: group.id }
    );
  }, [datasourceFocus, dsState?.groups]);

  useEffect(() => {
    if (!dsState || dsSelection.kind === 'none' || dsSelection.kind === 'newGroup') return;
    const group = dsState.groups.find((g) => g.id === dsSelection.groupId);
    if (!group) setDsSelection({ kind: 'none' });
    else if (
      dsSelection.kind === 'table' &&
      !group.tables.some((tb) => tb.reportName === dsSelection.reportName)
    ) {
      setDsSelection({ kind: 'group', groupId: group.id });
    }
  }, [dsState, dsSelection]);

  const onDatasourceBadgeClick = useCallback(async () => {
    if (!dsState || !isCloudDatasourceBadgeClickable(dsState) || connectingFromBadge) return;
    setConnectingFromBadge(true);
    try {
      const started = await dsRun('connect', cloudDatasourceClient.connect);
      if (!started) {
        openSettings();
        return;
      }
      const result = await waitForCloudDatasourceResult();
      if (result.ok) return;
      if (result.error) showToast('error', result.error);
      openSettings();
    } finally {
      setConnectingFromBadge(false);
    }
  }, [dsState, connectingFromBadge, dsRun, openSettings]);

  const toggleDatasourceGroup = (groupId: string) => {
    setDsCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  };

  const datasourceStatusBadge = dsState ? (
    <CloudDatasourceStatusBadge
      state={dsState}
      connecting={connectingFromBadge}
      onClick={() => void onDatasourceBadgeClick()}
    />
  ) : null;

  const onEntryKeyDown = (area: CloudSpaceArea) => (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      setActiveArea(area);
    }
  };

  const renderDrilledHeader = (current: string, badge?: ReactNode) => (
    <div
      className="flex h-12 flex-shrink-0 items-center justify-between border-b border-border-subtle bg-surface px-3"
      data-testid="cloud-space-breadcrumb"
    >
      <div className="flex min-w-0 items-center gap-1.5">
        <nav aria-label={t('cloudSpace.title')} className="flex min-w-0 items-center text-xs">
          <button
            type="button"
            onClick={() => setActiveArea(null)}
            data-testid="cloud-space-breadcrumb-root"
            className="flex-shrink-0 font-normal text-text-muted transition-colors hover:text-accent"
          >
            {t('cloudSpace.title')}
          </button>
          <ChevronRight aria-hidden className="mx-1 h-3.5 w-3.5 flex-shrink-0 text-text-muted" />
          <span
            aria-current="page"
            data-testid="cloud-space-breadcrumb-current"
            title={current}
            className="min-w-0 truncate font-semibold text-text-primary"
          >
            {current}
          </span>
        </nav>
        {badge}
      </div>
    </div>
  );

  return (
    <div
      className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-transparent"
      data-testid="cloud-space-panel"
    >
      {activeArea === null ? (
        <div
          className="min-h-0 flex-1 overflow-auto bg-background-secondary p-5"
          data-testid="cloud-space-root-list"
        >
          <section className="dw-card dw-cloud-panel">
            <header className="dw-cloud-hero">
              <div>
                <h2>{copy.connect}</h2>
                <p>{copy.summary}</p>
                <button type="button" onClick={() => openSettings()}>
                  {copy.configure}
                  <ChevronRight size={16} />
                </button>
              </div>
            </header>
            <div className="dw-cloud-home">
              <div
                role="button"
                tabIndex={0}
                data-testid="cloud-space-entry-analysis-space"
                onClick={() => setActiveArea('analysis_space')}
                onKeyDown={onEntryKeyDown('analysis_space')}
                className="group flex min-h-[68px] w-full cursor-pointer items-center justify-between gap-4 rounded-2xl border border-border-muted bg-surface px-5 py-4 shadow-soft transition-all hover:border-border hover:shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
              >
                <div className="flex min-w-0 items-center gap-4">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-muted text-accent">
                    <BarChart3 className="h-[18px] w-[18px]" />
                  </span>
                  <span aria-hidden className="h-5 w-px shrink-0 bg-border-subtle" />
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="truncate text-[14.5px] font-semibold text-text-primary">
                      {t('analysisSpace.title')}
                    </span>
                    {analysis.serverUnavailable ? (
                      <Badge tone="error" data-testid="analysis-space-mode-badge">
                        {t('analysisSpace.serverUnavailableBadge')}
                      </Badge>
                    ) : analysis.isConnected ? (
                      <Badge
                        tone={analysis.usesStoredConnection ? 'accent' : 'success'}
                        data-testid="analysis-space-mode-badge"
                      >
                        {t(
                          analysis.usesStoredConnection
                            ? 'analysisSpace.apiModeBadge'
                            : 'analysisSpace.accountModeBadge'
                        )}
                      </Badge>
                    ) : (
                      <Badge tone="default" data-testid="analysis-space-mode-badge">
                        {t('analysisSpace.notConnected')}
                      </Badge>
                    )}
                  </div>
                </div>

                <p>{copy.spaceHint}</p>
                <span className="dw-cloud-link">{copy.browse}</span>
                <div className="flex shrink-0 items-center gap-5">
                  <div className="flex items-center gap-2">
                    <Layers className="h-3.5 w-3.5 shrink-0 text-accent" />
                    <span className="text-[12px] font-medium text-text-secondary">
                      {t('cloudSpace.fields.spaces')}
                    </span>
                    <span className="min-w-[1rem] text-right text-[15px] font-semibold leading-none tabular-nums text-text-primary">
                      {analysis.isConnected && !analysis.serverUnavailable
                        ? analysis.spaces.length
                        : '—'}
                    </span>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-text-primary" />
                </div>
              </div>

              <div
                role="button"
                tabIndex={0}
                data-testid="cloud-space-entry-cloud-datasource"
                onClick={() => setActiveArea('cloud_datasource')}
                onKeyDown={onEntryKeyDown('cloud_datasource')}
                className="group flex min-h-[68px] w-full cursor-pointer items-center justify-between gap-4 rounded-2xl border border-border-muted bg-surface px-5 py-4 shadow-soft transition-all hover:border-border hover:shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
              >
                <div className="flex min-w-0 items-center gap-4">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-muted text-accent">
                    <Database className="h-[18px] w-[18px]" />
                  </span>
                  <span aria-hidden className="h-5 w-px shrink-0 bg-border-subtle" />
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="truncate text-[14.5px] font-semibold text-text-primary">
                      {t('cloudDatasource.title')}
                    </span>
                    {dsState ? (
                      dsState.configured ? (
                        datasourceStatusBadge
                      ) : (
                        <Badge tone="default" data-testid="cloud-datasource-status">
                          {t('cloudDatasource.status.idle')}
                        </Badge>
                      )
                    ) : null}
                  </div>
                </div>

                <p>{copy.dsHint}</p>
                <span className="dw-cloud-link">{copy.manage}</span>
                <div className="flex shrink-0 items-center gap-5">
                  <div className="flex items-center gap-2">
                    <Database className="h-3.5 w-3.5 shrink-0 text-accent" />
                    <span className="text-[12px] font-medium text-text-secondary">
                      {t('cloudSpace.fields.groups')}
                    </span>
                    <span className="min-w-[1rem] text-right text-[15px] font-semibold leading-none tabular-nums text-text-primary">
                      {dsState?.configured ? dsState.groups.length : '—'}
                    </span>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-text-primary" />
                </div>
              </div>
            </div>
          </section>
        </div>
      ) : activeArea === 'analysis_space' ? (
        analysis.serverUnavailable || !analysis.isConnected ? (
          <>
            {renderDrilledHeader(
              t('analysisSpace.title'),
              <Badge
                tone={analysis.serverUnavailable ? 'error' : 'default'}
                data-testid="analysis-space-mode-badge"
              >
                {t(
                  analysis.serverUnavailable
                    ? 'analysisSpace.serverUnavailableBadge'
                    : 'analysisSpace.notConnected'
                )}
              </Badge>
            )}
            <AnalysisSpaceUnconnectedState
              serverUnavailable={analysis.serverUnavailable}
              catalogError={analysis.catalogError}
              retryingConnection={analysis.retryingConnection}
              loadingCatalog={analysis.loadingCatalog}
              loginBusy={analysis.loginBusy}
              onRetryConnection={() => void analysis.retryConnection()}
              onLogin={() => void analysis.handleLogin()}
              onOpenSettings={openSettings}
            />
          </>
        ) : (
          <div className="dw-cloud-browser glass-table ui-table-flush flex min-h-0 flex-1 flex-col">
            <div className="flex min-h-0 flex-1">
              <AnalysisSpaceSidebar
                usesStoredConnection={analysis.usesStoredConnection}
                loadingCatalog={analysis.loadingCatalog}
                spaces={analysis.spaces}
                projectsBySpace={analysis.projectsBySpace}
                expandedSpaceIds={analysis.expandedSpaceIds}
                loadingProjectsBySpace={analysis.loadingProjectsBySpace}
                selectedProject={analysis.selectedProject}
                tableSearchQuery={analysis.tableSearchQuery}
                loadingTables={analysis.loadingTables}
                loadingDriveFiles={analysis.loadingDriveFiles}
                onBackToRoot={() => setActiveArea(null)}
                onTableSearchChange={analysis.handleTableSearchChange}
                onRefreshCatalog={() => void analysis.loadCatalog({ forceRefresh: true })}
                onOpenSettings={openSettings}
                onToggleSpace={analysis.toggleSpace}
                onSelectProject={analysis.selectProject}
                onRefreshProject={analysis.refreshProjectTables}
              />
              <AnalysisSpaceContentList
                transfer={analysis.transfer}
                listTab={analysis.listTab}
                onListTabChange={analysis.setListTab}
                selectedProject={analysis.selectedProject}
                selectedProjectRecord={analysis.selectedProjectRecord}
                showListLocator={analysis.showListLocator}
                showTableLocator={analysis.showTableLocator}
                showFileLocator={analysis.showFileLocator}
                tables={analysis.tables}
                tableSearchQuery={analysis.tableSearchQuery}
                tablePageInfo={analysis.tablePageInfo}
                loadingTables={analysis.loadingTables}
                loadingMoreTables={analysis.loadingMoreTables}
                selectedTables={analysis.selectedTables}
                selectedTableIdSet={analysis.selectedTableIdSet}
                singleSelectedTable={analysis.singleSelectedTable}
                allVisibleTablesSelected={analysis.allVisibleTablesSelected}
                focusedTableId={analysis.focusedTableId}
                driveFiles={analysis.driveFiles}
                driveFilePageInfo={analysis.driveFilePageInfo}
                loadingDriveFiles={analysis.loadingDriveFiles}
                loadingMoreDriveFiles={analysis.loadingMoreDriveFiles}
                selectedFiles={analysis.selectedFiles}
                selectedFileIdSet={analysis.selectedFileIdSet}
                singleSelectedFile={analysis.singleSelectedFile}
                allVisibleFilesSelected={analysis.allVisibleFilesSelected}
                batchSelectMode={analysis.batchSelectMode}
                importingTableId={analysis.importingTableId}
                addingToChat={analysis.addingToChat}
                onStartProjectLookup={analysis.startProjectLookup}
                onLoadMoreTables={analysis.loadMoreTables}
                onLoadMoreFiles={analysis.loadMoreFiles}
                onToggleBatchSelectMode={analysis.toggleBatchSelectMode}
                onPreviewFile={(file) => void analysis.previewFile(file)}
                onPreviewTable={(table) => void analysis.previewTable(table, 1)}
                onImportTable={(table) => void analysis.importTable(table)}
                onScheduleTableSync={analysis.scheduleTableSync}
                onAddSelectedTablesToChat={() => void analysis.addSelectedTablesToChat()}
                onToggleAllVisibleFiles={analysis.toggleAllVisibleFiles}
                onSelectFileRow={analysis.handleFileRowSelect}
                onToggleAllVisibleTables={analysis.toggleAllVisibleTables}
                onSelectTableRow={analysis.handleTableRowSelect}
              />
            </div>
          </div>
        )
      ) : !dsState ? (
        <>
          {renderDrilledHeader(t('cloudDatasource.title'))}
          <div className="flex min-h-0 flex-1 items-center justify-center text-xs text-text-muted">
            <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
          </div>
        </>
      ) : !dsState.configured ? (
        <>
          {renderDrilledHeader(
            t('cloudDatasource.title'),
            <Badge tone="default" data-testid="cloud-datasource-status">
              {t('cloudDatasource.status.idle')}
            </Badge>
          )}
          <CloudDatasourceUnconfiguredState onOpenSettings={openSettings} />
        </>
      ) : (
        <div className="dw-cloud-browser glass-table ui-table-flush flex min-h-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1">
            <CloudDatasourceSidebar
              state={dsState}
              busy={dsBusy}
              run={dsRun}
              selection={dsSelection}
              searchQuery={dsSearchQuery}
              // Keep names hidden on the first commit, before the initialization effect.
              collapsedGroups={
                initializedCollapsed ? dsCollapsedGroups : new Set(dsState.groups.map((g) => g.id))
              }
              statusBadge={datasourceStatusBadge}
              onBackToRoot={() => setActiveArea(null)}
              onSearchChange={setDsSearchQuery}
              onAddGroup={() => setDsSelection({ kind: 'newGroup' })}
              onToggleGroup={toggleDatasourceGroup}
              onSelectGroup={(groupId) => {
                setDsSelection({ kind: 'group', groupId });
                setDsCollapsedGroups((prev) => {
                  const next = new Set(prev);
                  next.delete(groupId);
                  return next;
                });
              }}
              onSelectTable={(groupId, reportName) => {
                setDsSelection({ kind: 'table', groupId, reportName });
              }}
              onOpenSettings={openSettings}
              onOpenLog={() => setLogOpen(true)}
            />
            <CloudDatasourceDetail
              state={dsState}
              busy={dsBusy}
              run={dsRun}
              selection={dsSelection}
              onSelect={setDsSelection}
              onCreateRawTable={onCreateRawTable}
            />
          </div>
        </div>
      )}

      {analysis.preview && !analysis.serverUnavailable && (
        <RawTablePreviewDialog
          tableKind="raw"
          title={analysis.preview.name}
          footer={
            (analysis.preview.file?.sheets?.length ?? 0) > 1 && (
              <div
                className="flex w-full items-center gap-2 overflow-x-auto"
                role="group"
                aria-label={t('analysisSpace.sheetLabel')}
              >
                {analysis.preview.file?.sheets?.map((sheet) => (
                  <Button
                    key={sheet.name}
                    size="sm"
                    variant={sheet.name === analysis.preview?.sheetName ? 'secondary' : 'ghost'}
                    aria-pressed={sheet.name === analysis.preview?.sheetName}
                    disabled={analysis.preview?.loading}
                    onClick={() => {
                      if (analysis.preview?.file)
                        void analysis.previewFile(analysis.preview.file, sheet.name);
                    }}
                  >
                    {sheet.name}
                  </Button>
                ))}
              </div>
            )
          }
          preview={analysis.preview.data}
          isLoading={analysis.preview.loading}
          error={analysis.preview.error}
          currentPage={analysis.previewPage}
          onPageChange={(page) => {
            if (analysis.preview?.kind === 'table' && analysis.preview.table) {
              void analysis.previewTable(analysis.preview.table, page);
            }
          }}
          onClose={analysis.closePreview}
        />
      )}

      {dsState && (
        <CloudDatasourceLogDialog open={logOpen} state={dsState} onOpenChange={setLogOpen} />
      )}
    </div>
  );
}
