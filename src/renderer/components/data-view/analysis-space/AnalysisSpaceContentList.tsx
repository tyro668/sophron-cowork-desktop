import { CloudTransferActions } from './CloudTransferActions';
import type { ComponentProps } from 'react';
import type { ReactNode } from 'react';
import {
  Database,
  Eye,
  ListChecks,
  ListPlus,
  Loader2,
  MessageSquarePlus,
  RefreshCw,
  Table2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatByteSize } from '../../../utils/i18n-format';
import type {
  PersonalAnalysisDriveFile,
  PersonalAnalysisProject,
  PersonalAnalysisTable,
} from '../../../types';
import { cn } from '../../ui';
import { Tabs, TabsList, TabsTrigger } from '../../ui/tabs';
import { Button } from '../../ui/button';
import { pillAccentClass, pillGhostClass } from '../../ui/pill-styles';
import {
  DataMoreMenu,
  EmptyState,
  LoadingState,
  bottomTabBarClass,
  bottomTabListClass,
  bottomTabTriggerClass,
  formatDateTime,
} from '../shared';
import {
  DATA_LIST_HEADER_ROW_CLASS,
  DATA_LIST_PAGE_ROW_CLASS,
  DataListTable,
  DataListTypeIcon,
} from '../data-list-table';
import {
  getCloudTableSourceType,
  getDriveFileMeta,
  type ListTab,
  type PagedPageInfo,
  type SelectedProject,
} from './helpers';

function HeaderAction({
  children,
  onClick,
  disabled,
  active,
  testId,
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  active?: boolean;
  testId?: string;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      data-testid={testId}
      onClick={onClick}
      className={cn(active ? pillAccentClass : pillGhostClass, 'h-8 px-3 text-xs')}
    >
      {children}
    </button>
  );
}

interface AnalysisSpaceContentListProps {
  transfer?: Omit<ComponentProps<typeof CloudTransferActions>, 'tab' | 'download'> | null;
  listTab: ListTab;
  onListTabChange: (tab: ListTab) => void;
  selectedProject: SelectedProject | null;
  selectedProjectRecord: PersonalAnalysisProject | null;
  showListLocator: boolean;
  showTableLocator: boolean;
  showFileLocator: boolean;
  tables: PersonalAnalysisTable[];
  tableSearchQuery: string;
  tablePageInfo: PagedPageInfo;
  loadingTables: boolean;
  loadingMoreTables: boolean;
  selectedTables: PersonalAnalysisTable[];
  selectedTableIdSet: Set<string>;
  singleSelectedTable: PersonalAnalysisTable | null;
  allVisibleTablesSelected: boolean;
  focusedTableId: string | null;
  driveFiles: PersonalAnalysisDriveFile[];
  driveFilePageInfo: PagedPageInfo;
  loadingDriveFiles: boolean;
  loadingMoreDriveFiles: boolean;
  selectedFiles: PersonalAnalysisDriveFile[];
  selectedFileIdSet: Set<string>;
  singleSelectedFile: PersonalAnalysisDriveFile | null;
  allVisibleFilesSelected: boolean;
  batchSelectMode: boolean;
  importingTableId: string | null;
  addingToChat: boolean;
  onStartProjectLookup: () => void;
  onLoadMoreTables: () => void;
  onLoadMoreFiles: () => void;
  onToggleBatchSelectMode: () => void;
  onPreviewFile: (file: PersonalAnalysisDriveFile) => void;
  onPreviewTable: (table: PersonalAnalysisTable) => void;
  onImportTable: (table: PersonalAnalysisTable) => void;
  onScheduleTableSync: (table: PersonalAnalysisTable) => void;
  onAddSelectedTablesToChat: () => void;
  onToggleAllVisibleFiles: () => void;
  onSelectFileRow: (fileId: string) => void;
  onToggleAllVisibleTables: () => void;
  onSelectTableRow: (tableId: string) => void;
}

export function AnalysisSpaceContentList({
  transfer,
  listTab,
  onListTabChange,
  selectedProject,
  selectedProjectRecord,
  showListLocator,
  showTableLocator,
  showFileLocator,
  tables,
  tableSearchQuery,
  tablePageInfo,
  loadingTables,
  loadingMoreTables,
  selectedTables,
  selectedTableIdSet,
  singleSelectedTable,
  allVisibleTablesSelected,
  focusedTableId,
  driveFiles,
  driveFilePageInfo,
  loadingDriveFiles,
  loadingMoreDriveFiles,
  selectedFiles,
  selectedFileIdSet,
  singleSelectedFile,
  allVisibleFilesSelected,
  batchSelectMode,
  importingTableId,
  addingToChat,
  onStartProjectLookup,
  onLoadMoreTables,
  onLoadMoreFiles,
  onToggleBatchSelectMode,
  onPreviewFile,
  onPreviewTable,
  onImportTable,
  onScheduleTableSync,
  onAddSelectedTablesToChat,
  onToggleAllVisibleFiles,
  onSelectFileRow,
  onToggleAllVisibleTables,
  onSelectTableRow,
}: AnalysisSpaceContentListProps) {
  const { t } = useTranslation();

  return (
    <section className="flex min-w-0 flex-1 flex-col bg-surface">
      <div
        className={`flex flex-shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-surface px-3 ${
          showListLocator ? 'h-12' : '!h-auto min-h-[var(--jade-toolbar)] py-1'
        }`}
        data-testid="analysis-space-content-header"
      >
        <div className="flex min-w-0 items-center gap-3">
          {selectedProjectRecord?.projectName && (
            <span className="min-w-0 truncate text-[14px] font-semibold text-text-primary">
              {selectedProjectRecord.projectName}
            </span>
          )}
          {listTab === 'tables' && !showTableLocator && (
            <div className="flex min-w-0 flex-shrink-0 items-center gap-3 text-xs font-medium text-text-muted tabular-nums">
              <span className="truncate">
                {t('analysisSpace.tableCountLoaded', {
                  count: tables.length,
                  total: tablePageInfo.total,
                })}
              </span>
              {selectedTables.length > 0 && (
                <span className="text-text-secondary">
                  {t('analysisSpace.selectedTableCount', { count: selectedTables.length })}
                </span>
              )}
              {tablePageInfo.hasMore && (
                <button
                  type="button"
                  onClick={onLoadMoreTables}
                  disabled={loadingMoreTables}
                  className="inline-flex items-center gap-1 text-accent transition-colors hover:text-accent/80 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {loadingMoreTables ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3 w-3" />
                  )}
                  {t('analysisSpace.loadMoreTables')}
                </button>
              )}
            </div>
          )}
          {listTab === 'files' && !showFileLocator && (
            <div className="flex min-w-0 flex-shrink-0 items-center gap-3 text-xs font-medium text-text-muted tabular-nums">
              <span className="truncate">
                {t('analysisSpace.fileCountLoaded', {
                  count: driveFiles.length,
                  total: driveFilePageInfo.total,
                })}
              </span>
              {selectedFiles.length > 0 && (
                <span className="text-text-secondary">
                  {t('analysisSpace.selectedFileCount', { count: selectedFiles.length })}
                </span>
              )}
              {driveFilePageInfo.hasMore && (
                <button
                  type="button"
                  onClick={onLoadMoreFiles}
                  disabled={loadingMoreDriveFiles}
                  className="inline-flex items-center gap-1 text-accent transition-colors hover:text-accent/80 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {loadingMoreDriveFiles ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3 w-3" />
                  )}
                  {t('analysisSpace.loadMoreFiles')}
                </button>
              )}
            </div>
          )}
        </div>
        {!showListLocator && (
          <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-1.5">
            {transfer && !batchSelectMode && (
              <CloudTransferActions
                key={JSON.stringify([transfer.connection, selectedProject, listTab])}
                {...transfer}
                tab={listTab}
                download={
                  listTab === 'files'
                    ? singleSelectedFile &&
                      selectedProject && {
                        ...transfer.connection,
                        spaceId: selectedProject.spaceId,
                        projectId: selectedProject.projectId,
                        kind: 'file',
                        fileId: singleSelectedFile.fileId,
                        fileName: singleSelectedFile.fileName,
                      }
                    : singleSelectedTable && {
                        ...transfer.connection,
                        kind: 'table',
                        tableId: singleSelectedTable.tableId,
                        tableName: singleSelectedTable.tableName,
                      }
                }
              />
            )}
            <HeaderAction
              testId="analysis-space-preview"
              disabled={listTab === 'files' ? !singleSelectedFile : !singleSelectedTable}
              onClick={() => {
                if (listTab === 'files') {
                  if (singleSelectedFile) onPreviewFile(singleSelectedFile);
                } else if (singleSelectedTable) {
                  onPreviewTable(singleSelectedTable);
                }
              }}
            >
              <Eye className="h-3.5 w-3.5" />
              {t('analysisSpace.preview')}
            </HeaderAction>
            <HeaderAction
              testId="analysis-space-batch-select"
              active={batchSelectMode}
              onClick={onToggleBatchSelectMode}
            >
              <ListChecks className="h-3.5 w-3.5" />
              {batchSelectMode
                ? t('analysisSpace.exitBatchSelect')
                : t('analysisSpace.batchSelect')}
            </HeaderAction>
            <DataMoreMenu
              items={[
                {
                  key: 'import-raw-table',
                  label:
                    singleSelectedTable && importingTableId === singleSelectedTable.tableId
                      ? t('analysisSpace.importing')
                      : t('analysisSpace.importNow'),
                  icon:
                    singleSelectedTable && importingTableId === singleSelectedTable.tableId ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Database className="h-3.5 w-3.5" />
                    ),
                  disabled:
                    listTab !== 'tables' || !singleSelectedTable || importingTableId !== null,
                  onClick: () => {
                    if (singleSelectedTable) {
                      onImportTable(singleSelectedTable);
                    }
                  },
                },
                {
                  key: 'schedule-sync',
                  label: t('analysisSpace.scheduleSync'),
                  icon: <RefreshCw className="h-3.5 w-3.5" />,
                  disabled: listTab !== 'tables' || !singleSelectedTable,
                  onClick: () => {
                    if (singleSelectedTable) {
                      onScheduleTableSync(singleSelectedTable);
                    }
                  },
                },
                {
                  key: 'add-to-chat',
                  label:
                    selectedTables.length > 0
                      ? `${t('analysisSpace.addToChat')} (${selectedTables.length})`
                      : t('analysisSpace.addToChat'),
                  icon: <MessageSquarePlus className="h-3.5 w-3.5" />,
                  disabled: listTab !== 'tables' || selectedTables.length === 0 || addingToChat,
                  onClick: onAddSelectedTablesToChat,
                },
              ]}
            />
          </div>
        )}
      </div>

      {showListLocator ? (
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-6">
          <EmptyState
            label={
              selectedProject ? t('analysisSpace.listNotLoaded') : t('analysisSpace.locateTitle')
            }
            description={
              selectedProject
                ? t('analysisSpace.locateTablesInProjectDesc', {
                    project: selectedProjectRecord?.projectName ?? '',
                  })
                : t('analysisSpace.locateTablesDesc')
            }
            action={
              selectedProject ? (
                <Button variant="primary" onClick={onStartProjectLookup}>
                  <ListPlus className="h-4 w-4" />
                  {t('analysisSpace.loadList')}
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <>
          <div className="min-h-0 flex-1 overflow-auto bg-surface">
            {listTab === 'files' ? (
              loadingDriveFiles ? (
                <LoadingState label={t('analysisSpace.loadingFiles')} />
              ) : driveFiles.length === 0 ? (
                <EmptyState label={t('analysisSpace.noFiles')} />
              ) : (
                <DataListTable
                  testId="cloud-file-list-table"
                  colSpan={batchSelectMode ? 5 : 4}
                  header={
                    <tr className={DATA_LIST_HEADER_ROW_CLASS}>
                      {batchSelectMode && (
                        <th className="w-11 px-3 text-center">
                          <input
                            type="checkbox"
                            checked={allVisibleFilesSelected}
                            onChange={onToggleAllVisibleFiles}
                            className="h-3.5 w-3.5 accent-accent"
                            aria-label={t('analysisSpace.selectAllFiles')}
                            title={t('analysisSpace.selectAllFiles')}
                          />
                        </th>
                      )}
                      <th className="whitespace-nowrap px-3">{t('analysisSpace.fileName')}</th>
                      <th className="w-[120px] whitespace-nowrap px-3">
                        {t('analysisSpace.fileType')}
                      </th>
                      <th className="w-[13%] whitespace-nowrap px-3">
                        {t('analysisSpace.fileSize')}
                      </th>
                      <th className="w-[21%] whitespace-nowrap px-3">
                        {t('data.columns.updatedAt')}
                      </th>
                    </tr>
                  }
                >
                  {driveFiles.map((file) => {
                    const isSelected = selectedFileIdSet.has(file.fileId);
                    const fileMeta = getDriveFileMeta(file);
                    const updatedAt = file.updatedAt ? Date.parse(file.updatedAt) : NaN;

                    return (
                      <tr
                        key={file.fileId}
                        onClick={() => onSelectFileRow(file.fileId)}
                        className={cn(
                          DATA_LIST_PAGE_ROW_CLASS,
                          isSelected ? 'bg-accent-muted' : 'hover:bg-surface-hover'
                        )}
                      >
                        {batchSelectMode && (
                          <td className="px-3 text-center">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => onSelectFileRow(file.fileId)}
                              onClick={(event) => event.stopPropagation()}
                              className="h-3.5 w-3.5 accent-accent"
                              aria-label={file.fileName}
                            />
                          </td>
                        )}
                        <td className="px-3 py-1.5">
                          <div className="flex min-w-0 items-center gap-3">
                            <span
                              className={cn(
                                'flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg',
                                fileMeta.badgeClassName
                              )}
                            >
                              <fileMeta.Icon className="h-4 w-4" />
                            </span>
                            <span className="min-w-0 truncate text-[13px] font-medium text-text-primary">
                              {file.fileName}
                            </span>
                          </div>
                        </td>
                        <td className="px-3">
                          <span
                            className={cn(
                              'inline-flex h-6 max-w-full items-center rounded-md px-2 text-xs font-medium',
                              fileMeta.badgeClassName
                            )}
                          >
                            <span className="truncate">
                              {file.extension?.toUpperCase() || fileMeta.label}
                              {file.version != null ? ` · v${file.version}` : ''}
                            </span>
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 text-[13px] font-medium tabular-nums text-text-secondary">
                          {formatByteSize(file.size, '-')}
                        </td>
                        <td className="whitespace-nowrap px-3 text-[13px] font-medium tabular-nums text-text-secondary">
                          {formatDateTime(Number.isFinite(updatedAt) ? updatedAt : null)}
                        </td>
                      </tr>
                    );
                  })}
                </DataListTable>
              )
            ) : loadingTables ? (
              <LoadingState label={t('analysisSpace.loadingTables')} />
            ) : tables.length === 0 ? (
              <EmptyState
                label={t(
                  tableSearchQuery.trim()
                    ? 'analysisSpace.noMatchingTables'
                    : 'analysisSpace.noTables'
                )}
              />
            ) : (
              <DataListTable
                testId="cloud-table-list-table"
                colSpan={batchSelectMode ? 5 : 4}
                header={
                  <tr className={DATA_LIST_HEADER_ROW_CLASS}>
                    {batchSelectMode && (
                      <th className="w-11 px-3 text-center">
                        <input
                          type="checkbox"
                          checked={allVisibleTablesSelected}
                          onChange={onToggleAllVisibleTables}
                          className="h-3.5 w-3.5 accent-accent"
                          aria-label={t('analysisSpace.selectAllTables')}
                          title={t('analysisSpace.selectAllTables')}
                        />
                      </th>
                    )}
                    <th className="whitespace-nowrap px-3">{t('analysisSpace.tableName')}</th>
                    <th className="w-[120px] whitespace-nowrap px-3">
                      {t('analysisSpace.sourceType')}
                    </th>
                    <th className="w-[13%] whitespace-nowrap px-3">{t('analysisSpace.rows')}</th>
                    <th className="w-[21%] whitespace-nowrap px-3">
                      {t('data.columns.updatedAt')}
                    </th>
                  </tr>
                }
              >
                {tables.map((table) => {
                  const isSelected = selectedTableIdSet.has(table.tableId);
                  const sourceType = getCloudTableSourceType(
                    table,
                    t('analysisSpace.unknownSourceType')
                  );
                  const kindLabel =
                    table.kind === 'base'
                      ? t('analysisSpace.kindBase')
                      : table.kind === 'analysis'
                        ? t('analysisSpace.kindAnalysis')
                        : null;
                  const updatedAt = table.updatedAt ? Date.parse(table.updatedAt) : NaN;

                  return (
                    <tr
                      key={table.tableId}
                      id={`cloud-table-row-${table.tableId}`}
                      onClick={() => onSelectTableRow(table.tableId)}
                      className={cn(
                        DATA_LIST_PAGE_ROW_CLASS,
                        isSelected
                          ? 'bg-accent-muted'
                          : table.tableId === focusedTableId
                            ? 'bg-accent-muted/60'
                            : 'hover:bg-surface-hover'
                      )}
                    >
                      {batchSelectMode && (
                        <td className="px-3 text-center">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => onSelectTableRow(table.tableId)}
                            onClick={(event) => event.stopPropagation()}
                            className="h-3.5 w-3.5 accent-accent"
                            aria-label={table.tableName}
                          />
                        </td>
                      )}
                      <td className="px-3 py-1.5">
                        <div className="flex min-w-0 items-center gap-3">
                          <DataListTypeIcon>
                            <Table2 className="h-4 w-4 text-accent" />
                          </DataListTypeIcon>
                          <span className="min-w-0 truncate text-[13px] font-medium text-text-primary">
                            {table.tableName}
                          </span>
                        </div>
                      </td>
                      <td className="px-3">
                        <span
                          className={cn(
                            'inline-flex h-6 max-w-full items-center rounded-md px-2 text-xs font-medium',
                            table.kind === 'base'
                              ? 'bg-surface-active text-text-secondary'
                              : 'bg-accent-muted text-accent'
                          )}
                        >
                          <span className="truncate">
                            {kindLabel ?? sourceType}
                            {table.version != null ? ` · v${table.version}` : ''}
                          </span>
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 text-[13px] font-medium tabular-nums text-text-secondary">
                        {typeof table.rowCount === 'number' ? table.rowCount.toLocaleString() : '-'}
                      </td>
                      <td className="whitespace-nowrap px-3 text-[13px] font-medium tabular-nums text-text-secondary">
                        {formatDateTime(Number.isFinite(updatedAt) ? updatedAt : null)}
                      </td>
                    </tr>
                  );
                })}
              </DataListTable>
            )}
          </div>
          <Tabs
            className={bottomTabBarClass}
            value={listTab}
            onValueChange={(value) => onListTabChange(value as ListTab)}
          >
            <TabsList className={bottomTabListClass} aria-label={t('analysisSpace.title')}>
              <TabsTrigger value="tables" className={bottomTabTriggerClass}>
                {t('analysisSpace.tablesTab')}
              </TabsTrigger>
              {selectedProject && (
                <TabsTrigger value="files" className={bottomTabTriggerClass}>
                  {t('analysisSpace.filesTab')}
                </TabsTrigger>
              )}
            </TabsList>
          </Tabs>
        </>
      )}
    </section>
  );
}
