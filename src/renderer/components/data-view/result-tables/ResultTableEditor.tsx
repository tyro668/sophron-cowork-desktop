import { useRestartBlocker } from '../../../utils/leave-guard';
import { useWorkspaceCopy } from '../use-workspace-copy';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Clock,
  GitFork,
  SlidersHorizontal,
  ArrowLeft,
  ArrowRight,
  Check,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  PencilLine,
  Play,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {
  getAutomationTableBindings,
  tableBindingKey,
} from '../../../../shared/automation/table-bindings';
import { isRawTableUnavailable } from '../../../../shared/contracts';
import { dataClient } from '../../../features/data/api/data-client';
import type {
  DataGroup,
  DataPipeline,
  DataRawSource,
  DataRawTable,
  DataRawTablePreview,
  DataResultTable,
  DataTableExportFormat,
} from '../../../types';
import { formatIpcError } from '../../../utils/ipc-error';
import { GlassDataGridPreview } from '../../GlassDataGridPreview';
import { GlassSelect } from '../../GlassSelect';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../ui/tabs';
import {
  pillAccentClass,
  pillGhostClass,
  pillPrimaryClass,
  pillSecondaryClass,
  roundIconButtonClass,
} from '../../ui/pill-styles';
import {
  bottomTabBarClass,
  bottomTabListClass,
  bottomTabTriggerClass,
  configFlushBodyClass,
  DataMoreMenu,
  formatDateTime,
  RAW_TABLE_PREVIEW_PAGE_SIZE,
  RawTableStatusBadge,
} from '../shared';
import { RawTableTreeSelect } from '../raw-table-tree-select';
import { ResultTableAutomations } from '../table-automations';
import {
  LineageChip,
  ResultTableSourceTypeInfoTip,
  upstreamRawNames,
  useResultTableExport,
  type ResultTableSourceType,
} from './ResultTablePrimitives';

export function ResultTableEditor(props: Parameters<typeof ResultTableRecordEditor>[0]) {
  return <ResultTableRecordEditor key={props.resultTable.id} {...props} />;
}

function ResultTableRecordEditor({
  resultTable,
  rawTables,
  rawGroups = [],
  rawSources = [],
  isRawTablesLoading,
  isBusy,
  pipelines,
  onBack,
  onSave,
  onRunPipeline,
  onDelete,
  onOpenPipeline,
}: {
  resultTable: DataResultTable;
  rawTables: DataRawTable[];
  rawGroups?: DataGroup[];
  rawSources?: DataRawSource[];
  isRawTablesLoading: boolean;
  isBusy: boolean;
  pipelines: DataPipeline[];
  onBack: () => void;
  onSave: (
    resultTable: DataResultTable,
    name: string,
    sourceRawTableId: string | null
  ) => void | Promise<void>;
  onRunPipeline: (pipeline: DataPipeline) => void | Promise<void>;
  onDelete?: (resultTable: DataResultTable) => void | Promise<void>;
  onOpenPipeline?: (pipeline: DataPipeline) => void;
}) {
  const { t } = useTranslation();
  const copy = useWorkspaceCopy();
  const [readers, setReaders] = useState<string[]>([]);
  useEffect(() => {
    let active = true;
    void Promise.resolve()
      .then(() => dataClient.listAutomations())
      .then((result) => {
        if (!active) return;
        const ref = { kind: 'result' as const, tableId: resultTable.id };
        setReaders(
          (result?.automations ?? [])
            .filter((automation) =>
              getAutomationTableBindings(automation).some(
                (binding) => tableBindingKey(binding) === tableBindingKey(ref)
              )
            )
            .map((automation) => automation.name)
        );
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [resultTable.id]);
  const [localName, setLocalName] = useState(resultTable.name);
  const [isNameEditing, setIsNameEditing] = useState(false);
  const [sourceType, setSourceType] = useState<ResultTableSourceType>(
    resultTable.sourceRawTableId ? 'copy' : 'pipeline'
  );
  const [sourceRawTableId, setSourceRawTableId] = useState(resultTable.sourceRawTableId ?? '');
  const [previewOnly, setPreviewOnly] = useState(false);
  const [activeTab, setActiveTab] = useState<'data' | 'config' | 'automation'>('config');
  const [preview, setPreview] = useState<DataRawTablePreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewPage, setPreviewPage] = useState(1);
  const [runBusy, setRunBusy] = useState(false);
  const { exportBusy, exportResultTable, canExport } = useResultTableExport();
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const [saving, setSaving] = useState(false);
  const busy = isBusy || saving || runBusy;
  const beforeTitleEdit = useRef(localName);
  const active = useRef(false);
  const request = useRef(0);
  const trimmedName = localName.trim();
  const selectedRawTable = rawTables.find((rawTable) => rawTable.id === sourceRawTableId) ?? null;
  const nextSourceRawTableId = sourceType === 'copy' ? sourceRawTableId || null : null;
  const sourceSelectionValid =
    sourceType === 'pipeline' ||
    (Boolean(sourceRawTableId) && !isRawTableUnavailable(selectedRawTable));
  useRestartBlocker(
    busy ||
      trimmedName !== resultTable.name ||
      nextSourceRawTableId !== resultTable.sourceRawTableId
  );
  const canSave = Boolean(
    trimmedName &&
    !busy &&
    sourceSelectionValid &&
    (trimmedName !== resultTable.name || nextSourceRawTableId !== resultTable.sourceRawTableId)
  );

  // The pipeline that produced this table — matched by id (name fallback for
  // dashboards loaded before relatedPipelineIds existed).
  const listedPipeline = useMemo(() => {
    for (const id of resultTable.relatedPipelineIds ?? []) {
      const found = pipelines.find((pipeline) => pipeline.id === id);
      if (found) return found;
    }
    if (resultTable.relatedPipelineIds?.length) return null;
    return (
      pipelines.find((pipeline) => resultTable.relatedPipelineNames.includes(pipeline.name)) ?? null
    );
  }, [pipelines, resultTable.relatedPipelineIds, resultTable.relatedPipelineNames]);
  // Opened from a chat link the dashboard may not have loaded pipelines yet: fetch it directly.
  const [fetchedPipeline, setFetchedPipeline] = useState<DataPipeline | null>(null);
  const firstRelatedPipelineId = resultTable.relatedPipelineIds?.[0] ?? null;
  useEffect(() => {
    setFetchedPipeline(null);
    if (listedPipeline || !firstRelatedPipelineId || !dataClient.has('getPipeline')) return;
    let active = true;
    void Promise.resolve()
      .then(() => dataClient.getPipeline(firstRelatedPipelineId))
      .then((pipeline) => {
        if (active && pipeline) setFetchedPipeline(pipeline);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [listedPipeline, firstRelatedPipelineId]);
  const relatedPipeline = listedPipeline ?? fetchedPipeline;

  const loadPreview = useCallback(
    async (page: number) => {
      if (!active.current || !dataClient.has('previewRawTable')) return;
      const seq = ++request.current;
      setPreviewLoading(true);
      setPreviewError(null);
      try {
        const result = await dataClient.previewRawTable({
          id: resultTable.id,
          limit: RAW_TABLE_PREVIEW_PAGE_SIZE,
          offset: (page - 1) * RAW_TABLE_PREVIEW_PAGE_SIZE,
        });
        if (!active.current || seq !== request.current) return;
        setPreview(result);
        setPreviewPage(page);
      } catch (err) {
        if (!active.current || seq !== request.current) return;
        setPreviewError(formatIpcError(err, String(err)));
      } finally {
        if (active.current && seq === request.current) setPreviewLoading(false);
      }
    },
    [resultTable.id]
  );

  const handleSave = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      await onSave(resultTable, trimmedName, nextSourceRawTableId);
      await loadPreview(previewPage);
    } finally {
      setSaving(false);
    }
  };

  // Header preview toggle: enter preview (data tab + reload) or exit back to
  // the config tab.
  const handlePreviewToggle = async () => {
    if (activeTab === 'data') {
      setPreviewOnly(false);
      setActiveTab('config');
      return;
    }
    setPreviewOnly(true);
    setActiveTab('data');
    await loadPreview(1);
  };

  useEffect(() => {
    active.current = true;
    setPreview(null);
    setPreviewPage(1);
    setPreviewOnly(false);
    setActiveTab('config');
    void loadPreview(1);
    return () => {
      active.current = false;
    };
  }, [loadPreview]);

  useEffect(() => {
    setLocalName(resultTable.name);
    setIsNameEditing(false);
    setSourceType(resultTable.sourceRawTableId ? 'copy' : 'pipeline');
    setSourceRawTableId(resultTable.sourceRawTableId ?? '');
  }, [resultTable.id, resultTable.name, resultTable.sourceRawTableId]);

  useEffect(() => {
    if (!isNameEditing) return;
    nameInputRef.current?.focus();
    nameInputRef.current?.select();
  }, [isNameEditing]);

  const handleRunRelatedPipeline = async () => {
    if (!relatedPipeline || busy) return;
    setRunBusy(true);
    try {
      await onRunPipeline(relatedPipeline);
      await loadPreview(previewPage);
    } finally {
      setRunBusy(false);
    }
  };

  const handleExport = (format: DataTableExportFormat) => exportResultTable(resultTable.id, format);

  const readOnly = previewOnly && activeTab === 'data';
  const exportDisabled = busy || exportBusy !== null || !canExport;

  return (
    <section className="dw-editor flex min-h-0 flex-1 flex-col">
      <div className="flex h-12 flex-shrink-0 items-center justify-between gap-3 border-b border-border-subtle bg-surface px-3">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <button
            onClick={readOnly ? () => void handlePreviewToggle() : onBack}
            className={`${pillGhostClass} h-8 px-3 text-xs`}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {t('data.resultTables.editor.back')}
          </button>
          <div className="flex min-w-0 items-center gap-2">
            <RawTableStatusBadge
              label={
                resultTable.materialized === false
                  ? t('migration.rebuild')
                  : t('data.resultTables.status.available')
              }
              tone={resultTable.materialized === false ? 'warning' : 'success'}
            />
            {isNameEditing ? (
              <input
                ref={nameInputRef}
                value={localName}
                onChange={(event) => setLocalName(event.target.value)}
                onBlur={() => setIsNameEditing(false)}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                  if (event.key === 'Enter') {
                    event.currentTarget.blur();
                  }
                  if (event.key === 'Escape') {
                    setLocalName(beforeTitleEdit.current);
                    setIsNameEditing(false);
                  }
                }}
                disabled={busy}
                maxLength={50}
                aria-label={t('data.resultTables.editor.name')}
                className="h-8 min-w-0 max-w-[18rem] truncate rounded-xl border border-accent bg-surface px-2.5 text-[14px] font-semibold text-text-primary outline-none ring-2 ring-accent/15 placeholder:text-text-muted disabled:cursor-not-allowed disabled:opacity-60"
                placeholder={t('data.resultTables.editor.title')}
              />
            ) : (
              <div
                className="flex h-8 min-w-0 max-w-[18rem] items-center truncate text-[14px] font-semibold text-text-primary"
                title={localName || t('data.resultTables.editor.title')}
              >
                {localName || t('data.resultTables.editor.title')}
              </div>
            )}
            <button
              type="button"
              hidden={readOnly}
              onClick={() => {
                beforeTitleEdit.current = localName;
                setIsNameEditing(true);
              }}
              disabled={busy || isNameEditing}
              className={`${roundIconButtonClass} h-7 w-7`}
              aria-label={t('common.edit')}
              title={t('common.edit')}
            >
              <PencilLine className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
        {readOnly ? (
          <span className="text-sm text-text-secondary">
            {preview &&
              t('data.rawSources.excel.sheetMeta', {
                rows: preview.totalRows,
                cols: preview.columns.length,
              })}
          </span>
        ) : (
          <div className="flex shrink-0 items-center gap-1.5">
            {relatedPipeline && (
              <button
                type="button"
                onClick={() => void handleRunRelatedPipeline()}
                disabled={busy}
                title={t('data.resultTables.editor.runPipelineTitle', {
                  name: relatedPipeline.name,
                })}
                className={`${pillSecondaryClass} h-8 px-3.5 text-xs`}
              >
                <Play className="h-3.5 w-3.5" />
                {runBusy
                  ? t('data.resultTables.editor.running')
                  : t('data.resultTables.editor.runPipeline')}
              </button>
            )}
            <button
              type="button"
              onClick={() => void handlePreviewToggle()}
              disabled={busy && activeTab !== 'data'}
              aria-pressed={activeTab === 'data'}
              className={`${activeTab === 'data' ? pillAccentClass : pillSecondaryClass} h-8 px-3.5 text-xs`}
            >
              {activeTab === 'data' ? (
                <EyeOff className="h-3.5 w-3.5" />
              ) : (
                <Eye className="h-3.5 w-3.5" />
              )}
              {activeTab === 'data'
                ? t('data.rawTables.actions.exitPreview')
                : t('data.rawTables.actions.preview')}
            </button>
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={!canSave}
              data-testid="result-editor-save"
              className={`${pillPrimaryClass} h-8 px-4 text-xs`}
            >
              <Check className="h-3.5 w-3.5" />
              {busy ? t('common.saving') : t('common.save')}
            </button>
            <DataMoreMenu
              items={[
                {
                  key: 'export',
                  label: t('data.resultTables.editor.export'),
                  icon: <Download className="h-3.5 w-3.5" />,
                  disabled: exportDisabled,
                  children: [
                    {
                      key: 'export-csv',
                      label: t('data.resultTables.editor.exportCsv'),
                      icon: <FileText className="h-3.5 w-3.5" />,
                      disabled: exportDisabled,
                      onClick: () => void handleExport('csv'),
                    },
                    {
                      key: 'export-xlsx',
                      label: t('data.resultTables.editor.exportExcel'),
                      icon: <Download className="h-3.5 w-3.5" />,
                      disabled: exportDisabled,
                      onClick: () => void handleExport('xlsx'),
                    },
                  ],
                },
                ...(onDelete
                  ? [
                      {
                        key: 'delete',
                        label: t('data.resultTables.danger.deleteAction'),
                        icon: <Trash2 className="h-3.5 w-3.5" />,
                        danger: true,
                        disabled: busy,
                        separatorBefore: true,
                        onClick: () => void onDelete(resultTable),
                      },
                    ]
                  : []),
              ]}
            />
          </div>
        )}
      </div>

      <Tabs
        value={activeTab}
        onValueChange={(value) => {
          if (value !== 'data') setPreviewOnly(false);
          setActiveTab(value as 'data' | 'config' | 'automation');
        }}
        className="flex min-h-0 flex-1 flex-col"
      >
        <TabsContent value="config" className={`${configFlushBodyClass} dw-result-config`}>
          <div className="grid">
            <section className="ui-group ui-form-flush bg-surface">
              <div className="ui-group-title">
                <SlidersHorizontal size={17} />
                {t('data.resultTables.sections.basic')}
              </div>
              <div className="dw-result-fields">
                <div className="ui-form-row">
                  <div className="ui-form-label items-center">
                    {t('data.resultTables.basic.nameLabel')}
                  </div>
                  <div className="ui-form-value">
                    <input
                      value={localName}
                      onChange={(event) => setLocalName(event.target.value)}
                      disabled={busy}
                      maxLength={50}
                      aria-label={t('data.resultTables.editor.name')}
                      data-testid="result-basic-name"
                      className="outline-none hover:bg-surface-hover focus:bg-surface-hover disabled:opacity-60"
                    />
                  </div>
                </div>
                <div className="ui-form-row">
                  <div className="ui-form-label items-center">
                    {t('data.resultTables.source.type')}
                  </div>
                  <div className="ui-form-value dw-result-inline-control">
                    <GlassSelect
                      ariaLabel={t('data.resultTables.source.type')}
                      value={sourceType}
                      disabled={busy}
                      onValueChange={(value) =>
                        setSourceType(value === 'copy' ? 'copy' : 'pipeline')
                      }
                      options={[
                        { value: 'pipeline', label: t('data.resultTables.source.typePipeline') },
                        { value: 'copy', label: t('data.resultTables.source.typeCopy') },
                      ]}
                      triggerClassName="min-w-0 flex-1 justify-between text-[13px] text-text-primary disabled:opacity-60"
                      contentClassName="w-[var(--radix-select-trigger-width)]"
                    />
                    <ResultTableSourceTypeInfoTip currentType={sourceType} />
                  </div>
                </div>
                {sourceType === 'copy' && (
                  <div className="ui-form-row">
                    <div className="ui-form-label items-center">
                      {t('data.resultTables.source.rawTable')}
                    </div>
                    <div className="ui-form-value">
                      <RawTableTreeSelect
                        value={sourceRawTableId}
                        rawTables={rawTables}
                        sources={rawSources}
                        groups={rawGroups}
                        loading={isRawTablesLoading}
                        disabled={busy}
                        ariaLabel={t('data.resultTables.source.rawTable')}
                        placeholder={t('data.resultTables.source.selectRawTable')}
                        loadingLabel={t('data.resultTables.editor.loadingRawTables')}
                        onValueChange={setSourceRawTableId}
                      />
                    </div>
                  </div>
                )}
              </div>
            </section>
            <section
              className="ui-group ui-form-flush bg-surface"
              aria-label={t('data.resultTables.lineage.title')}
            >
              <div className="ui-group-title">
                <GitFork size={17} />
                {copy.lineage}{' '}
                {relatedPipeline && onOpenPipeline ? (
                  <button
                    type="button"
                    onClick={() => onOpenPipeline(relatedPipeline)}
                    className={`${pillAccentClass} h-8 flex-shrink-0 px-3 text-xs`}
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    {t('data.resultTables.lineage.openPipeline')}
                  </button>
                ) : null}
              </div>
              <div className="dw-lineage" aria-label={t('data.resultTables.lineage.flowLabel')}>
                <div>
                  {upstreamRawNames(resultTable, relatedPipeline, rawTables).map((name) => (
                    <LineageChip key={name} kind={t('data.resultTables.lineage.raw')} name={name} />
                  ))}
                </div>
                <ArrowRight size={22} className="text-text-muted" />
                {!resultTable.sourceRawTableId && (
                  <>
                    <div>
                      <LineageChip
                        kind={t('data.resultTables.lineage.pipeline')}
                        name={relatedPipeline?.name ?? '—'}
                      />
                    </div>
                    <ArrowRight size={22} className="text-text-muted" />
                  </>
                )}
                <div>
                  <LineageChip
                    kind={t('data.resultTables.lineage.result')}
                    name={resultTable.name}
                    active
                  />
                  <span className="text-sm text-text-secondary">
                    {t('data.rawSources.excel.sheetMeta', {
                      rows: resultTable.rowCount,
                      cols: resultTable.columnCount,
                    })}
                  </span>
                </div>
              </div>
            </section>
            <section className="ui-group ui-form-flush bg-surface">
              <div className="ui-group-title">
                <Clock size={17} />
                {copy.readers}
                <button
                  type="button"
                  className={`${pillAccentClass} h-8 px-3 text-xs`}
                  onClick={() => setActiveTab('automation')}
                >
                  {copy.viewReaders}
                  <ArrowRight size={15} />
                </button>
              </div>
              <div className="ui-form-row">
                <div className="ui-form-value">
                  <span className="ui-flush-text">
                    {readers.length > 0
                      ? t('data.resultTables.lineage.downstreamText', {
                          count: readers.length,
                          names: readers.join('、'),
                        })
                      : t('data.resultTables.lineage.downstreamNone')}
                  </span>
                </div>
              </div>
            </section>
          </div>
        </TabsContent>
        <TabsContent value="data" className="flex min-h-0 flex-1 flex-col">
          <GlassDataGridPreview
            preview={preview}
            isLoading={previewLoading}
            error={previewError}
            currentPage={previewPage}
            onPageChange={(page) => void loadPreview(page)}
            onRetry={() => void loadPreview(previewPage)}
            labels={{
              loading: t('data.resultTables.editor.dataLoading'),
              empty: t('data.resultTables.editor.dataEmpty'),
              total: (count) => t('data.workflow.nodeDataTotal', { count }),
              errorTitle: t('data.preview.loadFailed'),
              retry: t('data.preview.retry'),
              pageSize: (count) => t('data.workflow.nodeDataPageSize', { count }),
            }}
            edgeToEdge
            plainTable
            rowHeight={42}
            headerHeight={46}
          />
        </TabsContent>
        <TabsContent value="automation" className={configFlushBodyClass}>
          <ResultTableAutomations key={resultTable.id} resultTable={resultTable} embedded grid />
        </TabsContent>
        <div className={`${bottomTabBarClass} justify-between`}>
          <TabsList className={bottomTabListClass} aria-label={t('data.tabs.resultTables')}>
            <TabsTrigger value="config" className={bottomTabTriggerClass}>
              {t('data.resultTables.editor.tabs.config')}
            </TabsTrigger>
            <TabsTrigger value="data" className={bottomTabTriggerClass}>
              {t('data.resultTables.editor.tabs.data')}
            </TabsTrigger>
            <TabsTrigger value="automation" className={bottomTabTriggerClass}>
              {t('data.resultTables.editor.tabs.automation')}
            </TabsTrigger>
          </TabsList>
          <div className="flex min-w-0 items-center gap-2 px-4 text-xs text-text-muted">
            {activeTab === 'data' && preview && (
              <span className="truncate">
                {t('data.resultTables.editor.dataMeta', {
                  rows: preview.totalRows,
                  time: formatDateTime(resultTable.updatedAt),
                })}
              </span>
            )}
            {activeTab === 'data' && !readOnly && (
              <button
                type="button"
                onClick={() => void loadPreview(previewPage)}
                disabled={previewLoading}
                className={`${roundIconButtonClass} h-7 w-7`}
                aria-label={t('data.actions.refresh')}
                title={t('data.actions.refresh')}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${previewLoading ? 'animate-spin' : ''}`} />
              </button>
            )}
          </div>
        </div>
      </Tabs>
    </section>
  );
}
