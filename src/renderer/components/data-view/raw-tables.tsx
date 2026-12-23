import { dataClient } from '../../features/data/api/data-client';
import { useWorkspaceCopy } from './use-workspace-copy';
import { TableInspector, TableListFoot } from './table-inspector';
import { FolderPlus } from 'lucide-react';
import { useAppStore } from '../../store';
import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CalendarClock,
  ChevronDown,
  CloudDownload,
  Eye,
  FileCode2,
  FolderInput,
  PencilLine,
  Plus,
  RefreshCw,
  Sparkles,
  Table2,
  Trash2,
  Workflow,
} from 'lucide-react';
import type { DataRawTable, DataGroup, DataRawSource } from '../../types';
import { isRawTableUnavailable } from '../../../shared/contracts';
import { Button } from '../ui/button';
import { Dialog } from '../ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import type { RawTableDraft } from '../../features/data/model/types';
import { RawTableAutomations } from './table-automations';
import {
  TabBarAction,
  DataMoreMenu,
  DataTableSearch,
  DataToolbarButton,
  EmptyState,
  flatToolbarRowClass,
  LoadingState,
  isMatchingSearchText,
} from './shared';
import { NormalizerManagerDialog } from './normalizer-manager-dialog';
import {
  AssignGroupDialog,
  GroupNameDialog,
  type AssignGroupTarget,
  type DataListGroup,
} from './group-ui';
import { RawTableEditorWorkbench, type RawTableEditorProps } from './raw-table-editor-workbench';
import { RawTableTree } from './raw-table-tree';
export { childDisplayName, groupBySource, mergeParts, type MergePart } from './raw-table-tree';

function RawTableAddSplitButton({
  onCreate,
  onAddFromCloud,
  createDisabled,
  disabled,
}: {
  onCreate: () => void;
  onAddFromCloud: () => void;
  createDisabled?: boolean;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <div
      className="inline-flex h-8 flex-shrink-0 items-center overflow-hidden rounded-full bg-cta text-cta-foreground shadow-soft"
      data-testid="raw-table-add-split"
    >
      <button
        type="button"
        data-testid="raw-table-add-button"
        onClick={onCreate}
        disabled={createDisabled || disabled}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && !disabled) {
            event.preventDefault();
            setOpen(true);
          }
        }}
        className="inline-flex h-full flex-shrink-0 items-center justify-center gap-1.5 rounded-l-full pl-4 pr-2.5 text-xs font-medium text-cta-foreground transition-colors hover:bg-cta-hover disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Plus className="h-3.5 w-3.5" />
        {t('data.rawTables.add')}
      </button>
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            data-testid="raw-table-add-menu-trigger"
            disabled={disabled}
            aria-label={t('data.rawTables.addMenu')}
            className="inline-flex h-full w-7 flex-shrink-0 items-center justify-center rounded-r-full pr-1 text-cta-foreground transition-colors hover:bg-cta-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" data-testid="raw-table-add-menu">
          <DropdownMenuItem
            data-testid="raw-table-add-from-cloud"
            disabled={disabled}
            className="gap-2"
            onSelect={onAddFromCloud}
          >
            <CloudDownload className="h-3.5 w-3.5" />
            {t('schedule.cloudInput.addFromCloud')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

export function RawTablesPanel({
  rawTables,
  drafts,
  groups,
  groupCounts,
  groupPages,
  totalRawTables,
  searchQuery,
  isLoading,
  onSearchChange,
  onCreate,
  onRefresh,
  onPreviewRawTable,
  onDelete,
  onDeleteAll,
  onDeleteDraft,
  onEditDraft,
  onEditRawTable,
  onCreatePipelineFromTable,
  onAiGeneratePipelineFromTable,
  onAssignToGroup,
  onRenameGroup,
  onDeleteGroup,
  onGroupPageChange,
  isCreateDisabled,
  actionId,
  sources = [],
  onOpenSource,
  onRefreshSource,
}: {
  rawTables: DataRawTable[];
  drafts: RawTableDraft[];
  groups: DataGroup[];
  groupCounts: Record<string, number>;
  groupPages: Record<string, number>;
  totalRawTables: number;
  searchQuery: string;
  isLoading: boolean;
  onSearchChange: (value: string) => void;
  onCreate: () => void;
  onRefresh: () => void;
  onPreviewRawTable: (rawTable: DataRawTable) => void;
  onDelete: (rawTable: DataRawTable) => void;
  onDeleteAll: () => void;
  onDeleteDraft: (id: string) => void;
  onEditDraft: (id: string) => void;
  onEditRawTable: (id: string) => void;
  onCreatePipelineFromTable: (rawTable: DataRawTable) => void;
  onAiGeneratePipelineFromTable?: (rawTable: DataRawTable) => void;
  onAssignToGroup: (ids: string[], target: AssignGroupTarget) => void;
  onRenameGroup: (group: DataListGroup, name: string) => void;
  onDeleteGroup: (group: DataListGroup) => void;
  onGroupPageChange: (groupKey: string, page: number) => void;
  isCreateDisabled: boolean;
  actionId: string | null;
  /** Raw-table sources; multi-member sources render as a header row with child rows (layout A). */
  sources?: DataRawSource[];
  /** `tableId`: the child last selected under this source, to preview first. */
  onOpenSource?: (source: DataRawSource, tableId?: string) => void;
  onRefreshSource?: (source: DataRawSource) => void;
}) {
  const { t } = useTranslation();
  const navigateToAutomation = useAppStore((state) => state.navigateToTableAutomation);
  const [selection, setSelection] = useState<{ id: string; groupId?: string | null } | null>(null);
  const selectedRawTableId = selection?.id ?? null;
  const [newGroup, setNewGroup] = useState(false);
  const [assignDialogOpen, setAssignDialogOpen] = useState(false);
  const [automationsOpen, setAutomationsOpen] = useState(false);
  const [normalizersOpen, setNormalizersOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<DataListGroup | null>(null);
  const filteredDrafts = useMemo(
    () => drafts.filter((draft) => isMatchingSearchText(draft.name, searchQuery)),
    [drafts, searchQuery]
  );
  const draftCount = filteredDrafts.length;
  const totalRows = totalRawTables + draftCount;
  const emptyLabel = t('data.rawTables.empty');

  const selectedDraft = drafts.find((draft) => draft.id === selectedRawTableId) ?? null;
  const selectedSource =
    selectedRawTableId?.startsWith('source:') &&
    rawTables.some((table) => table.sourceId && `source:${table.sourceId}` === selectedRawTableId)
      ? (sources.find((source) => `source:${source.id}` === selectedRawTableId) ?? null)
      : null;

  const bulkBusy = actionId === 'delete-all-raw-tables';
  const copy = useWorkspaceCopy();
  const [pending, setPending] = useState(false);
  const attention = rawTables.filter((table) => table.health || isRawTableUnavailable(table));
  const visibleTables = pending ? attention : rawTables;
  const hasRows = visibleTables.length > 0 || draftCount > 0;
  const selectedRawTable =
    visibleTables.find((table) => table.id === selectedRawTableId) ??
    (selectedDraft || selectedSource
      ? null
      : (visibleTables.find((table) => table.groupId === selection?.groupId) ??
        visibleTables[0] ??
        null));
  const selectedRowBusy =
    actionId === (selectedRawTable?.id ?? selectedRawTableId) && actionId !== null;
  const hasSelection = Boolean(selectedRawTable || selectedDraft || selectedSource);
  const lastChildBySource = useRef(new Map<string, string>());
  // Keep the list width stable when a workbook is collapsed. Only the inspector
  // follows a child; toolbar actions still target the selected source itself.
  const lastChildId = selectedSource && lastChildBySource.current.get(selectedSource.id);
  const inspectedTable = selectedSource
    ? (visibleTables.find(
        (table) => table.sourceId === selectedSource.id && table.id === lastChildId
      ) ?? visibleTables.find((table) => table.sourceId === selectedSource.id))
    : selectedRawTable;

  return (
    <div className="dw-library">
      <section className="dw-card dw-list">
        <div className={`dw-tools ${flatToolbarRowClass} justify-between`}>
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            <TabBarAction>
              <RawTableAddSplitButton
                onCreate={onCreate}
                onAddFromCloud={() => navigateToAutomation({ newRawTableName: '' })}
                createDisabled={isCreateDisabled}
                disabled={bulkBusy}
              />
            </TabBarAction>
            <DataTableSearch
              value={searchQuery}
              onChange={onSearchChange}
              placeholder={t('data.rawTables.searchPlaceholder')}
            />
            <div className="dw-filter">
              <button aria-pressed={!pending} onClick={() => setPending(false)}>
                {copy.all} {totalRows}
              </button>
              <button aria-pressed={pending} onClick={() => setPending(true)}>
                {copy.pending} {rawTables.length < totalRawTables ? `(${copy.onPage}) ` : ''}
                {attention.length + draftCount}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            {hasSelection && (
              <>
                <DataToolbarButton
                  icon={<Eye className="h-3.5 w-3.5" />}
                  label={t('data.rawTables.actions.preview')}
                  disabled={!selectedRawTable || bulkBusy}
                  onClick={() => {
                    if (selectedRawTable) {
                      onPreviewRawTable(selectedRawTable);
                    }
                  }}
                />
                <DataToolbarButton
                  icon={<PencilLine className="h-3.5 w-3.5" />}
                  label={t('data.rawTables.actions.edit')}
                  disabled={!hasSelection || bulkBusy}
                  onClick={() => {
                    if (selectedDraft) {
                      onEditDraft(selectedDraft.id);
                    } else if (selectedSource) {
                      onOpenSource?.(
                        selectedSource,
                        lastChildBySource.current.get(selectedSource.id)
                      );
                    } else if (selectedRawTable) {
                      onEditRawTable(selectedRawTable.id);
                    }
                  }}
                />
                <DataToolbarButton
                  icon={<FolderInput className="h-3.5 w-3.5" />}
                  label={t('data.groups.moveToGroup')}
                  disabled={!selectedRawTable || selectedRowBusy || bulkBusy}
                  onClick={() => {
                    if (selectedRawTable) {
                      setNewGroup(false);
                      setAssignDialogOpen(true);
                    }
                  }}
                />
              </>
            )}
            <DataToolbarButton
              icon={<FolderPlus size={16} />}
              label={t('data.groups.newGroup')}
              disabled={!selectedRawTable || bulkBusy || selectedRowBusy}
              onClick={() => {
                setNewGroup(true);
                setAssignDialogOpen(true);
              }}
            />
            <DataMoreMenu
              items={[
                {
                  key: 'create-pipeline',
                  label: t('data.rawTables.actions.createPipelineMenu'),
                  icon: <Workflow className="h-3.5 w-3.5" />,
                  disabled:
                    !selectedRawTable ||
                    isRawTableUnavailable(selectedRawTable) ||
                    bulkBusy ||
                    actionId === 'create',
                  children: [
                    {
                      key: 'create-pipeline-manual',
                      label: t('data.rawTables.actions.createPipelineManual'),
                      icon: <Workflow className="h-3.5 w-3.5" />,
                      onClick: () => {
                        if (selectedRawTable && !isRawTableUnavailable(selectedRawTable)) {
                          onCreatePipelineFromTable(selectedRawTable);
                        }
                      },
                    },
                    ...(onAiGeneratePipelineFromTable
                      ? [
                          {
                            key: 'create-pipeline-ai',
                            label: t('data.rawTables.actions.createPipelineAi'),
                            icon: <Sparkles className="h-3.5 w-3.5" />,
                            onClick: () => {
                              if (selectedRawTable && !isRawTableUnavailable(selectedRawTable)) {
                                onAiGeneratePipelineFromTable(selectedRawTable);
                              }
                            },
                          },
                        ]
                      : []),
                  ],
                },
                {
                  key: 'automations',
                  label: t('data.resultTables.automation.title'),
                  icon: <CalendarClock className="h-3.5 w-3.5" />,
                  disabled: !selectedRawTable || bulkBusy,
                  onClick: () => setAutomationsOpen(true),
                },
                {
                  key: 'normalizers',
                  label: t('data.rawTables.normalizers.menu'),
                  icon: <FileCode2 className="h-3.5 w-3.5" />,
                  disabled: bulkBusy,
                  onClick: () => setNormalizersOpen(true),
                },
                {
                  key: 'refresh',
                  label: t('data.refreshList'),
                  icon: <RefreshCw className="h-3.5 w-3.5" />,
                  disabled: bulkBusy,
                  onClick: onRefresh,
                },
                {
                  key: 'delete-selected',
                  label: t('data.rawTables.actions.delete'),
                  icon: <Trash2 className="h-3.5 w-3.5" />,
                  danger: true,
                  disabled: !hasSelection || !!selectedSource || selectedRowBusy || bulkBusy,
                  onClick: () => {
                    if (selectedDraft) {
                      onDeleteDraft(selectedDraft.id);
                    } else if (selectedRawTable) {
                      onDelete(selectedRawTable);
                    }
                  },
                },
                {
                  key: 'delete-all',
                  label: t('data.actions.deleteAll'),
                  icon: <Trash2 className="h-3.5 w-3.5" />,
                  danger: true,
                  disabled: totalRows <= 0 || bulkBusy,
                  onClick: onDeleteAll,
                },
              ]}
            />
          </div>
        </div>

        <div className="glass-table ui-table-flush flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-auto">
            {isLoading ? (
              <LoadingState label={t('data.rawTables.loading')} />
            ) : !hasRows && pending ? (
              <EmptyState
                label={emptyLabel}
                action={<Button onClick={() => setPending(false)}>{copy.all}</Button>}
              />
            ) : !hasRows ? (
              <EmptyState
                label={emptyLabel}
                icon={<Table2 className="h-6 w-6" />}
                description={t(
                  searchQuery.trim() ? 'workspaceEmpty.searchHint' : 'workspaceEmpty.rawTablesHint'
                )}
                action={
                  searchQuery.trim() ? (
                    <Button variant="secondary" onClick={() => onSearchChange('')}>
                      {t('workspaceEmpty.clearSearch')}
                    </Button>
                  ) : (
                    !isCreateDisabled && (
                      <Button
                        variant="primary"
                        onClick={onCreate}
                        disabled={bulkBusy}
                        className="shadow-soft"
                      >
                        <Plus className="h-4 w-4" />
                        {t('data.rawTables.add')}
                      </Button>
                    )
                  )
                }
              />
            ) : (
              <RawTableTree
                variant="page"
                rawTables={visibleTables}
                sources={sources}
                groups={groups}
                groupCounts={pending ? {} : groupCounts}
                groupPages={groupPages}
                onGroupPageChange={onGroupPageChange}
                drafts={isLoading ? [] : filteredDrafts}
                isLoading={isLoading}
                activeId={selectedRawTable?.id ?? selectedRawTableId}
                onActiveIdChange={(id) => {
                  const table = rawTables.find((item) => item.id === id);
                  setSelection(id ? { id, groupId: table?.groupId } : null);
                  if (table?.sourceId) lastChildBySource.current.set(table.sourceId, table.id);
                }}
                onOpenTable={(table) => onEditRawTable(table.id)}
                onOpenDraft={onEditDraft}
                onOpenSource={onOpenSource}
                onRefreshSource={onRefreshSource}
                onRenameGroup={setRenameTarget}
                onDeleteGroup={onDeleteGroup}
                actionId={actionId}
              />
            )}
          </div>
        </div>
        <TableListFoot
          count={pending ? attention.length + draftCount : totalRows}
          groups={groups.length}
        />
      </section>
      {inspectedTable && !isLoading && dataClient.has('previewRawTable') && (
        <TableInspector
          table={inspectedTable}
          group={groups.find((g) => g.id === inspectedTable.groupId)?.name}
          onEdit={() =>
            selectedSource && onOpenSource
              ? onOpenSource(selectedSource, inspectedTable.id)
              : onEditRawTable(inspectedTable.id)
          }
          onPreview={() => onPreviewRawTable(inspectedTable)}
          busy={bulkBusy || selectedRowBusy || actionId === inspectedTable.id}
        />
      )}
      <NormalizerManagerDialog open={normalizersOpen} onClose={() => setNormalizersOpen(false)} />
      <AssignGroupDialog
        startNew={newGroup}
        open={assignDialogOpen}
        onOpenChange={setAssignDialogOpen}
        groups={groups}
        currentGroupId={selectedRawTable?.groupId ?? null}
        busy={actionId === 'assign-group'}
        onSubmit={(target) => {
          if (selectedRawTable) {
            onAssignToGroup([selectedRawTable.id], target);
          }
          setAssignDialogOpen(false);
        }}
      />
      <GroupNameDialog
        open={renameTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRenameTarget(null);
        }}
        initialName={renameTarget?.name ?? ''}
        onSubmit={(name) => {
          if (renameTarget) {
            onRenameGroup(renameTarget, name);
          }
          setRenameTarget(null);
        }}
      />
      {selectedRawTable && (
        <Dialog
          open={automationsOpen}
          onOpenChange={setAutomationsOpen}
          ariaLabel={t('data.resultTables.automation.title')}
          className="w-full max-w-2xl rounded-[20px] p-6"
        >
          <RawTableAutomations
            rawTable={selectedRawTable}
            onNavigateAway={() => setAutomationsOpen(false)}
          />
          <div className="mt-4 flex justify-end">
            <Button variant="secondary" size="md" onClick={() => setAutomationsOpen(false)}>
              {t('common.close')}
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

export function RawTableEditor(props: RawTableEditorProps) {
  return <RawTableEditorWorkbench {...props} />;
}

export { RawTablePreviewDialog } from './raw-table-preview-dialog';
export { getDefaultRawTableConfig } from './raw-table-normalizer-utils';
