import { useRestartBlocker } from '../../../../utils/leave-guard';
import { useWorkflowHistory } from './use-workflow-history';
import { formatIpcError } from '../../../../utils/ipc-error';
import {
  detectFieldRenames,
  propagateFieldRenames,
} from '../../../../../shared/workflow-plan/field-rename';
import { useDataWorkspaceActivation } from '../../../../features/data/hooks/use-data-workspace-activation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Connection } from '@xyflow/react';
import { AlertCircle } from 'lucide-react';
import type {
  DataPipeline,
  DataRawTable,
  DataRawTablePreview,
  DataResultTable,
  DataRunPipelineInput,
  DataPipelineWorkflow,
  DataWorkflowEdge,
  DataWorkflowNode,
  DataWorkflowOperatorType,
  DataWorkflowSaveInput,
  WorkflowNodeRunStat,
} from '../../../../../shared/contracts';
import {
  applyJflowFix,
  compileWorkflowJflow,
  exportWorkflowJflow,
  type JflowCatalog,
  type JflowDiagnostic,
} from '../../../../../shared/jflow';
import { dataFieldTypeFromDuckDbType } from '../../../../../shared/data-field-types';
import { dataClient } from '../../../../features/data/api/data-client';
import { WorkflowDataContext } from '../../../../hooks/workflow-data-context';
import { useConfirmDialog } from '../../../ConfirmDialog';
import { RESULT_TABLE_INPUT_CHOICES_LIMIT, makeLocalId } from '../../shared';
import { incompleteConfigMessageKey } from '../../workflow-config-guards';
import { getNextWorkflowNodePosition } from './canvas-utils';
import { getOperatorCatalog, isWorkflowOperatorType } from './operator-catalog';
import { buildWorkflowStarterGraph } from './workflow-starter';
import { stringValue } from './workflow-summary';
import { WorkflowAiGenerateDialog } from './WorkflowAiGenerateDialog';
import { WorkflowExplainDialog } from './WorkflowExplainDialog';
import { getOperatorDefinition } from '../../../../../shared/operators';
import { WorkflowCanvas, type WorkflowRevealRequest } from './WorkflowCanvas';
import { WorkflowInspector } from './WorkflowInspector';
import { WorkflowDslDialog, WorkflowOperatorPalette } from './WorkflowUi';
import { PipelineExpectFailureBanner } from './PipelineExpectFailureBanner';
import { PipelineHeader } from './PipelineHeader';
import { PipelineStarterOverlay } from './PipelineStarterOverlay';
import { Button } from '../../../ui/button';
import { InlineBanner } from '../../../ui/inline-banner';
import {
  connectWorkflowNodes as connectWorkflowGraphNodes,
  reconnectWorkflowEdge as reconnectWorkflowGraphEdge,
  removeWorkflowEdge as removeWorkflowGraphEdge,
  removeWorkflowNode,
  synchronizeRightInputConfigs,
} from './workflow-graph-operations';
import { layoutWorkflowNodes } from './workflow-layout';
import {
  getWorkflowSaveInputSignature,
  getWorkflowUpstreamSignature,
  toWorkflowSaveInput,
  WORKFLOW_NODE_HEIGHT,
  WORKFLOW_NODE_WIDTH,
  type WorkflowInspectorTab,
} from './workflow-model';

function hasOverlappingNodes(nodes: Array<{ x: number; y: number }>): boolean {
  for (let i = 0; i < nodes.length; i += 1) {
    for (let j = i + 1; j < nodes.length; j += 1) {
      if (
        Math.abs(nodes[i].x - nodes[j].x) < WORKFLOW_NODE_WIDTH + 12 &&
        Math.abs(nodes[i].y - nodes[j].y) < WORKFLOW_NODE_HEIGHT + 8
      ) {
        return true;
      }
    }
  }
  return false;
}

export function PipelineEditor({
  pipeline,
  resultTables,
  actionId,
  runNodeStats,
  lastRunFailure,
  onBack,
  onRun,
  onWorkflowSaved,
  autoEditTitle,
}: {
  pipeline: DataPipeline;
  resultTables: DataResultTable[];
  actionId: string | null;
  runNodeStats?: WorkflowNodeRunStat[];
  lastRunFailure?: { message: string; at: number; temporary?: boolean } | null;
  onBack: () => void;
  onRun: (pipeline: DataPipeline, payload?: DataRunPipelineInput) => void | Promise<void>;
  onWorkflowSaved: () => void | Promise<void>;
  /** Opened from a create flow: start with the title in edit mode. */
  autoEditTitle?: boolean;
}) {
  const { t } = useTranslation();
  const { confirm, confirmDelete } = useConfirmDialog();
  const [workflow, setWorkflow] = useState<DataPipelineWorkflow | null>(null);
  const [savedWorkflowSignature, setSavedWorkflowSignature] = useState<string | null>(null);
  // The workflow as loaded — fallback basis for staleness on signature-less
  // resolutions (legacy caches, bound rawTable/output tables). Cache-backed
  // previews carry their own workflow_signature so saving must NOT update
  // this: stale means "config differs from what generated the preview".
  const [loadedWorkflowInput, setLoadedWorkflowInput] = useState<DataWorkflowSaveInput | null>(
    null
  );
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedNodeIds, setSelectedNodeIds] = useState<string[]>([]);
  const [activeInspectorTab, setActiveInspectorTab] = useState<WorkflowInspectorTab>('config');
  const [saving, setSaving] = useState(false);
  const [renamingPipeline, setRenamingPipeline] = useState(false);
  const [issue, setLocalError] = useState<string | { action: 'ai'; message: string } | null>(null);
  const localError = typeof issue === 'string' ? issue : issue?.message;
  const [configIssuesVisible, setConfigIssuesVisible] = useState(false);
  const [planErrorNodeIds, setPlanErrorNodeIds] = useState<Set<string>>(new Set());
  const [dslMode, setDslMode] = useState<'import' | 'export' | null>(null);
  const [dslText, setDslText] = useState('');
  const [dslError, setDslError] = useState<string | null>(null);
  const [jflowColumns, setJflowColumns] = useState<
    Record<string, Array<{ name: string; type?: string }>>
  >({});
  const [pipelineTitle, setPipelineTitle] = useState(pipeline.name);
  const [isEditingPipelineTitle, setIsEditingPipelineTitle] = useState(
    () => autoEditTitle === true
  );
  const [workflowMenuOpen, setWorkflowMenuOpen] = useState(false);
  const [aiDialogOpen, setAiDialogOpen] = useState(false);
  const [explainDialogOpen, setExplainDialogOpen] = useState(false);
  const [layoutEpoch, setLayoutEpoch] = useState(0);
  const [revealRequest, setRevealRequest] = useState<WorkflowRevealRequest | undefined>();
  const [nodeDataRefreshVersion, setNodeDataRefreshVersion] = useState(0);
  const [rawTableChoices, setRawTableChoices] = useState<DataRawTable[]>([]);
  const [rawTableChoicesLoading, setRawTableChoicesLoading] = useState(false);
  const [resultTableChoices, setResultTableChoices] = useState<DataResultTable[]>(resultTables);
  const pipelineTitleInputRef = useRef<HTMLInputElement | null>(null);
  const canvasViewportSizeRef = useRef({ width: 0, height: 0 });
  const skipPipelineTitleSaveRef = useRef(false);
  // A create flow mounts the editor already in title-edit mode; the reset
  // effect below must not cancel that on the first run.
  const skipInitialTitleResetRef = useRef(autoEditTitle === true);

  // --- Undo / redo history (design 10, B06) -------------------------------
  // Snapshot-based: every workflow change pushes the previous state; rapid
  // successive changes (e.g. drag moves) within 400ms collapse into one step.
  const { canUndo, canRedo, undo, redo, resetHistory } = useWorkflowHistory(workflow, setWorkflow);

  const activeWorkflowLoad = useRef<symbol | null>(null);
  const storedSignature = useRef<string | null>(null);
  const [externalNodeCount, setExternalNodeCount] = useState<number | null>(null);
  const loadWorkflow = useCallback(
    async (preserveDraft = false) => {
      const request = Symbol();
      activeWorkflowLoad.current = request;
      if (!dataClient.isAvailable()) return;
      setLocalError(null);
      try {
        const fetchedWorkflow = await dataClient.getPipelineWorkflow(pipeline.id);
        if (request !== activeWorkflowLoad.current) return;
        const signature = getWorkflowSaveInputSignature(fetchedWorkflow);
        if (preserveDraft) {
          setExternalNodeCount(
            signature === storedSignature.current ? null : fetchedWorkflow.nodes.length
          );
          return;
        }
        storedSignature.current = signature;
        setExternalNodeCount(null);
        // Layouts saved for the old 116px node width can overlap at 148px; re-layout
        // once on open (treated as the baseline so it does not mark the editor dirty).
        const nextWorkflow = hasOverlappingNodes(fetchedWorkflow.nodes)
          ? {
              ...fetchedWorkflow,
              nodes: layoutWorkflowNodes(
                fetchedWorkflow.nodes,
                fetchedWorkflow.edges,
                canvasViewportSizeRef.current.width || Number.POSITIVE_INFINITY
              ),
            }
          : fetchedWorkflow;
        resetHistory();
        setWorkflow(nextWorkflow);
        setSavedWorkflowSignature(getWorkflowSaveInputSignature(nextWorkflow));
        setLoadedWorkflowInput(toWorkflowSaveInput(nextWorkflow));
        const ids = new Set(nextWorkflow.nodes.map((node) => node.id));
        const firstId = nextWorkflow.nodes[0]?.id;
        setSelectedNodeIds((current) => {
          const remaining = current.filter((id) => ids.has(id));
          return remaining.length || !firstId ? remaining : [firstId];
        });
        setSelectedNodeId((current) => (current && ids.has(current) ? current : (firstId ?? null)));
      } catch (err) {
        if (request === activeWorkflowLoad.current) setLocalError(formatIpcError(err, String(err)));
      }
    },
    [pipeline.id, resetHistory]
  );

  useEffect(() => {
    setWorkflow(null);
    setSavedWorkflowSignature(null);
    setLoadedWorkflowInput(null);
    void loadWorkflow();
    return () => {
      activeWorkflowLoad.current = null;
    };
  }, [loadWorkflow]);

  useEffect(() => {
    if (skipInitialTitleResetRef.current) {
      skipInitialTitleResetRef.current = false;
      return;
    }
    setPipelineTitle(pipeline.name);
    setIsEditingPipelineTitle(false);
  }, [pipeline.id, pipeline.name]);

  useEffect(() => {
    if (!isEditingPipelineTitle) return;
    pipelineTitleInputRef.current?.focus();
    pipelineTitleInputRef.current?.select();
  }, [isEditingPipelineTitle]);

  useEffect(() => {
    setResultTableChoices(resultTables);
  }, [resultTables]);

  const loadResultTableChoices = useCallback(async () => {
    try {
      const dashboard = await dataClient.getDashboard({
        includeSummary: false,
        includePipelines: false,
        includeRawTables: false,
        includeResultTables: true,
        outputLimit: RESULT_TABLE_INPUT_CHOICES_LIMIT,
      });
      setResultTableChoices(dashboard.resultTables);
    } catch {
      // The workflow editor can still run with the already-loaded choices.
    }
  }, []);

  useEffect(() => {
    if (!dataClient.has('getDashboard')) return undefined;
    let cancelled = false;
    const loadRawTableChoices = async () => {
      setRawTableChoicesLoading(true);
      try {
        const dashboard = await dataClient.getDashboard({
          includeSummary: false,
          includePipelines: false,
          includeRawTables: true,
          includeResultTables: false,
          rawTableLimit: RESULT_TABLE_INPUT_CHOICES_LIMIT,
          rawTableSourceKind: 'all',
        });
        if (!cancelled) {
          setRawTableChoices(dashboard.rawTables);
        }
      } catch {
        if (!cancelled) {
          setRawTableChoices([]);
        }
      } finally {
        if (!cancelled) {
          setRawTableChoicesLoading(false);
        }
      }
    };
    void loadRawTableChoices();
    void loadResultTableChoices();
    return () => {
      cancelled = true;
    };
  }, [loadResultTableChoices]);

  const nodes = useMemo(() => workflow?.nodes ?? [], [workflow?.nodes]);
  const edges = useMemo(() => workflow?.edges ?? [], [workflow?.edges]);
  // The input table AI generation binds to: first enabled input node
  // with a rawTable, else the pipeline-level source binding.
  const boundRawTable = useMemo(() => {
    for (const node of nodes) {
      if (node.type !== 'input' || node.config.disabled === true) continue;
      const rawTableId =
        stringValue(node.config.rawTableId) ||
        stringValue(node.config.rawTableId) ||
        stringValue(node.config.sourceRawTableId);
      if (!rawTableId) continue;
      const name =
        stringValue(node.config.rawTableName) ||
        stringValue(node.config.name) ||
        rawTableChoices.find((table) => table.id === rawTableId)?.name ||
        rawTableId;
      return { id: rawTableId, name };
    }
    if (pipeline.sourceRawTableId) {
      return {
        id: pipeline.sourceRawTableId,
        name:
          rawTableChoices.find((table) => table.id === pipeline.sourceRawTableId)?.name ??
          pipeline.sourceRawTableId,
      };
    }
    return null;
  }, [nodes, rawTableChoices, pipeline.sourceRawTableId]);
  const workflowSaveInput = useMemo(
    () => (workflow ? toWorkflowSaveInput(workflow) : null),
    [workflow]
  );
  const workflowSignature = useMemo(
    () => (workflowSaveInput ? JSON.stringify(workflowSaveInput) : null),
    [workflowSaveInput]
  );
  // Schema inference ignores node positions — keep the draft graph handed to
  // field/type lookups referentially stable while nodes are dragged.
  const workflowStructureSignature = useMemo(
    () =>
      JSON.stringify([
        nodes.map((node) => [node.id, node.type, node.config]),
        edges.map((edge) => [
          edge.id,
          edge.sourceNodeId,
          edge.targetNodeId,
          edge.sourceHandle,
          edge.targetHandle,
        ]),
      ]),
    [nodes, edges]
  );
  const draftWorkflowInput = useMemo(
    () => workflowSaveInput,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [workflowStructureSignature]
  );
  const splitNestedAggregateRef = useRef<(nodeId: string) => void>(() => undefined);
  const splitNestedAggregate = useCallback(
    (nodeId: string) => splitNestedAggregateRef.current(nodeId),
    []
  );
  const workflowDataContext = useMemo(
    () => ({
      version: nodeDataRefreshVersion,
      workflow: draftWorkflowInput,
      splitNestedAggregate,
    }),
    [draftWorkflowInput, nodeDataRefreshVersion, splitNestedAggregate]
  );
  const isWorkflowDirty =
    Boolean(workflowSignature) &&
    Boolean(savedWorkflowSignature) &&
    workflowSignature !== savedWorkflowSignature;
  useDataWorkspaceActivation(() => {
    void loadWorkflow(isWorkflowDirty);
    void loadResultTableChoices();
  });
  const selectedNode = useMemo(
    () => nodes.find((node) => node.id === selectedNodeId) ?? nodes[0] ?? null,
    [nodes, selectedNodeId]
  );
  // The effective selection: the user's multi-select set, or the single
  // resolved node when nothing is multi-selected.
  const selectionTargets = useMemo(
    () =>
      selectedNodeIds.length > 0
        ? nodes.filter((node) => selectedNodeIds.includes(node.id))
        : selectedNode
          ? [selectedNode]
          : [],
    [nodes, selectedNodeIds, selectedNode]
  );
  const selectionIdSet = useMemo(
    () => new Set(selectionTargets.map((node) => node.id)),
    [selectionTargets]
  );
  const selectNodes = useCallback((ids: string[], primaryId?: string | null) => {
    setSelectedNodeIds(ids);
    setSelectedNodeId(primaryId ?? ids[ids.length - 1] ?? null);
  }, []);
  const selectSingleNode = useCallback((id: string | null) => {
    setSelectedNodeIds(id ? [id] : []);
    setSelectedNodeId(id);
  }, []);
  // Preview staleness compares the current upstream config against the
  // signature stamped on the cache row that produced the preview (persisted,
  // per-node, only updated for nodes that actually materialized). For
  // signature-less sources the loaded workflow stands in as the basis.
  const selectedUpstreamSignature = useMemo(
    () =>
      selectedNode && workflowSaveInput
        ? getWorkflowUpstreamSignature(workflowSaveInput, selectedNode.id)
        : null,
    [selectedNode, workflowSaveInput]
  );
  const isPreviewStale = useMemo(() => {
    if (!selectedNode || !selectedUpstreamSignature || !loadedWorkflowInput) return false;
    return (
      getWorkflowUpstreamSignature(loadedWorkflowInput, selectedNode.id) !==
      selectedUpstreamSignature
    );
  }, [selectedNode, selectedUpstreamSignature, loadedWorkflowInput]);
  const isBusy = saving || renamingPipeline || actionId === pipeline.id;
  useRestartBlocker(isWorkflowDirty || isBusy);
  const [runKind, setRunKind] = useState<'trial' | 'run' | null>(null);
  const runningKind = actionId === pipeline.id ? (runKind ?? 'trial') : null;

  useEffect(() => {
    if (!isWorkflowDirty) return undefined;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isWorkflowDirty]);

  const handleBack = useCallback(async () => {
    if (!isWorkflowDirty) {
      onBack();
      return;
    }
    const confirmed = await confirm({
      title: t('data.editor.unsavedChangesTitle'),
      message: t('data.editor.unsavedChangesMessage'),
      confirmLabel: t('data.editor.leaveWithoutSaving'),
      cancelLabel: t('common.cancel'),
    });
    if (confirmed) onBack();
  }, [confirm, isWorkflowDirty, onBack, t]);

  const savePipelineTitle = useCallback(async () => {
    if (skipPipelineTitleSaveRef.current) {
      skipPipelineTitleSaveRef.current = false;
      return;
    }
    if (!isEditingPipelineTitle || renamingPipeline) return;
    const nextTitle = pipelineTitle.trim();
    if (!nextTitle) {
      setLocalError(t('data.editor.pipelineNameRequired'));
      setPipelineTitle(pipeline.name);
      setIsEditingPipelineTitle(false);
      return;
    }
    if (nextTitle === pipeline.name) {
      setPipelineTitle(pipeline.name);
      setIsEditingPipelineTitle(false);
      return;
    }
    if (!dataClient.has('updatePipeline')) {
      setIsEditingPipelineTitle(false);
      return;
    }
    setRenamingPipeline(true);
    setLocalError(null);
    try {
      const updated = await dataClient.updatePipeline({ id: pipeline.id, name: nextTitle });
      setPipelineTitle(updated.name);
      setIsEditingPipelineTitle(false);
      await onWorkflowSaved();
    } catch (err) {
      setLocalError(formatIpcError(err, String(err)));
    } finally {
      setRenamingPipeline(false);
    }
  }, [
    isEditingPipelineTitle,
    onWorkflowSaved,
    renamingPipeline,
    t,
    pipeline.id,
    pipeline.name,
    pipelineTitle,
  ]);

  const updateSelectedNode = useCallback(
    (updater: (node: DataWorkflowNode) => DataWorkflowNode) => {
      if (!selectedNodeId) return;
      setWorkflow((current) => {
        if (!current) return current;
        const before = current.nodes.find((node) => node.id === selectedNodeId);
        const updated = before ? updater(before) : undefined;
        const next = {
          ...current,
          nodes: current.nodes.map((node) =>
            node.id === selectedNodeId && updated ? updated : node
          ),
        };
        // Renamed output fields follow into downstream configs.
        const renames =
          before && updated ? detectFieldRenames(before.type, before.config, updated.config) : [];
        return synchronizeRightInputConfigs(propagateFieldRenames(next, selectedNodeId, renames));
      });
    },
    [selectedNodeId]
  );

  const addOperator = useCallback(
    (type: DataWorkflowOperatorType, position?: { x: number; y: number }) => {
      const catalog = getOperatorCatalog(type);
      const createdAt = Date.now();
      const id = makeLocalId('node');
      selectSingleNode(id);
      setWorkflow((current) => {
        if (!current) return current;
        const fallbackPosition = getNextWorkflowNodePosition(current.nodes.length);
        const x = Math.max(0, Math.round(position?.x ?? fallbackPosition.x));
        const y = Math.max(0, Math.round(position?.y ?? fallbackPosition.y));
        const nextNode: DataWorkflowNode = {
          id,
          pipelineId: pipeline.id,
          type,
          label: t(catalog.labelKey),
          x,
          y,
          config: getOperatorDefinition(type)?.createDefaultConfig() ?? {},
          createdAt,
          updatedAt: createdAt,
        };
        return {
          ...current,
          nodes: [...current.nodes, nextNode],
        };
      });
    },
    [selectSingleNode, t, pipeline.id]
  );

  /**
   * Palette click/keyboard insertion: places the operator downstream of the
   * selected node. When the anchor has exactly one `output` edge, the new node
   * is spliced into it (anchor → new → old target); with no outgoing edge it
   * simply links anchor → new. Fan-out anchors (2+ output edges) get an
   * unconnected placement so no branch is chosen implicitly.
   */
  const addOperatorAfterSelected = useCallback(
    (type: DataWorkflowOperatorType) => {
      const catalog = getOperatorCatalog(type);
      const createdAt = Date.now();
      const id = makeLocalId('node');
      const ports = getOperatorDefinition(type)?.ports ?? { inputs: ['input'], outputs: [] };
      const primaryInput = ports.inputs[0];
      selectSingleNode(id);
      setActiveInspectorTab('config');
      setWorkflow((current) => {
        if (!current) return current;
        const anchor = current.nodes.find((node) => node.id === selectedNode?.id) ?? null;
        const anchorOutputs = anchor
          ? (getOperatorDefinition(anchor.type)?.ports.outputs ?? [])
          : [];
        const outEdges = anchor
          ? current.edges.filter(
              (edge) =>
                edge.sourceNodeId === anchor.id && (edge.sourceHandle ?? 'output') === 'output'
            )
          : [];
        const spliceEdge = outEdges.length === 1 ? outEdges[0] : undefined;
        const spliceTarget = spliceEdge
          ? current.nodes.find((node) => node.id === spliceEdge.targetNodeId)
          : undefined;
        const canLink = Boolean(anchor && primaryInput && anchorOutputs.includes('output'));
        // Splicing requires the new node to re-emit on `output`; a sink added
        // mid-chain would otherwise sever the existing downstream edge.
        const canSplice = Boolean(spliceEdge && ports.outputs.includes('output'));

        const fallback = getNextWorkflowNodePosition(current.nodes.length);
        const x = Math.max(
          0,
          Math.round(
            anchor && spliceTarget ? anchor.x + WORKFLOW_NODE_WIDTH + 52 : (anchor?.x ?? fallback.x)
          )
        );
        const y = Math.max(
          0,
          Math.round(
            anchor && spliceTarget
              ? anchor.y
              : anchor
                ? anchor.y + WORKFLOW_NODE_HEIGHT + 56
                : fallback.y
          )
        );
        const nextNode: DataWorkflowNode = {
          id,
          pipelineId: pipeline.id,
          type,
          label: t(catalog.labelKey),
          x,
          y,
          config: getOperatorDefinition(type)?.createDefaultConfig() ?? {},
          createdAt,
          updatedAt: createdAt,
        };
        // Splicing: push the downstream chain right so the new node gets its own slot.
        let baseNodes = current.nodes;
        if (spliceTarget && spliceTarget.x < x + WORKFLOW_NODE_WIDTH + 52) {
          const shift = x + WORKFLOW_NODE_WIDTH + 52 - spliceTarget.x;
          const downstream = new Set<string>([spliceTarget.id]);
          const queue = [spliceTarget.id];
          while (queue.length > 0) {
            const from = queue.shift()!;
            for (const edge of current.edges) {
              if (edge.sourceNodeId === from && !downstream.has(edge.targetNodeId)) {
                downstream.add(edge.targetNodeId);
                queue.push(edge.targetNodeId);
              }
            }
          }
          baseNodes = current.nodes.map((node) =>
            downstream.has(node.id) ? { ...node, x: node.x + shift } : node
          );
        }
        let next: DataPipelineWorkflow = { ...current, nodes: [...baseNodes, nextNode] };
        if (canLink && anchor && (canSplice || outEdges.length <= 1)) {
          const newEdge = (targetNodeId: string, targetHandle: string): DataWorkflowEdge => ({
            id: makeLocalId('edge'),
            pipelineId: pipeline.id,
            sourceNodeId: anchor.id,
            targetNodeId,
            sourceHandle: 'output',
            targetHandle,
            createdAt,
          });
          if (spliceEdge && canSplice) {
            next = removeWorkflowGraphEdge(next, spliceEdge.id);
            next = connectWorkflowGraphNodes(
              next,
              {
                sourceNodeId: anchor.id,
                targetNodeId: id,
                sourceHandle: 'output',
                targetHandle: primaryInput!,
              },
              newEdge(id, primaryInput!)
            );
            next = connectWorkflowGraphNodes(
              next,
              {
                sourceNodeId: id,
                targetNodeId: spliceEdge.targetNodeId,
                sourceHandle: 'output',
                targetHandle: spliceEdge.targetHandle ?? 'input',
              },
              {
                ...newEdge(spliceEdge.targetNodeId, spliceEdge.targetHandle ?? 'input'),
                sourceNodeId: id,
              }
            );
          } else {
            next = connectWorkflowGraphNodes(
              next,
              {
                sourceNodeId: anchor.id,
                targetNodeId: id,
                sourceHandle: 'output',
                targetHandle: primaryInput!,
              },
              newEdge(id, primaryInput!)
            );
          }
        }
        // Connected insertions re-run the auto-layout so the chain stays readable
        // (no overlapping nodes or detours after splicing).
        if (next.edges.length === current.edges.length) return next;
        return {
          ...next,
          nodes: layoutWorkflowNodes(
            next.nodes,
            next.edges,
            canvasViewportSizeRef.current.width || Number.POSITIVE_INFINITY
          ),
        };
      });
      setRevealRequest((current) => ({ nodeId: id, epoch: (current?.epoch ?? 0) + 1 }));
    },
    [selectedNode, selectSingleNode, t, pipeline.id]
  );

  // Empty-canvas starter: input → filter → output as an unsaved draft so the
  // user reviews/adjusts before persisting.
  const applyStarterTemplate = useCallback(() => {
    setWorkflow((current) => {
      if (!current || current.nodes.length > 0) return current;
      const graph = buildWorkflowStarterGraph({
        summaryLabels: {
          derive: t(getOperatorCatalog('derive').labelKey),
          aggregate: t(getOperatorCatalog('aggregate').labelKey),
          sort: t(getOperatorCatalog('sort').labelKey),
        },
        pipelineId: pipeline.id,
        sourceRawTableId: boundRawTable?.id ?? null,
        sourceName: boundRawTable?.name ?? null,
        resultTableName: t('data.workflow.starterOutputName', { name: pipeline.name }),
        labels: {
          input: t(getOperatorCatalog('input').labelKey),
          filter: t(getOperatorCatalog('filter').labelKey),
          output: t(getOperatorCatalog('output').labelKey),
        },
      });
      selectSingleNode(graph.nodes[1]?.id ?? null);
      setActiveInspectorTab('config');
      return {
        ...current,
        nodes: layoutWorkflowNodes(
          graph.nodes,
          graph.edges,
          canvasViewportSizeRef.current.width || Infinity
        ),
        edges: graph.edges,
      };
    });
  }, [boundRawTable, selectSingleNode, t, pipeline.id, pipeline.name]);

  /**
   * Auto-layout: relayers the whole canvas (wrapping rows to the pane width so
   * the flow reads at 100% zoom), then lets RF refit the viewport — fitView's
   * maxZoom cap keeps 100% whenever the wrapped layout already fits.
   */
  const tidyCanvas = useCallback(() => {
    setWorkflow((current) =>
      current
        ? {
            ...current,
            nodes: layoutWorkflowNodes(
              current.nodes,
              current.edges,
              canvasViewportSizeRef.current.width || Number.POSITIVE_INFINITY
            ),
          }
        : current
    );
    setLayoutEpoch((current) => current + 1);
  }, []);

  const moveNode = useCallback((nodeId: string, x: number, y: number) => {
    setWorkflow((current) => {
      if (!current) return current;
      return {
        ...current,
        nodes: current.nodes.map((node) =>
          node.id === nodeId
            ? {
                ...node,
                x,
                y,
                updatedAt: Date.now(),
              }
            : node
        ),
      };
    });
  }, []);

  const connectNodes = useCallback(
    (
      sourceNodeId: string,
      targetNodeId: string,
      sourceHandle = 'output',
      targetHandle = 'input'
    ) => {
      if (sourceNodeId === targetNodeId) return;
      setWorkflow((current) => {
        if (!current) return current;
        return connectWorkflowGraphNodes(
          current,
          { sourceNodeId, targetNodeId, sourceHandle, targetHandle },
          {
            id: makeLocalId('edge'),
            pipelineId: pipeline.id,
            sourceNodeId,
            targetNodeId,
            sourceHandle,
            targetHandle,
            createdAt: Date.now(),
          }
        );
      });
    },
    [pipeline.id]
  );
  const reconnectWorkflowEdge = useCallback((edgeId: string, connection: Connection) => {
    if (!connection.source || !connection.target || connection.source === connection.target) return;
    setWorkflow((current) => {
      if (!current) return current;
      return reconnectWorkflowGraphEdge(current, edgeId, {
        sourceNodeId: connection.source,
        targetNodeId: connection.target,
        sourceHandle: connection.sourceHandle,
        targetHandle: connection.targetHandle,
      });
    });
  }, []);
  const removeWorkflowEdge = useCallback((edgeId: string) => {
    setWorkflow((current) => {
      if (!current) return current;
      return removeWorkflowGraphEdge(current, edgeId);
    });
  }, []);

  const duplicateSelectedNode = useCallback(() => {
    if (!selectedNode) return;
    const now = Date.now();
    const id = makeLocalId('node');
    const nextNode: DataWorkflowNode = {
      ...selectedNode,
      id,
      pipelineId: pipeline.id,
      label: `${selectedNode.label} ${t('data.workflow.copySuffix')}`,
      x: selectedNode.x + 48,
      y: selectedNode.y + 48,
      config: cloneWorkflowNodeConfig(selectedNode.config),
      createdAt: now,
      updatedAt: now,
    };
    setWorkflow((current) =>
      current
        ? {
            ...current,
            nodes: [...current.nodes, nextNode],
          }
        : current
    );
    selectSingleNode(id);
    setActiveInspectorTab('config');
  }, [selectedNode, selectSingleNode, t, pipeline.id]);

  const toggleSelectedNodeDisabled = useCallback(() => {
    if (selectionTargets.length === 0) return;
    // Any enabled target → disable the whole set; all disabled → re-enable all.
    const nextDisabled = selectionTargets.some((node) => node.config.disabled !== true);
    setWorkflow((current) => {
      if (!current) return current;
      return {
        ...current,
        nodes: current.nodes.map((node) => {
          if (!selectionIdSet.has(node.id)) return node;
          const nextConfig = { ...node.config };
          if (nextDisabled) {
            nextConfig.disabled = true;
          } else {
            delete nextConfig.disabled;
          }
          return {
            ...node,
            config: nextConfig,
            updatedAt: Date.now(),
          };
        }),
      };
    });
  }, [selectionIdSet, selectionTargets]);

  const deleteSelectedNode = useCallback(async () => {
    if (selectionTargets.length === 0) return;
    const confirmed = await confirmDelete({
      message:
        selectionTargets.length === 1
          ? t('data.workflow.deleteOperatorConfirm', { name: selectionTargets[0].label })
          : t('data.workflow.deleteOperatorsConfirm', { count: selectionTargets.length }),
    });
    if (!confirmed) return;
    setWorkflow((current) => {
      if (!current) return current;
      return selectionTargets.reduce((next, node) => removeWorkflowNode(next, node.id), current);
    });
    setSelectedNodeIds((current) => current.filter((id) => !selectionIdSet.has(id)));
    setSelectedNodeId((current) => (current && selectionIdSet.has(current) ? null : current));
  }, [confirmDelete, selectionIdSet, selectionTargets, t]);

  // Keyboard: Ctrl/Cmd+Z undo, Ctrl+Y / Ctrl/Cmd+Shift+Z redo, Delete removes the
  // selection. Ignored while typing in inputs or editors.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.isContentEditable ||
          ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
          target.closest('[role="dialog"], .cm-editor, .monaco-editor'))
      ) {
        return;
      }
      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if (mod && key === 'z' && !event.shiftKey) {
        event.preventDefault();
        undo();
      } else if (mod && (key === 'y' || (key === 'z' && event.shiftKey))) {
        event.preventDefault();
        redo();
      } else if (!mod && (event.key === 'Delete' || event.key === 'Backspace')) {
        if (selectionTargets.length === 0) return;
        event.preventDefault();
        void deleteSelectedNode();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [deleteSelectedNode, redo, selectionTargets.length, undo]);

  /**
   * Runs the shared plan validation (graph + propagated schemas) and marks the
   * offending nodes red on the canvas. Returns the first error message, or
   * null when the plan is clean or validation itself could not run.
   */
  const flagPlanDiagnostics = useCallback(
    async (saveInput: DataWorkflowSaveInput): Promise<string | null> => {
      if (!dataClient.has('validatePipelineWorkflowPlan')) return null;
      try {
        const diagnostics = await dataClient.validatePipelineWorkflowPlan(pipeline.id, saveInput);
        const errorNodeIds = new Set(
          diagnostics
            .filter((item) => item.severity === 'error' && item.nodeId)
            .map((item) => item.nodeId as string)
        );
        // Diagnostics carry scoped ids (<pipelineId>__<id>); match canvas ids both ways.
        const canvasIds = new Set<string>();
        for (const node of nodes) {
          for (const id of errorNodeIds) {
            if (node.id === id || node.id.endsWith(`__${id}`) || id.endsWith(`__${node.id}`)) {
              canvasIds.add(node.id);
              break;
            }
          }
        }
        setPlanErrorNodeIds(canvasIds);
        const firstError = diagnostics.find((item) => item.severity === 'error');
        if (firstError && canvasIds.size > 0) {
          selectSingleNode([...canvasIds][0]);
        }
        return firstError?.message ?? null;
      } catch {
        return null;
      }
    },
    [nodes, selectSingleNode, pipeline.id]
  );

  const saveWorkflow = useCallback(async (): Promise<DataPipelineWorkflow | null> => {
    if (!workflow || !dataClient.isAvailable()) return null;
    const submittedSignature = getWorkflowSaveInputSignature(workflow);
    setSaving(true);
    setLocalError(null);
    try {
      const saved = await dataClient.savePipelineWorkflow(
        pipeline.id,
        toWorkflowSaveInput(workflow)
      );
      const savedSignature = getWorkflowSaveInputSignature(saved);
      setWorkflow((current) =>
        current && getWorkflowSaveInputSignature(current) !== submittedSignature ? current : saved
      );
      storedSignature.current = savedSignature;
      setExternalNodeCount(null);
      setSavedWorkflowSignature(savedSignature);
      const remapSavedId = (current: string | null): string | null => {
        if (!current) return saved.nodes[0]?.id ?? null;
        return (
          saved.nodes.find((node) => node.id === current || node.id.endsWith(`__${current}`))?.id ??
          current
        );
      };
      setSelectedNodeId(remapSavedId);
      setSelectedNodeIds(
        (current) => current.map((id) => remapSavedId(id) ?? id).filter(Boolean) as string[]
      );
      await onWorkflowSaved();
      return saved;
    } catch (err) {
      setLocalError(formatIpcError(err, String(err)));
      void flagPlanDiagnostics(toWorkflowSaveInput(workflow));
      return null;
    } finally {
      setSaving(false);
    }
  }, [onWorkflowSaved, pipeline.id, workflow, flagPlanDiagnostics]);

  const [persistedNodeStats, setPersistedNodeStats] = useState<WorkflowNodeRunStat[]>([]);
  useEffect(() => {
    let cancelled = false;
    if (dataClient.has('getPipelineNodeStats')) {
      void dataClient
        .getPipelineNodeStats(pipeline.id)
        .then((stats) => {
          if (!cancelled) setPersistedNodeStats(stats);
        })
        .catch(() => undefined);
    }
    return () => {
      cancelled = true;
    };
  }, [pipeline.id]);

  const runStatsByNode = useMemo(() => {
    const map = new Map<string, WorkflowNodeRunStat>();
    // In-session run stats take precedence over the persisted previous run.
    for (const stat of persistedNodeStats) map.set(stat.nodeId, stat);
    for (const stat of runNodeStats ?? []) map.set(stat.nodeId, stat);
    return map;
  }, [runNodeStats, persistedNodeStats]);

  // Structured expect-failure card: the executor names the offending node and
  // the violation counts in the failure message; this run's stats — persisted
  // for real runs, returned in-band for temporary runs — carry the samples.
  // Design 4.5: inputs bound to a table that is no longer present in its source.
  const missingSourceInputs = useMemo(
    () =>
      nodes.flatMap((node) => {
        if (node.type !== 'input' || node.config.allowMissingSourceMember === true) return [];
        const ref = typeof node.config.rawTableId === 'string' ? node.config.rawTableId : '';
        const table = ref
          ? rawTableChoices.find((candidate) => candidate.id === ref || candidate.name === ref)
          : undefined;
        return table?.memberStatus === 'missing' ? [{ node, table }] : [];
      }),
    [nodes, rawTableChoices]
  );
  const failedExpectRun = useMemo(() => {
    if (!lastRunFailure) return null;
    const match = /Expect failed at node ([^:]+): (.+)$/.exec(lastRunFailure.message);
    if (!match) return null;
    const [, nodeId, detail] = match;
    const stat = runStatsByNode.get(nodeId);
    return {
      nodeId,
      detail,
      stat: stat?.nodeType === 'expect' ? stat : undefined,
      node: nodes.find((item) => item.id === nodeId) ?? null,
    };
  }, [lastRunFailure, nodes, runStatsByNode]);
  const failedExpectSummary = useMemo(() => {
    if (!failedExpectRun) return null;
    const nodeLabel = failedExpectRun.node?.label ?? failedExpectRun.nodeId;
    const rowsMatch = /(\d+) of (\d+) row/.exec(failedExpectRun.detail);
    if (rowsMatch) {
      return t('data.workflow.expectFailureRows', {
        node: nodeLabel,
        rejected: Number(rowsMatch[1]),
        total: Number(rowsMatch[2]),
      });
    }
    const countMatch = /row count (\d+) does not satisfy rows (\S+) (\d+)/.exec(
      failedExpectRun.detail
    );
    if (countMatch) {
      return t('data.workflow.expectFailureRowCount', {
        node: nodeLabel,
        total: Number(countMatch[1]),
        op: countMatch[2],
        value: Number(countMatch[3]),
      });
    }
    return `${nodeLabel}: ${failedExpectRun.detail}`;
  }, [failedExpectRun, t]);
  const [expectCardDismissedAt, setExpectCardDismissedAt] = useState<number | null>(null);
  const [expectSampleOpen, setExpectSampleOpen] = useState(false);
  const [expectDetailsOpen, setExpectDetailsOpen] = useState(false);
  const expectSamplePreview = useMemo<DataRawTablePreview | null>(() => {
    const sample = failedExpectRun?.stat?.sample;
    if (!sample?.length) return null;
    const columns = [...new Set(sample.flatMap((row) => Object.keys(row)))];
    const columnTypes = columns.map((name) => {
      const first = sample
        .map((row) => row[name])
        .find((value) => value !== null && value !== undefined);
      const storageType =
        typeof first === 'number'
          ? Number.isInteger(first)
            ? 'BIGINT'
            : 'DOUBLE'
          : typeof first === 'boolean'
            ? 'BOOLEAN'
            : 'VARCHAR';
      return { name, type: dataFieldTypeFromDuckDbType(storageType), storageType };
    });
    return {
      columns,
      columnTypes,
      rows: sample as Record<string, string | number | boolean | null>[],
      fileCount: 1,
      limit: sample.length,
      offset: 0,
      totalRows: failedExpectRun?.stat?.rejectedRows ?? sample.length,
    };
  }, [failedExpectRun]);

  const invalidNodeIds = useMemo(() => {
    const ids = new Set(planErrorNodeIds);
    if (!configIssuesVisible) return ids;
    nodes.filter((node) => incompleteConfigMessageKey(node)).forEach((n) => ids.add(n.id));
    return ids;
  }, [nodes, configIssuesVisible, planErrorNodeIds]);

  const flagIncompleteNodes = useCallback(
    (nodeList: DataWorkflowNode[]): string | null => {
      const firstInvalid = nodeList.find((node) => incompleteConfigMessageKey(node));
      setConfigIssuesVisible(Boolean(firstInvalid));
      if (firstInvalid) selectSingleNode(firstInvalid.id);
      return firstInvalid ? incompleteConfigMessageKey(firstInvalid) : null;
    },
    [selectSingleNode]
  );

  const validateWorkflowBeforeRun = useCallback(() => {
    if (!workflowSaveInput) return false;
    const incompleteMessageKey = flagIncompleteNodes(nodes);
    if (incompleteMessageKey) {
      setLocalError(t(incompleteMessageKey));
      return false;
    }
    setLocalError(null);
    return true;
  }, [nodes, t, workflowSaveInput, flagIncompleteNodes]);

  const handleTrialRun = useCallback(async () => {
    if (!workflowSaveInput || !validateWorkflowBeforeRun()) return;
    const planError = await flagPlanDiagnostics(workflowSaveInput);
    if (planError) {
      setLocalError(planError);
      return;
    }
    setRunKind('trial');
    try {
      await onRun(pipeline, {
        workflow: workflowSaveInput,
        outputMode: 'temporary',
      });
    } finally {
      setRunKind(null);
    }
    setNodeDataRefreshVersion((current) => current + 1);
  }, [onRun, pipeline, validateWorkflowBeforeRun, workflowSaveInput, flagPlanDiagnostics]);

  /**
   * "Preview up to this step": runs a temporary execution scoped to the
   * selected node's upstream subgraph, appending a synthetic output sink so
   * only the ancestors needed for the preview are materialized. Nothing is
   * committed — temp caches expire on their own.
   */
  const previewNodeToHere = useCallback(async () => {
    if (!workflowSaveInput || !selectedNode || !workflow) return;
    const upstream = new Set<string>([selectedNode.id]);
    const pending = [selectedNode.id];
    while (pending.length > 0) {
      const nodeId = pending.pop()!;
      for (const edge of edges) {
        if (edge.targetNodeId === nodeId && !upstream.has(edge.sourceNodeId)) {
          upstream.add(edge.sourceNodeId);
          pending.push(edge.sourceNodeId);
        }
      }
    }
    const scopedNodes = workflowSaveInput.nodes.filter((node) => upstream.has(node.id));
    const scopedEdges = workflowSaveInput.edges.filter(
      (edge) => upstream.has(edge.sourceNodeId) && upstream.has(edge.targetNodeId)
    );
    const previewInput: DataWorkflowSaveInput = {
      nodes: [...scopedNodes],
      edges: [...scopedEdges],
    };
    if (selectedNode.type !== 'output') {
      const sinkId = makeLocalId('preview_sink');
      previewInput.nodes.push({
        id: sinkId,
        type: 'output',
        label: t('data.workflow.previewToThisStep'),
        x: 0,
        y: 0,
        config: {},
      });
      previewInput.edges.push({
        id: makeLocalId('edge'),
        sourceNodeId: selectedNode.id,
        targetNodeId: sinkId,
        sourceHandle: 'output',
        targetHandle: 'input',
      });
    }
    const incompleteMessageKey = flagIncompleteNodes(nodes.filter((node) => upstream.has(node.id)));
    if (incompleteMessageKey) {
      setLocalError(t(incompleteMessageKey));
      return;
    }
    setLocalError(null);
    const planError = await flagPlanDiagnostics(previewInput);
    if (planError) {
      setLocalError(planError);
      return;
    }
    await onRun(pipeline, {
      workflow: previewInput,
      outputMode: 'temporary',
    });
    setNodeDataRefreshVersion((current) => current + 1);
  }, [
    workflowSaveInput,
    selectedNode,
    workflow,
    edges,
    nodes,
    t,
    flagIncompleteNodes,
    flagPlanDiagnostics,
    onRun,
    pipeline,
  ]);

  /**
   * Earliest zero-output node on the SELECTED node's ancestor path — the
   * first place the stream feeding this node dried up. Zero-output nodes on
   * unrelated branches must not be reported as this preview's cause.
   */
  const firstZeroOutputNode = useMemo(() => {
    if (!selectedNode || runStatsByNode.size === 0) return null;
    const upstream = new Set<string>([selectedNode.id]);
    const pending = [selectedNode.id];
    while (pending.length > 0) {
      const nodeId = pending.pop()!;
      for (const edge of edges) {
        if (edge.targetNodeId === nodeId && !upstream.has(edge.sourceNodeId)) {
          upstream.add(edge.sourceNodeId);
          pending.push(edge.sourceNodeId);
        }
      }
    }
    const nodeById = new Map(nodes.map((node) => [node.id, node]));
    const inDegree = new Map<string, number>();
    const outgoing = new Map<string, string[]>();
    for (const edge of edges) {
      if (!upstream.has(edge.sourceNodeId) || !upstream.has(edge.targetNodeId)) continue;
      inDegree.set(edge.targetNodeId, (inDegree.get(edge.targetNodeId) ?? 0) + 1);
      outgoing.set(edge.sourceNodeId, [
        ...(outgoing.get(edge.sourceNodeId) ?? []),
        edge.targetNodeId,
      ]);
    }
    const queue = [...upstream].filter((id) => (inDegree.get(id) ?? 0) === 0);
    const ordered: string[] = [];
    while (queue.length > 0) {
      const nodeId = queue.shift()!;
      ordered.push(nodeId);
      for (const targetId of outgoing.get(nodeId) ?? []) {
        const next = (inDegree.get(targetId) ?? 0) - 1;
        inDegree.set(targetId, next);
        if (next === 0) queue.push(targetId);
      }
    }
    for (const nodeId of ordered) {
      if (runStatsByNode.get(nodeId)?.outputRows === 0) {
        return nodeById.get(nodeId) ?? null;
      }
    }
    return null;
  }, [selectedNode, nodes, edges, runStatsByNode]);

  const handleSaveAndRun = useCallback(async () => {
    if (!validateWorkflowBeforeRun()) return;
    const saved = await saveWorkflow();
    if (!saved) return;
    const savedInput = toWorkflowSaveInput(saved);
    setRunKind('run');
    try {
      await onRun(pipeline, {
        workflow: savedInput,
        outputMode: 'persisted',
      });
    } finally {
      setRunKind(null);
    }
    setNodeDataRefreshVersion((current) => current + 1);
  }, [onRun, saveWorkflow, pipeline, validateWorkflowBeforeRun]);

  const applyAndRunOperatorDsl = useCallback(
    async (
      nodeId: string,
      config: Record<string, unknown>,
      memberConfigs?: Record<string, Record<string, unknown>>
    ) => {
      if (!workflow) return;
      const now = Date.now();
      // A composite's members are all updated in the same workflow revision.
      const configs: Record<string, Record<string, unknown>> = {
        ...memberConfigs,
        [nodeId]: config,
      };
      const nextWorkflow: DataPipelineWorkflow = {
        ...workflow,
        nodes: workflow.nodes.map((node) =>
          configs[node.id]
            ? {
                ...node,
                config: configs[node.id],
                updatedAt: now,
              }
            : node
        ),
      };
      const incompleteMessageKey = flagIncompleteNodes(nextWorkflow.nodes);
      if (incompleteMessageKey) {
        setLocalError(t(incompleteMessageKey));
        return;
      }
      setLocalError(null);
      setWorkflow(nextWorkflow);
      selectSingleNode(nodeId);
      const planError = await flagPlanDiagnostics(toWorkflowSaveInput(nextWorkflow));
      if (planError) {
        setLocalError(planError);
        return;
      }
      const nextInput = toWorkflowSaveInput(nextWorkflow);
      await onRun(pipeline, {
        workflow: nextInput,
        outputMode: 'temporary',
      });
      setNodeDataRefreshVersion((current) => current + 1);
    },
    [onRun, selectSingleNode, t, pipeline, workflow, flagIncompleteNodes, flagPlanDiagnostics]
  );

  const jflowCatalog = useMemo<JflowCatalog>(
    () => ({
      tables: [
        ...rawTableChoices.map((table) => ({
          id: table.id,
          name: table.name,
          kind: 'raw' as const,
          columns: jflowColumns[table.id] ?? null,
        })),
        ...resultTableChoices.map((table) => ({
          id: table.id,
          name: table.name,
          kind: 'result' as const,
        })),
      ],
    }),
    [rawTableChoices, resultTableChoices, jflowColumns]
  );

  const loadJflowColumns = useCallback(() => {
    if (!workflow || !dataClient.has('getWorkflowNodeColumnTypes')) return;
    for (const node of workflow.nodes) {
      const rawTableId =
        node.type === 'input' ? (node.config as { rawTableId?: unknown }).rawTableId : null;
      if (typeof rawTableId !== 'string' || jflowColumns[rawTableId]) continue;
      void dataClient
        .getWorkflowNodeColumnTypes({
          pipelineId: pipeline.id,
          nodeId: node.id,
          nodeType: node.type,
          nodeConfig: node.config,
          workflow: workflowDataContext.workflow,
        })
        .then((columns) =>
          setJflowColumns((prev) => ({
            ...prev,
            [rawTableId]: columns.map((c) => ({ name: c.name, type: c.storageType })),
          }))
        )
        .catch(() => undefined);
    }
  }, [jflowColumns, pipeline.id, workflow, workflowDataContext.workflow]);

  const formatJflowDiagnostics = useCallback(
    (items: JflowDiagnostic[]) =>
      items
        .map(
          (item) =>
            (item.stepId ? `[${item.stepId}] ` : '') +
            `${item.code}: ${item.message}${item.hint ? `（${item.hint}）` : ''}`
        )
        .join('\n'),
    []
  );

  const openImportDsl = useCallback(() => {
    setLocalError(null);
    setDslError(null);
    setDslText('');
    setDslMode('import');
    loadJflowColumns();
  }, [loadJflowColumns]);

  const openExportDsl = useCallback(() => {
    if (!workflow) return;
    const incompleteMessageKey = flagIncompleteNodes(workflow.nodes);
    if (incompleteMessageKey) {
      setLocalError(t(incompleteMessageKey));
      return;
    }
    setLocalError(null);
    setDslError(null);
    try {
      const exported = exportWorkflowJflow(workflow.nodes, workflow.edges, {
        pipelineName: pipelineTitle,
      });
      setDslText(exported.text);
      setDslError(
        exported.diagnostics.length ? formatJflowDiagnostics(exported.diagnostics) : null
      );
      setDslMode('export');
      loadJflowColumns();
    } catch (err) {
      setLocalError(formatIpcError(err, String(err)));
    }
  }, [t, workflow, flagIncompleteNodes, pipelineTitle, formatJflowDiagnostics, loadJflowColumns]);

  const closeDslDialog = useCallback(() => {
    setDslMode(null);
    setDslText('');
    setDslError(null);
  }, []);

  const copyDslText = useCallback(() => {
    if (!dslText) return;
    void navigator.clipboard?.writeText(dslText);
  }, [dslText]);

  const updateDslText = useCallback((value: string) => {
    setDslText(value);
    setDslError(null);
  }, []);

  /** Replace the canvas with a compiled jflow document; returns the error text, if any. */
  const importJflowText = useCallback(
    (text: string): string | null => {
      if (!workflow) return null;
      const compiled = compileWorkflowJflow(text, jflowCatalog, pipeline.id);
      const errors = compiled.diagnostics.filter((item) => item.severity === 'error');
      if (errors.length > 0 || compiled.nodes.length === 0) {
        return formatJflowDiagnostics(errors) || t('data.workflow.dslInvalid');
      }
      const now = Date.now();
      const nextNodes: DataWorkflowNode[] = compiled.nodes
        .filter((node) => isWorkflowOperatorType(node.type))
        .map((node) => ({
          id: node.id,
          pipelineId: pipeline.id,
          type: node.type as DataWorkflowOperatorType,
          label:
            node.label || t(getOperatorCatalog(node.type as DataWorkflowOperatorType).labelKey),
          x: node.x,
          y: node.y,
          config: node.config ?? {},
          createdAt: now,
          updatedAt: now,
        }));
      const nextEdges: DataWorkflowEdge[] = compiled.edges.map((edge) => ({
        id: edge.id,
        pipelineId: pipeline.id,
        sourceNodeId: edge.sourceNodeId,
        targetNodeId: edge.targetNodeId,
        sourceHandle: edge.sourceHandle ?? 'output',
        targetHandle: edge.targetHandle ?? 'input',
        createdAt: now,
      }));
      setLayoutEpoch((current) => current + 1);
      setWorkflow({
        ...workflow,
        nodes: layoutWorkflowNodes(
          nextNodes,
          nextEdges,
          canvasViewportSizeRef.current.width || Number.POSITIVE_INFINITY
        ),
        edges: nextEdges,
      });
      return null;
    },
    [workflow, jflowCatalog, pipeline.id, formatJflowDiagnostics, t]
  );

  splitNestedAggregateRef.current = (nodeId: string) => {
    if (!workflow) return;
    try {
      let text = exportWorkflowJflow(workflow.nodes, workflow.edges, {
        pipelineName: pipelineTitle,
      }).text;
      for (let pass = 0; pass < 8; pass += 1) {
        const fix = compileWorkflowJflow(text, jflowCatalog, pipeline.id).diagnostics.find(
          (item) => item.code === 'E_AGG_NESTED' && item.fix
        )?.fix;
        if (!fix) break;
        text = applyJflowFix(text, fix);
      }
      const error = importJflowText(text);
      setLocalError(error);
      if (!error) selectSingleNode(nodeId);
    } catch (err) {
      setLocalError(formatIpcError(err, String(err)));
    }
  };

  const applyDslImport = useCallback(() => {
    if (!workflow) return;
    setDslError(null);
    const compiled = compileWorkflowJflow(dslText, jflowCatalog, pipeline.id);
    const error = importJflowText(dslText);
    if (error) {
      setDslError(error);
      return;
    }
    selectSingleNode(compiled.nodes.find((node) => isWorkflowOperatorType(node.type))?.id ?? null);
    closeDslDialog();
    setLocalError(null);
  }, [
    closeDslDialog,
    dslText,
    importJflowText,
    jflowCatalog,
    pipeline.id,
    selectSingleNode,
    workflow,
  ]);

  return (
    <section className="jade-editor relative flex flex-1 min-h-0 flex-col">
      <PipelineHeader
        pipelineTitle={pipelineTitle}
        isEditingPipelineTitle={isEditingPipelineTitle}
        pipelineTitleInputRef={pipelineTitleInputRef}
        isBusy={isBusy}
        hasWorkflow={Boolean(workflow)}
        isWorkflowDirty={isWorkflowDirty}
        saving={saving}
        nodeCount={nodes.length}
        runningKind={runningKind}
        workflowMenuOpen={workflowMenuOpen}
        onBack={() => void handleBack()}
        onTitleChange={setPipelineTitle}
        onTitleBlur={() => void savePipelineTitle()}
        onTitleCancel={() => {
          skipPipelineTitleSaveRef.current = true;
          setPipelineTitle(pipeline.name);
          setIsEditingPipelineTitle(false);
        }}
        onStartEditTitle={() => {
          // Escape can unmount the previous input without ever dispatching blur.
          skipPipelineTitleSaveRef.current = false;
          setIsEditingPipelineTitle(true);
        }}
        onOpenAiDialog={() => {
          // Only anchored generation merges the draft into the new graph.
          if (selectionIdSet.size === 1 && selectedNode) {
            const issue = flagIncompleteNodes(nodes.filter((n) => n.config.disabled !== true));
            if (issue) {
              setActiveInspectorTab('config');
              setLocalError({
                action: 'ai',
                message: t('data.workflow.aiIncompleteDraft', { reason: t(issue) }),
              });
              return;
            }
          }
          setLocalError(null);
          setAiDialogOpen(true);
        }}
        onSaveWorkflow={() => void saveWorkflow()}
        onTrialRun={() => void handleTrialRun()}
        onSaveAndRun={() => void handleSaveAndRun()}
        onWorkflowMenuOpenChange={setWorkflowMenuOpen}
        onOpenExplainDialog={() => setExplainDialogOpen(true)}
        onOpenImportDsl={openImportDsl}
        onOpenExportDsl={openExportDsl}
      />

      {externalNodeCount !== null && isWorkflowDirty && (
        <InlineBanner
          tone="warning"
          title={t('data.workflow.newSavedVersion')}
          description={t('data.workflow.compareVersions', {
            draft: nodes.length,
            saved: externalNodeCount,
          })}
          actions={
            <Button
              size="sm"
              variant="secondary"
              onClick={async () => {
                if (
                  await confirm({
                    title: t('data.editor.unsavedChangesTitle'),
                    message: t('data.workflow.discardAndLoad'),
                    confirmLabel: t('data.workflow.loadSavedVersion'),
                    cancelLabel: t('common.cancel'),
                  })
                )
                  await loadWorkflow();
              }}
            >
              {t('data.workflow.loadSavedVersion')}
            </Button>
          }
        />
      )}
      {!workflow ? (
        <div className="flex flex-1 min-h-0 items-center justify-center bg-surface text-xs text-text-muted">
          {localError ? (
            <InlineBanner
              tone="error"
              title={t('data.workflow.errorBannerTitle')}
              description={localError}
              actions={
                <Button size="sm" variant="secondary" onClick={() => void loadWorkflow()}>
                  {t('common.retry')}
                </Button>
              }
            />
          ) : (
            t('common.loading')
          )}
        </div>
      ) : (
        <div className="grid flex-1 min-h-0 grid-cols-[min(18vw,232px)_minmax(0,1fr)] items-stretch">
          <WorkflowOperatorPalette onAddOperator={addOperatorAfterSelected} />
          <div
            style={
              {
                '--inspector-h': nodes.length ? 'clamp(46%, calc(100% - 302px), 60%)' : '29%',
              } as React.CSSProperties
            }
            className="grid min-h-0 min-w-0 grid-rows-[minmax(0,1fr)_var(--inspector-h)]"
          >
            {/* grid + stretch keeps WorkflowCanvas at the full row height so the
                empty-state overlay can anchor absolute to this wrapper */}
            <div className="relative grid min-h-0 grid-rows-[minmax(0,1fr)]">
              {localError && (
                <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex justify-center px-16">
                  <InlineBanner
                    tone="error"
                    className="pointer-events-auto w-full max-w-xl bg-surface shadow-md"
                    title={t(
                      typeof issue === 'object' && issue?.action === 'ai'
                        ? 'data.aiIssue'
                        : 'data.workflow.errorBannerTitle'
                    )}
                    description={localError}
                    onDismiss={() => setLocalError(null)}
                    actions={
                      invalidNodeIds.size > 0 ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => selectSingleNode([...invalidNodeIds][0])}
                        >
                          {t('data.workflow.locateNode', { count: invalidNodeIds.size })}
                        </Button>
                      ) : undefined
                    }
                  />
                </div>
              )}
              <WorkflowCanvas
                fitKey={pipeline.id}
                nodes={nodes}
                edges={edges}
                invalidNodeIds={invalidNodeIds}
                selectedNodeIds={selectionTargets.map((node) => node.id)}
                primaryNodeId={selectedNode?.id ?? null}
                layoutEpoch={layoutEpoch}
                revealRequest={revealRequest}
                isBusy={isBusy}
                canUndo={canUndo}
                canRedo={canRedo}
                onUndo={undo}
                onRedo={redo}
                onTidyCanvas={tidyCanvas}
                onViewportSizeChange={(size) => {
                  canvasViewportSizeRef.current = size;
                }}
                onSelectionChange={selectNodes}
                onDuplicateNode={duplicateSelectedNode}
                onToggleNodeDisabled={toggleSelectedNodeDisabled}
                onDeleteNode={deleteSelectedNode}
                onAddNode={addOperator}
                onMoveNode={moveNode}
                onConnectNodes={connectNodes}
                onReconnectEdge={reconnectWorkflowEdge}
                onRemoveEdge={removeWorkflowEdge}
              />
              {nodes.length === 0 && (
                <PipelineStarterOverlay
                  isBusy={isBusy}
                  onApplyStarterTemplate={applyStarterTemplate}
                  onInput={() => addOperatorAfterSelected('input')}
                  onImport={openImportDsl}
                />
              )}
            </div>
            <WorkflowDataContext.Provider value={workflowDataContext}>
              <WorkflowInspector
                pipelineId={pipeline.id}
                node={selectedNode}
                workflowNodes={nodes}
                workflowEdges={edges}
                rawTables={rawTableChoices}
                isRawTablesLoading={rawTableChoicesLoading}
                resultTables={resultTableChoices}
                activeTab={activeInspectorTab}
                onActiveTabChange={setActiveInspectorTab}
                onNodeChange={updateSelectedNode}
                onApplyOperatorDsl={applyAndRunOperatorDsl}
                isRunningOperatorDsl={actionId === pipeline.id}
                nodeDataRefreshVersion={nodeDataRefreshVersion}
                runStat={selectedNode ? runStatsByNode.get(selectedNode.id) : undefined}
                runRefreshKey={`${pipeline.lastRunAt ?? ''}:${runNodeStats?.[0]?.runId ?? ''}:${
                  lastRunFailure?.at ?? ''
                }`}
                onSelectNode={(id) => {
                  selectSingleNode(id);
                  setActiveInspectorTab('config');
                }}
                firstZeroOutputNode={firstZeroOutputNode}
                isPreviewStale={isPreviewStale}
                upstreamSignature={selectedUpstreamSignature}
                onPreviewToHere={() => void previewNodeToHere()}
                isPreviewRunning={actionId === pipeline.id}
              />
            </WorkflowDataContext.Provider>
          </div>
        </div>
      )}
      {dslMode && (
        <WorkflowDslDialog
          catalog={jflowCatalog}
          mode={dslMode}
          value={dslText}
          error={dslError}
          onChange={updateDslText}
          onApply={applyDslImport}
          onCopy={copyDslText}
          onClose={closeDslDialog}
        />
      )}
      <WorkflowAiGenerateDialog
        open={aiDialogOpen}
        pipelineId={pipeline.id}
        boundRawTable={boundRawTable}
        anchorNode={
          selectionIdSet.size === 1
            ? (nodes.find((node) => node.id === selectedNode?.id) ?? null)
            : null
        }
        draftWorkflow={workflowSaveInput}
        hasExistingNodes={nodes.length > 0}
        isCanvasDirty={isWorkflowDirty}
        onApplied={async () => {
          await loadWorkflow(isWorkflowDirty);
          await loadResultTableChoices();
          await onWorkflowSaved();
        }}
        onOpenChange={setAiDialogOpen}
      />
      <WorkflowExplainDialog
        open={explainDialogOpen}
        nodes={nodes}
        edges={edges}
        onOpenChange={setExplainDialogOpen}
      />
      {missingSourceInputs.length > 0 && (
        <div
          role="alert"
          data-testid="pipeline-missing-member-banner"
          className="absolute left-1/2 top-14 z-30 flex w-[min(94%,46rem)] -translate-x-1/2 items-center gap-2 rounded-lg border border-error/30 bg-surface px-3.5 py-2.5 text-[13px] shadow-card"
        >
          <AlertCircle className="h-4 w-4 flex-shrink-0 text-error" />
          <span className="min-w-0 flex-1 text-text-primary">
            {t('data.rawSources.missing.banner', {
              count: missingSourceInputs.length,
              name: missingSourceInputs[0].table.name,
              key: missingSourceInputs[0].table.memberKey ?? '',
            })}
          </span>
          <button
            type="button"
            className="flex-shrink-0 text-[12.5px] text-accent"
            onClick={() => {
              selectSingleNode(missingSourceInputs[0].node.id);
              setActiveInspectorTab('config');
            }}
          >
            {t('data.rawSources.missing.replace')}
          </button>
        </div>
      )}
      <PipelineExpectFailureBanner
        visible={Boolean(
          failedExpectRun && lastRunFailure && expectCardDismissedAt !== lastRunFailure.at
        )}
        summary={failedExpectSummary}
        failureMessage={lastRunFailure?.message ?? ''}
        hasSamplePreview={Boolean(expectSamplePreview)}
        samplePreview={expectSamplePreview}
        sampleOpen={expectSampleOpen}
        detailsOpen={expectDetailsOpen}
        failedNodeId={failedExpectRun?.node?.id}
        onOpenSample={() => setExpectSampleOpen(true)}
        onSampleOpenChange={setExpectSampleOpen}
        onLocateNode={(nodeId) => {
          selectSingleNode(nodeId);
          setActiveInspectorTab('data');
        }}
        onToggleDetails={() => setExpectDetailsOpen((open) => !open)}
        onDismiss={() => {
          if (lastRunFailure) setExpectCardDismissedAt(lastRunFailure.at);
        }}
      />
    </section>
  );
}

function cloneWorkflowNodeConfig(config: Record<string, unknown>): Record<string, unknown> {
  try {
    return structuredClone(config);
  } catch {
    return JSON.parse(JSON.stringify(config)) as Record<string, unknown>;
  }
}
