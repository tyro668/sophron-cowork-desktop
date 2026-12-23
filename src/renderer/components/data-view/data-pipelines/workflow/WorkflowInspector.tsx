import { formatIpcError } from '../../../../utils/ipc-error';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowRight,
  ChevronDown,
  CircleAlert,
  Clock3,
  Maximize2,
  MousePointerClick,
  PencilLine,
  Play,
  X as CloseIcon,
} from 'lucide-react';
import type {
  DataRawTable,
  DataRawTablePreview,
  DataResultTable,
  DataWorkflowEdge,
  DataWorkflowNode,
  WorkflowNodeRunStat,
} from '../../../../types';
import {
  JFLOW_STEP_UNSUPPORTED_TYPES,
  exportJflowStep,
  jflowDiagnosticToWorkflow,
  jflowStepRightAlias,
  parseJflowStep,
} from '../../../../../shared/jflow';
import type { JflowStepContext } from '../../../../../shared/jflow';
import type { WorkflowDiagnostic } from '../../../../../shared/workflow-diagnostics';
import type { DataColumnTypeInfo } from '../../../../../shared/data-field-types';
import {
  RAW_TABLE_PREVIEW_PAGE_SIZE,
  bottomTabBarClass,
  bottomTabListClass,
  bottomTabTriggerClass,
} from '../../shared';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../ui/tabs';
import { Button } from '../../../ui/button';
import { Dialog } from '../../../ui/dialog';
import { roundIconButtonClass } from '../../../ui/pill-styles';
import { dataClient } from '../../../../features/data/api/data-client';
import { useWorkflowDataContext } from '../../../../hooks/workflow-data-context';
import { WorkflowOperatorConfigPanel } from '../../WorkflowOperatorConfigPanel';
import { getOperatorCatalog } from './operator-catalog';
import { getWorkflowConfigSummary } from './workflow-summary';
import { WorkflowRunLogsPanel } from './WorkflowRunLogsPanel';
import { WorkflowInputSourceConfig } from './WorkflowInputSourceConfig';
import { WorkflowOutputConfig } from './WorkflowOutputConfig';
import { WorkflowNodeDataPager, WorkflowNodeDataPreview, WorkflowSummaryPanel } from './WorkflowUi';
import { formatWorkflowDiagnosticForUi } from './workflow-diagnostics';
import { getWorkflowFieldSourceCandidates } from './workflow-field-candidates';
import type { WorkflowInspectorTab } from './workflow-model';

const NODE_PREVIEW_PAGE_SIZES = [50, RAW_TABLE_PREVIEW_PAGE_SIZE, 200] as const;

export function WorkflowInspector({
  pipelineId,
  node,
  workflowNodes,
  workflowEdges,
  rawTables,
  isRawTablesLoading,
  resultTables,
  activeTab,
  onActiveTabChange,
  onNodeChange,
  onApplyOperatorDsl,
  isRunningOperatorDsl,
  nodeDataRefreshVersion,
  runStat,
  runRefreshKey,
  onSelectNode,
  firstZeroOutputNode,
  isPreviewStale,
  upstreamSignature,
  onPreviewToHere,
  isPreviewRunning,
}: {
  /** Owning pipeline — the logs tab lists its recorded runs. */
  pipelineId: string;
  node: DataWorkflowNode | null;
  workflowNodes: DataWorkflowNode[];
  workflowEdges: DataWorkflowEdge[];
  rawTables: DataRawTable[];
  isRawTablesLoading: boolean;
  resultTables: DataResultTable[];
  activeTab: WorkflowInspectorTab;
  onActiveTabChange: (tab: WorkflowInspectorTab) => void;
  onNodeChange: (updater: (node: DataWorkflowNode) => DataWorkflowNode) => void;
  onApplyOperatorDsl: (
    nodeId: string,
    config: Record<string, unknown>,
    memberConfigs?: Record<string, Record<string, unknown>>
  ) => Promise<void>;
  isRunningOperatorDsl: boolean;
  nodeDataRefreshVersion: number;
  runStat?: WorkflowNodeRunStat;
  /** Bumped when a run finishes — refetches the run list on the logs tab. */
  runRefreshKey?: number | string | null;
  /** Logs tab "locate failed node" — selects the node + opens its config. */
  onSelectNode?: (nodeId: string) => void;
  firstZeroOutputNode?: DataWorkflowNode | null;
  isPreviewStale?: boolean;
  /** Current draft's upstream-subgraph signature for the selected node. */
  upstreamSignature?: string | null;
  onPreviewToHere?: () => void;
  isPreviewRunning?: boolean;
}) {
  const { t } = useTranslation();
  const [operatorDsl, setOperatorDsl] = useState('');
  const [operatorDslBeforeEdit, setOperatorDslBeforeEdit] = useState('');
  const [isEditingOperatorDsl, setIsEditingOperatorDsl] = useState(false);
  const [isDslDialogOpen, setIsDslDialogOpen] = useState(false);
  const [operatorDslDiagnostics, setOperatorDslDiagnostics] = useState<WorkflowDiagnostic[]>([]);
  const [operatorDslStatus, setOperatorDslStatus] = useState<string | null>(null);
  const [operatorFieldCompletions, setOperatorFieldCompletions] = useState<string[]>([]);
  const [operatorFieldTypes, setOperatorFieldTypes] = useState<DataColumnTypeInfo[]>([]);
  const [isEditingNodeTitle, setIsEditingNodeTitle] = useState(false);
  const [nodePreviewData, setNodePreviewData] = useState<DataRawTablePreview | null>(null);
  const [nodePreviewLoading, setNodePreviewLoading] = useState(false);
  const [nodePreviewError, setNodePreviewError] = useState<string | null>(null);
  const [nodePreviewPage, setNodePreviewPage] = useState(1);
  const [nodePreviewPageSize, setNodePreviewPageSize] = useState<number>(
    RAW_TABLE_PREVIEW_PAGE_SIZE
  );
  const [nodePreviewFetchedAt, setNodePreviewFetchedAt] = useState<number | null>(null);
  const [isDataMaximized, setIsDataMaximized] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const cancelTitle = useRef(false);
  const nodeTitleInputRef = useRef<HTMLInputElement | null>(null);
  const nodePreviewRequestSeq = useRef(0);
  const operatorFieldsRequestSeq = useRef(0);
  const workflowData = useWorkflowDataContext();
  // The cache row stamps the upstream signature + generation time of the run
  // that produced it — authoritative basis for staleness and "updated at".
  // Signature-less sources (bound rawTable/output tables, pre-migration rows)
  // fall back to the loaded-workflow comparison passed in via isPreviewStale.
  const nodePreviewStale = nodePreviewData?.workflowSignature
    ? nodePreviewData.workflowSignature !== upstreamSignature
    : (isPreviewStale ?? false);
  const nodePreviewGeneratedAt = nodePreviewData?.generatedAt ?? nodePreviewFetchedAt;
  const usesOperatorDsl = Boolean(
    node && node.type !== 'output' && !JFLOW_STEP_UNSUPPORTED_TYPES.has(node.type)
  );
  const operatorFieldSourceNode = useMemo(
    () => getWorkflowFieldSourceNode(node, workflowNodes, workflowEdges),
    [node, workflowEdges, workflowNodes]
  );
  const operatorRightSourceNode = useMemo(
    () => getWorkflowRightSourceNode(node, workflowNodes, workflowEdges),
    [node, workflowEdges, workflowNodes]
  );
  // A composite (one jflow step lowered to several nodes) is edited as a whole:
  // the per-node DSL covers every member in chain order.
  const operatorStepContext = useMemo<JflowStepContext>(() => {
    if (!node) return {};
    const context: JflowStepContext = {};
    if (node.type === 'join' || node.type === 'set_op') {
      context.rightAlias = jflowStepRightAlias(node);
    }
    const composite = (node.config?.layout as { composite?: string } | undefined)?.composite;
    if (composite) {
      const group = workflowNodes.filter(
        (candidate) =>
          (candidate.config?.layout as { composite?: string } | undefined)?.composite === composite
      );
      if (group.length > 1) {
        const ids = new Set(group.map((member) => member.id));
        const next = new Map<string, string>();
        const hasUpstream = new Set<string>();
        for (const edge of workflowEdges ?? []) {
          if (ids.has(edge.sourceNodeId) && ids.has(edge.targetNodeId)) {
            next.set(edge.sourceNodeId, edge.targetNodeId);
            hasUpstream.add(edge.targetNodeId);
          }
        }
        const ordered: DataWorkflowNode[] = [];
        let cursor = group.find((member) => !hasUpstream.has(member.id))?.id;
        while (cursor && ordered.length < group.length) {
          const member = group.find((candidate) => candidate.id === cursor);
          if (!member) break;
          ordered.push(member);
          cursor = next.get(cursor);
        }
        if (ordered.length === group.length) {
          context.members = ordered.map((member) => ({
            id: member.id,
            type: member.type,
            config: member.config,
          }));
        }
      }
    }
    return context;
  }, [node, workflowEdges, workflowNodes]);
  const operatorFieldSourceCandidates = useMemo(
    () => getWorkflowFieldSourceCandidates(operatorFieldSourceNode, workflowNodes, workflowEdges),
    [operatorFieldSourceNode, workflowEdges, workflowNodes]
  );
  const formatEditorDiagnostic = useCallback(
    (diagnostic: WorkflowDiagnostic) => formatWorkflowDiagnosticForUi(diagnostic, t),
    [t]
  );

  useEffect(() => {
    if (!node || !usesOperatorDsl || isEditingOperatorDsl) return;
    const exported = exportJflowStep(node, operatorStepContext);
    setOperatorDsl(exported.text);
    setOperatorDslBeforeEdit(exported.text);
    setOperatorDslDiagnostics(
      exported.diagnostics
        .filter((diagnostic) => diagnostic.severity === 'error')
        .map(jflowDiagnosticToWorkflow(exported.text))
    );
    setOperatorDslStatus(null);
  }, [
    isEditingOperatorDsl,
    node,
    node?.config,
    node?.config?.calculations,
    node?.label,
    operatorStepContext,
    usesOperatorDsl,
  ]);

  useEffect(() => {
    const requestSeq = operatorFieldsRequestSeq.current + 1;
    operatorFieldsRequestSeq.current = requestSeq;

    if (
      !node ||
      !(usesOperatorDsl || node.type === 'output') ||
      operatorFieldSourceCandidates.length === 0
    ) {
      setOperatorFieldCompletions([]);
      setOperatorFieldTypes([]);
      return;
    }
    if (!dataClient.has('getWorkflowNodeColumns')) return;

    void (async () => {
      for (const candidate of operatorFieldSourceCandidates) {
        try {
          const input = {
            pipelineId: candidate.pipelineId,
            nodeId: candidate.id,
            nodeType: candidate.type,
            nodeConfig: candidate.config,
            workflow: workflowData.workflow,
          };
          const columns = dataClient.has('getWorkflowNodeColumnTypes')
            ? await dataClient.getWorkflowNodeColumnTypes(input)
            : (await dataClient.getWorkflowNodeColumns(input)).map((name) => ({
                name,
                type: 'text' as const,
                storageType: 'VARCHAR',
              }));
          if (requestSeq !== operatorFieldsRequestSeq.current) return;
          if (columns.length > 0) {
            setOperatorFieldCompletions(columns.map((column) => column.name));
            setOperatorFieldTypes(columns);
            return;
          }
        } catch {
          if (requestSeq !== operatorFieldsRequestSeq.current) return;
        }
      }
      if (requestSeq === operatorFieldsRequestSeq.current) {
        setOperatorFieldCompletions([]);
        setOperatorFieldTypes([]);
      }
    })();
  }, [node, operatorFieldSourceCandidates, usesOperatorDsl, workflowData]);

  useEffect(() => {
    if (!operatorDslStatus) return undefined;
    const timeoutId = window.setTimeout(() => setOperatorDslStatus(null), 3000);
    return () => window.clearTimeout(timeoutId);
  }, [operatorDslStatus]);

  useEffect(() => {
    setIsEditingNodeTitle(false);
    setIsEditingOperatorDsl(false);
    setIsDslDialogOpen(false);
    setNodePreviewPage(1);
    setNodePreviewData(null);
    setNodePreviewError(null);
    setNodePreviewFetchedAt(null);
    setIsDataMaximized(false);
  }, [node?.id]);

  useEffect(() => {
    if (activeTab === 'dsl' && !usesOperatorDsl) {
      onActiveTabChange('config');
    }
  }, [activeTab, onActiveTabChange, usesOperatorDsl]);

  useEffect(() => {
    if (activeTab !== 'data' || !node) return;
    if (!dataClient.has('previewWorkflowNode')) {
      setNodePreviewData(null);
      setNodePreviewError(t('data.workflow.nodeDataUnavailable'));
      return;
    }
    const requestSeq = nodePreviewRequestSeq.current + 1;
    nodePreviewRequestSeq.current = requestSeq;
    setNodePreviewLoading(true);
    setNodePreviewError(null);
    void dataClient
      .previewWorkflowNode({
        pipelineId: node.pipelineId,
        nodeId: node.id,
        nodeType: node.type,
        nodeConfig: node.config,
        workflow: workflowData.workflow,
        limit: nodePreviewPageSize,
        offset: (nodePreviewPage - 1) * nodePreviewPageSize,
      })
      .then((preview) => {
        if (requestSeq === nodePreviewRequestSeq.current) {
          setNodePreviewData(preview);
          setNodePreviewFetchedAt(Date.now());
        }
      })
      .catch((err) => {
        if (requestSeq === nodePreviewRequestSeq.current) {
          setNodePreviewData(null);
          setNodePreviewError(formatIpcError(err, String(err)));
        }
      })
      .finally(() => {
        if (requestSeq === nodePreviewRequestSeq.current) {
          setNodePreviewLoading(false);
        }
      });
  }, [
    activeTab,
    node,
    nodeDataRefreshVersion,
    nodePreviewPage,
    nodePreviewPageSize,
    t,
    workflowData,
  ]);

  useEffect(() => {
    if (!isEditingNodeTitle) return;
    nodeTitleInputRef.current?.focus();
    nodeTitleInputRef.current?.select();
  }, [isEditingNodeTitle]);

  const handleOperatorDslChange = useCallback(
    (value: string) => {
      setOperatorDsl(value);
      setOperatorDslStatus(null);
      setIsEditingOperatorDsl(value !== operatorDslBeforeEdit);
    },
    [operatorDslBeforeEdit]
  );

  const handleStartOperatorDslEdit = useCallback(() => {
    if (!node || !usesOperatorDsl) return;
    flushSync(() => {
      if (!isEditingOperatorDsl) {
        setOperatorDslBeforeEdit(operatorDsl);
        setOperatorDslStatus(null);
        setOperatorDslDiagnostics([]);
        setIsEditingOperatorDsl(true);
      }
      setIsDslDialogOpen(true);
      onActiveTabChange('dsl');
    });
  }, [isEditingOperatorDsl, node, onActiveTabChange, operatorDsl, usesOperatorDsl]);

  const handleCancelOperatorDslEdit = useCallback(() => {
    if (!node || !usesOperatorDsl) return;
    const nextDsl = operatorDslBeforeEdit || exportJflowStep(node, operatorStepContext).text;
    setOperatorDsl(nextDsl);
    setOperatorDslStatus(null);
    setOperatorDslDiagnostics([]);
    setIsEditingOperatorDsl(false);
    setIsDslDialogOpen(false);
  }, [node, operatorDslBeforeEdit, operatorStepContext, usesOperatorDsl]);

  const parseOperatorStep = useCallback(
    (text: string) => {
      if (!node) return null;
      const result = parseJflowStep(text, {
        ...operatorStepContext,
        expectedType: node.type,
        columns: operatorFieldTypes.length
          ? operatorFieldTypes.map((column) => ({
              name: column.name,
              type: column.storageType || column.type,
            }))
          : null,
      });
      setOperatorDslDiagnostics(result.diagnostics.map(jflowDiagnosticToWorkflow(text)));
      if (!result.config || result.diagnostics.some((d) => d.severity === 'error')) {
        setOperatorDslStatus(null);
        return null;
      }
      return { config: result.config, memberConfigs: result.memberConfigs };
    },
    [node, operatorFieldTypes, operatorStepContext]
  );

  const exportParsedStep = useCallback(
    (
      config: Record<string, unknown>,
      memberConfigs?: Record<string, Record<string, unknown>>
    ): string => {
      if (!node) return '';
      const members = operatorStepContext.members?.map((member) => ({
        ...member,
        config: (member.id && memberConfigs?.[member.id]) || member.config,
      }));
      return exportJflowStep(
        { id: node.id, type: node.type, config },
        { ...operatorStepContext, members }
      ).text;
    },
    [node, operatorStepContext]
  );

  const handleFormatOperatorDsl = useCallback(() => {
    if (!node || !usesOperatorDsl) return;
    const parsed = parseOperatorStep(operatorDsl);
    if (!parsed) return;
    setIsEditingOperatorDsl(true);
    setOperatorDsl(exportParsedStep(parsed.config, parsed.memberConfigs));
    setOperatorDslStatus(null);
  }, [exportParsedStep, node, operatorDsl, parseOperatorStep, usesOperatorDsl]);

  const handleApplyOperatorDsl = useCallback(async () => {
    if (!node || !usesOperatorDsl || !isEditingOperatorDsl || isRunningOperatorDsl) return;
    const parsed = parseOperatorStep(operatorDsl);
    if (!parsed) return;
    const nextDsl = exportParsedStep(parsed.config, parsed.memberConfigs) || operatorDsl;
    setOperatorDsl(nextDsl);
    setOperatorDslBeforeEdit(nextDsl);
    setOperatorDslStatus(t('data.workflow.operatorDslApplied'));
    setOperatorDslDiagnostics([]);
    setIsEditingOperatorDsl(false);
    setIsDslDialogOpen(false);
    setNodePreviewPage(1);
    setNodePreviewData(null);
    setNodePreviewError(null);
    await onApplyOperatorDsl(node.id, parsed.config, parsed.memberConfigs);
  }, [
    exportParsedStep,
    isEditingOperatorDsl,
    isRunningOperatorDsl,
    node,
    onApplyOperatorDsl,
    operatorDsl,
    parseOperatorStep,
    t,
    usesOperatorDsl,
  ]);

  const handleNodeTitleChange = useCallback(
    (value: string) => {
      onNodeChange((current) => ({
        ...current,
        label: value.slice(0, 50),
        updatedAt: Date.now(),
      }));
    },
    [onNodeChange]
  );

  if (!node) {
    return (
      <aside
        data-testid="inspector-empty"
        className="flex min-h-0 flex-col items-center justify-center gap-2 overflow-y-auto border-t border-border-subtle bg-surface p-3 text-xs text-text-muted"
      >
        <MousePointerClick className="h-5 w-5" aria-hidden />
        <span>{t('data.workflow.noNodeSelected')}</span>
      </aside>
    );
  }

  const catalog = getOperatorCatalog(node.type);
  const Icon = catalog.Icon;
  const summary = getWorkflowConfigSummary(node, t);
  const resolvedTab = activeTab === 'dsl' && !usesOperatorDsl ? 'config' : activeTab;
  const inspectorTabs: { id: WorkflowInspectorTab; label: string }[] = usesOperatorDsl
    ? [
        { id: 'config', label: t('data.workflow.visualConfig') },
        { id: 'dsl', label: t('data.workflow.dsl') },
        { id: 'data', label: t('data.workflow.data') },
        { id: 'logs', label: t('data.workflow.logs') },
      ]
    : [
        { id: 'config', label: t('data.workflow.visualConfig') },
        { id: 'data', label: t('data.workflow.data') },
        { id: 'logs', label: t('data.workflow.logs') },
      ];

  const highlightedColumns = getNodeProducedColumns(node);
  const statInputRows = runStat?.inputRowsByHandle
    ? Object.values(runStat.inputRowsByHandle).reduce<number>(
        (sum, count) => sum + (typeof count === 'number' ? count : 0),
        0
      )
    : (runStat?.inputRows ?? null);
  const statOutputRows = nodePreviewData?.totalRows ?? runStat?.outputRows ?? null;
  const statColumns = nodePreviewData?.columns.length ?? null;
  const hasStats = statInputRows != null || statOutputRows != null || statColumns != null;
  const formatStatCount = (value: number) => value.toLocaleString('en-US');

  return (
    <aside className="flex min-h-0 flex-col overflow-hidden border-t border-border-subtle bg-background-secondary">
      <Tabs
        value={resolvedTab}
        onValueChange={(v) => onActiveTabChange(v as WorkflowInspectorTab)}
        className="contents"
      >
        <header className="flex h-14 shrink-0 items-center gap-2.5 border-b border-border-subtle bg-surface px-4">
          <span
            className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[10px] ${catalog.colorClassName}`}
          >
            <Icon className="h-4 w-4" />
          </span>
          <div className="flex min-w-0 items-center gap-1">
            {isEditingNodeTitle ? (
              <span className="flex h-7 min-w-0 max-w-[16rem] items-center rounded-xl border border-accent/50 bg-surface px-2.5 shadow-soft ring-2 ring-accent/15">
                <input
                  ref={nodeTitleInputRef}
                  value={titleDraft}
                  maxLength={50}
                  onChange={(event) => setTitleDraft(event.target.value)}
                  onBlur={() => {
                    const title = titleDraft.trim();
                    if (!cancelTitle.current && title && title !== node.label)
                      handleNodeTitleChange(title);
                    setIsEditingNodeTitle(false);
                  }}
                  onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                    if (event.key === 'Enter' || event.key === 'Escape') {
                      event.stopPropagation();
                      cancelTitle.current = event.key === 'Escape';
                      event.currentTarget.blur();
                    }
                  }}
                  className="min-w-0 flex-1 bg-transparent text-[16px] font-semibold text-text-primary outline-none"
                />
                <span className="ml-2 text-[11px] text-text-muted">{titleDraft.length}/50</span>
              </span>
            ) : (
              <div className="min-w-0 truncate text-[16px] font-semibold text-text-primary">
                {node.label || t(catalog.labelKey)}
              </div>
            )}
            <button
              onClick={() => {
                cancelTitle.current = false;
                setTitleDraft(node.label);
                setIsEditingNodeTitle(true);
              }}
              className="inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary"
              title={t('common.edit')}
            >
              <PencilLine className="h-3.5 w-3.5" />
              <span className="sr-only">{t('common.edit')}</span>
            </button>
          </div>
          {hasStats && (
            <div
              data-testid="node-data-stats"
              className="hidden min-w-0 items-center gap-1.5 overflow-hidden whitespace-nowrap text-xs text-text-muted sm:flex"
            >
              <span className="mx-1.5 h-4 w-px flex-shrink-0 bg-border-subtle" aria-hidden />
              <span>{t('data.workflow.input')}</span>
              <span className="font-medium tabular-nums text-text-primary">
                {statInputRows != null
                  ? t('data.workflow.nodeDataRows', { count: formatStatCount(statInputRows) })
                  : '—'}
              </span>
              <ArrowRight className="h-3.5 w-3.5 flex-shrink-0 text-text-muted" aria-hidden />
              <span>{t('data.workflow.output')}</span>
              <span className="font-medium tabular-nums text-text-primary">
                {statOutputRows != null
                  ? t('data.workflow.nodeDataRows', { count: formatStatCount(statOutputRows) })
                  : '—'}
              </span>
              {statColumns != null && (
                <>
                  <span aria-hidden>·</span>
                  <span className="tabular-nums">
                    {t('data.workflow.nodeDataColumns', { count: statColumns })}
                  </span>
                </>
              )}
              {runStat?.droppedRows != null && (
                <span className="tabular-nums">
                  · {t('data.workflow.runStatDropped', { count: runStat.droppedRows })}
                </span>
              )}
              {runStat?.rejectedRows != null && (
                <span className="tabular-nums">
                  · {t('data.workflow.runStatRejected', { count: runStat.rejectedRows })}
                </span>
              )}
            </div>
          )}
          <div className="ml-auto flex min-w-0 flex-shrink-0 items-center gap-2">
            {nodePreviewStale ? (
              <span
                data-testid="node-data-stale"
                className="inline-flex h-5 flex-shrink-0 items-center gap-1 rounded-full bg-warning/15 px-2.5 text-[11px] font-medium text-warning"
              >
                <CircleAlert className="h-3 w-3" />
                {t('data.workflow.nodeDataStale')}
              </span>
            ) : null}
            {nodePreviewGeneratedAt ? (
              <span className="hidden items-center gap-1 whitespace-nowrap text-[11.5px] text-text-muted md:inline-flex">
                <Clock3 className="h-3.5 w-3.5" />
                {t('data.workflow.nodeDataUpdatedAt', {
                  time: new Date(nodePreviewGeneratedAt).toLocaleTimeString(),
                })}
              </span>
            ) : null}
            {onPreviewToHere ? (
              <button
                type="button"
                onClick={onPreviewToHere}
                disabled={isPreviewRunning}
                title={t('data.workflow.previewToThisStepHint')}
                data-testid="preview-to-here"
                className="inline-flex h-7 flex-shrink-0 items-center gap-1.5 rounded-full bg-accent-muted px-3 text-xs font-medium text-accent transition-colors hover:bg-accent/15 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                {isPreviewRunning ? t('common.loading') : t('data.workflow.previewToThisStep')}
              </button>
            ) : null}
            {resolvedTab === 'data' && nodePreviewData ? (
              <button
                type="button"
                onClick={() => setIsDataMaximized(true)}
                aria-label={t('data.workflow.previewMaximize')}
                title={t('data.workflow.previewMaximize')}
                data-testid="preview-maximize"
                className={`${roundIconButtonClass} h-7 w-7`}
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
        </header>
        <TabsContent
          value={resolvedTab}
          forceMount
          className={`min-h-0 flex-1 overflow-hidden ${
            resolvedTab === 'data' ||
            resolvedTab === 'logs' ||
            ((resolvedTab === 'config' || resolvedTab === 'dsl') &&
              (usesOperatorDsl || node.type === 'output' || node.type === 'input'))
              ? 'p-0'
              : 'p-2.5'
          }`}
        >
          {resolvedTab === 'logs' ? (
            <WorkflowRunLogsPanel
              pipelineId={pipelineId}
              node={node}
              workflowNodes={workflowNodes}
              workflowEdges={workflowEdges}
              runStat={runStat}
              refreshKey={runRefreshKey}
              onSelectNode={onSelectNode}
            />
          ) : resolvedTab === 'data' ? (
            <div className="flex h-full min-h-0 flex-col gap-2 p-3">
              {firstZeroOutputNode && nodePreviewData && nodePreviewData.totalRows === 0 ? (
                <div className="rounded-xl border border-warning/30 bg-warning/10 px-2.5 py-1.5 text-[11px] text-warning">
                  {firstZeroOutputNode.id === node?.id
                    ? t('data.workflow.firstZeroOutputHere')
                    : t('data.workflow.firstZeroOutputUpstream', {
                        name: firstZeroOutputNode.label || firstZeroOutputNode.id,
                      })}
                </div>
              ) : null}
              <div className="min-h-0 flex-1">
                <WorkflowNodeDataPreview
                  preview={nodePreviewData}
                  isLoading={nodePreviewLoading}
                  error={nodePreviewError}
                  highlightColumns={highlightedColumns}
                />
              </div>
            </div>
          ) : usesOperatorDsl ? (
            <WorkflowOperatorConfigPanel
              mode={resolvedTab === 'dsl' ? 'dsl' : 'form'}
              node={node}
              workflowNodes={workflowNodes}
              workflowEdges={workflowEdges}
              sourceNode={
                operatorFieldSourceNode
                  ? {
                      id: operatorFieldSourceNode.id,
                      type: operatorFieldSourceNode.type,
                      config: operatorFieldSourceNode.config,
                    }
                  : undefined
              }
              rightSourceNode={
                operatorRightSourceNode
                  ? {
                      id: operatorRightSourceNode.id,
                      type: operatorRightSourceNode.type,
                      config: operatorRightSourceNode.config,
                    }
                  : undefined
              }
              fieldCompletions={operatorFieldCompletions}
              fieldTypes={operatorFieldTypes}
              upstreamRowCount={nodePreviewData?.totalRows}
              operatorDsl={operatorDsl}
              stepContext={operatorStepContext}
              operatorDslStatus={operatorDslStatus}
              operatorDslDiagnostics={operatorDslDiagnostics}
              isEditingOperatorDsl={isEditingOperatorDsl}
              isDslDialogOpen={isDslDialogOpen}
              isRunningOperatorDsl={isRunningOperatorDsl}
              formatEditorDiagnostic={formatEditorDiagnostic}
              onNodeChange={onNodeChange}
              onDslChange={handleOperatorDslChange}
              onStartDslEdit={handleStartOperatorDslEdit}
              onCancelDslEdit={handleCancelOperatorDslEdit}
              onFormatDsl={handleFormatOperatorDsl}
              onApplyDsl={() => void handleApplyOperatorDsl()}
            />
          ) : node.type === 'input' ? (
            <WorkflowInputSourceConfig
              node={node}
              rawTables={rawTables}
              isLoading={isRawTablesLoading}
              onNodeChange={onNodeChange}
            />
          ) : node.type === 'output' ? (
            <WorkflowOutputConfig
              node={node}
              resultTables={resultTables}
              fieldCompletions={operatorFieldCompletions}
              onNodeChange={onNodeChange}
            />
          ) : (
            <div className="grid gap-3 p-2.5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
              <div className="grid content-start gap-3 sm:grid-cols-2">
                <SelectLike
                  label={t('data.workflow.input')}
                  value={t('data.workflow.previousOutput')}
                />
                <SelectLike label={t('data.workflow.output')} value={t(catalog.labelKey)} />
              </div>
              <WorkflowSummaryPanel
                title={t('data.workflow.summary')}
                rows={summary.primary}
                emptyText={t('data.workflow.noConfig')}
              />
            </div>
          )}
        </TabsContent>
        <div
          data-testid="inspector-tabs"
          className={`${bottomTabBarClass} min-h-11 justify-between`}
        >
          <TabsList className={bottomTabListClass}>
            {inspectorTabs.map((tab) => (
              <TabsTrigger
                key={tab.id}
                value={tab.id}
                title={tab.label}
                className={bottomTabTriggerClass}
              >
                {tab.label}
              </TabsTrigger>
            ))}
          </TabsList>
          {resolvedTab === 'data' ? (
            <div className="flex min-w-0 items-center overflow-x-auto [scrollbar-width:none]">
              <WorkflowNodeDataPager
                preview={nodePreviewData}
                currentPage={nodePreviewPage}
                onPageChange={setNodePreviewPage}
                pageSizeOptions={NODE_PREVIEW_PAGE_SIZES}
                onPageSizeChange={(size) => {
                  setNodePreviewPageSize(size);
                  setNodePreviewPage(1);
                }}
                isLoading={nodePreviewLoading}
              />
            </div>
          ) : null}
        </div>
      </Tabs>
      <Dialog
        open={isDataMaximized && Boolean(nodePreviewData)}
        onOpenChange={setIsDataMaximized}
        ariaLabel={node.label || t(catalog.labelKey)}
        className="flex h-[38rem] w-[72rem] max-w-[calc(100vw-2rem)] flex-col gap-0 overflow-hidden rounded-[20px] border border-border bg-surface p-0 shadow-elevated"
      >
        <div className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border-subtle px-5">
          <div className="min-w-0 truncate text-[15px] font-semibold text-text-primary">
            {node.label || t(catalog.labelKey)} · {t('data.workflow.data')}
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setIsDataMaximized(false)}
            title={t('common.close')}
            aria-label={t('common.close')}
          >
            <CloseIcon className="h-4 w-4" />
          </Button>
        </div>
        <div className="min-h-0 flex-1 p-4">
          <WorkflowNodeDataPreview
            preview={nodePreviewData}
            isLoading={nodePreviewLoading}
            error={nodePreviewError}
            highlightColumns={highlightedColumns}
          />
        </div>
      </Dialog>
    </aside>
  );
}

function SelectLike({ label, value }: { label: string; value: string }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-medium text-text-secondary">{label}</span>
      <button className="flex h-8 w-full items-center justify-between rounded-lg border border-border-muted bg-surface px-2 text-left text-xs font-medium text-text-secondary shadow-soft">
        <span className="truncate">{value}</span>
        <span className="flex items-center gap-2">
          <span className="h-1.5 w-1.5 rounded-full bg-accent" />
          <ChevronDown className="h-3.5 w-3.5 text-text-muted" />
        </span>
      </button>
    </label>
  );
}

function getWorkflowFieldSourceNode(
  node: DataWorkflowNode | null,
  nodes: DataWorkflowNode[],
  edges: DataWorkflowEdge[]
): DataWorkflowNode | null {
  if (!node) return null;
  const preferredHandle = node.type === 'join' || node.type === 'set_op' ? 'left' : 'input';
  const edge =
    edges.find(
      (item) => item.targetNodeId === node.id && (item.targetHandle ?? 'input') === preferredHandle
    ) ?? edges.find((item) => item.targetNodeId === node.id);
  if (!edge) return null;
  return nodes.find((item) => item.id === edge.sourceNodeId) ?? null;
}

function getWorkflowRightSourceNode(
  node: DataWorkflowNode | null,
  nodes: DataWorkflowNode[],
  edges: DataWorkflowEdge[]
): DataWorkflowNode | null {
  if (!node || (node.type !== 'join' && node.type !== 'set_op')) return null;
  const edge = edges.find((item) => item.targetNodeId === node.id && item.targetHandle === 'right');
  if (!edge) return null;
  return nodes.find((item) => item.id === edge.sourceNodeId) ?? null;
}

/** Columns the selected operator adds or rewrites, tinted in the data preview. */
function getNodeProducedColumns(node: DataWorkflowNode | null): string[] {
  if (!node) return [];
  const config = node.config ?? {};
  const names = (value: unknown, key: string) =>
    Array.isArray(value)
      ? value
          .map((entry) =>
            entry &&
            typeof entry === 'object' &&
            typeof (entry as Record<string, unknown>)[key] === 'string'
              ? ((entry as Record<string, unknown>)[key] as string)
              : ''
          )
          .filter(Boolean)
      : [];
  if (node.type === 'derive') return names(config.calculations, 'field');
  if (node.type === 'aggregate') return names(config.metrics, 'alias');
  return [];
}
