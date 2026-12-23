import { checkSummary } from '../../../../utils/check-summary';
import { formatIpcError } from '../../../../utils/ipc-error';
/**
 * Inspector "日志" tab — run history + per-node row stats. Each recorded run
 * shows seq/status/trigger/times/row totals/workflow version; selecting a run
 * lists every node's stats for that execution (selected node highlighted).
 */
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, ChevronDown, ChevronRight, Crosshair } from 'lucide-react';
import type {
  DataPipelineRun,
  DataWorkflowEdge,
  DataWorkflowNode,
  WorkflowNodeRunStat,
} from '../../../../types';
import type { BadgeTone } from '../../../ui/badge';
import { Badge } from '../../../ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../ui/select';
import { dataClient } from '../../../../features/data/api/data-client';
import { useWorkflowDataContext } from '../../../../hooks/workflow-data-context';
import { closestFieldName, parseWorkflowRunError } from './run-error';
import { formatNodeRunStatLine } from './workflow-summary';
import { formatClockTime } from '../../../../utils/i18n-format';

const RUN_LIST_LIMIT = 20;

function runStatusTone(status: DataPipelineRun['status']): BadgeTone {
  if (status === 'completed') return 'success';
  if (status === 'failed') return 'error';
  return 'accent';
}

function formatDuration(run: DataPipelineRun): string {
  if (run.finishedAt === null) return '—';
  const ms = Math.max(0, run.finishedAt - run.startedAt);
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`;
}

function formatTime(value: number | null): string {
  return value === null ? '—' : formatClockTime(value);
}

function formatWorkflowSignature(signature: string): string {
  try {
    return JSON.stringify(JSON.parse(signature), null, 2);
  } catch {
    return signature;
  }
}

type RunNode = Pick<DataWorkflowNode, 'id' | 'type'>;
type RunEdge = Pick<DataWorkflowEdge, 'sourceNodeId' | 'targetNodeId'>;

export function orderedRunNodes(nodes: RunNode[], edges: RunEdge[], signature?: string | null) {
  // Use the graph at execution time even after edits to the canvas.
  if (signature) {
    try {
      const graph = JSON.parse(signature);
      if (
        Array.isArray(graph?.nodes) &&
        Array.isArray(graph?.edges) &&
        graph.nodes.every((n: RunNode) => n?.id && n.type) &&
        graph.edges.every((e: RunEdge) => e?.sourceNodeId && e.targetNodeId)
      ) {
        nodes = graph.nodes;
        edges = graph.edges;
      }
    } catch {
      /* Some runs store only a signature hash. */
    }
  }
  const remaining = new Map(nodes.map((node) => [node.id, node]));
  const ordered: RunNode[] = [];
  while (remaining.size) {
    const blocked = new Set(
      edges.filter((e) => remaining.has(e.sourceNodeId)).map((e) => e.targetNodeId)
    );
    const ready = [...remaining.values()].filter((n) => !blocked.has(n.id));
    if (!ready.length) return [...ordered, ...remaining.values()];
    for (const node of ready) {
      ordered.push(node);
      remaining.delete(node.id);
    }
  }
  return ordered;
}

function RetryError({ message, retry }: { message: string; retry: () => void }) {
  const { t } = useTranslation();
  return (
    <div role="alert" className="flex items-start gap-3 bg-error/10 px-4 py-3 text-xs text-error">
      <span className="min-w-0 flex-1 break-words">{message}</span>
      <button type="button" className="shrink-0 underline" onClick={retry}>
        {t('common.refresh')}
      </button>
    </div>
  );
}

export function WorkflowRunLogsPanel({
  pipelineId,
  node,
  workflowNodes,
  workflowEdges,
  runStat,
  refreshKey,
  onSelectNode,
}: {
  pipelineId: string;
  node: DataWorkflowNode;
  /** Current graph nodes — resolves stat nodeIds to labels. */
  workflowNodes: DataWorkflowNode[];
  workflowEdges: DataWorkflowEdge[];
  /** Live in-memory stat for the selected node (matched by runId). */
  runStat?: WorkflowNodeRunStat;
  /** Changes whenever a run finishes (lastRunAt / failure timestamp). */
  refreshKey?: number | string | null;
  /** Selects the failed node on the canvas + its config tab. */
  onSelectNode?: (nodeId: string) => void;
}) {
  const { t } = useTranslation();
  const available =
    dataClient.isAvailable() &&
    dataClient.has('listPipelineRuns') &&
    dataClient.has('getPipelineRunNodeStats');
  const [runs, setRuns] = useState<DataPipelineRun[] | null>(null);
  const [runsError, setRunsError] = useState<string | null>(null);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [runStats, setRunStats] = useState<WorkflowNodeRunStat[] | null>(null);
  const [runsRetry, setRunsRetry] = useState(0);
  const [statsRetry, setStatsRetry] = useState(0);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [versionExpanded, setVersionExpanded] = useState(false);

  useEffect(() => {
    if (!available) return;
    setRunsError(null);
    setRuns(null);
    let cancelled = false;
    dataClient
      .listPipelineRuns(pipelineId, RUN_LIST_LIMIT)
      .then((list) => {
        if (cancelled) return;
        setRuns(list);
        setSelectedRunId((current) =>
          current && list.some((run) => run.id === current) ? current : (list[0]?.id ?? null)
        );
      })
      .catch((error) => {
        if (!cancelled) {
          setRunsError(formatIpcError(error, String(error)));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [available, pipelineId, refreshKey, runsRetry]);

  const selectedRun = useMemo(
    () => runs?.find((run) => run.id === selectedRunId) ?? null,
    [runs, selectedRunId]
  );

  useEffect(() => {
    setStatsError(null);
    setRunStats(null);
    if (!available || !selectedRun) {
      setStatsLoading(false);
      return;
    }
    let cancelled = false;
    setStatsLoading(true);
    dataClient
      .getPipelineRunNodeStats(pipelineId, selectedRun.id)
      .then((stats) => {
        if (!cancelled) {
          setRunStats(stats);
          setStatsLoading(false);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setStatsError(formatIpcError(error, String(error)));
          setStatsLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [available, pipelineId, selectedRun, statsRetry]);

  const runNodes = useMemo(
    () => orderedRunNodes(workflowNodes, workflowEdges, selectedRun?.workflowSignature),
    [workflowNodes, workflowEdges, selectedRun?.workflowSignature]
  );
  const nodeLabelById = useMemo(
    () =>
      new Map(
        runNodes.map((item) => {
          const label = workflowNodes.find((n) => n.id === item.id && n.type === item.type)?.label;
          const operator = t('data.workflow.operators.' + item.type, { defaultValue: item.type });
          return [
            item.id,
            label && !/^n\d+$/i.test(label) && label !== item.id && label !== operator
              ? operator + ' · ' + label
              : operator,
          ];
        })
      ),
    [workflowNodes, runNodes, t]
  );

  // Live stats from the just-finished run carry its runId; they win over a
  // reread so the panel updates even before the next listPipelineRuns refresh.
  const mergedStats = useMemo(() => {
    const merged = new Map<string, WorkflowNodeRunStat>();
    for (const stat of runStats ?? []) merged.set(stat.nodeId, stat);
    if (runStat && runStat.runId === selectedRun?.id) merged.set(node.id, runStat);
    const order = new Map(runNodes.map((item, index) => [item.id, index]));
    return new Map(
      [...merged].sort(([a], [b]) => (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity))
    );
  }, [runStats, runStat, selectedRun, node.id, runNodes]);

  useEffect(() => {
    setVersionExpanded(false);
  }, [selectedRunId]);

  if (!available) {
    return (
      <div className="flex h-full min-h-0 items-center justify-center bg-surface px-4 text-xs text-text-muted">
        {t('data.workflow.noLogs')}
      </div>
    );
  }
  if (runsError) {
    return <RetryError message={runsError} retry={() => setRunsRetry((n) => n + 1)} />;
  }
  if (!runs) {
    return (
      <div className="flex h-full min-h-0 items-center justify-center bg-surface px-4 text-xs text-text-muted">
        {t('common.loading')}
      </div>
    );
  }
  if (runs.length === 0) {
    return (
      <div className="flex h-full min-h-0 items-center justify-center bg-surface px-4 text-xs text-text-muted">
        {t('data.workflow.runEmpty')}
      </div>
    );
  }

  const triggerLabel = (run: DataPipelineRun) =>
    run.trigger === 'trial' ? t('data.workflow.runKindTrial') : t('data.workflow.runKindRun');
  const statusLabel = (run: DataPipelineRun) => t(`data.status.${run.status}`);

  return (
    <div
      data-testid="workflow-run-logs-panel"
      className="flex h-full min-h-0 flex-col overflow-hidden bg-surface"
    >
      <div className="flex h-11 shrink-0 items-center gap-2.5 border-b border-border-subtle bg-surface px-3">
        <div className="w-[260px] shrink-0 sm:w-[300px]">
          <Select
            value={selectedRunId ?? ''}
            onValueChange={(value) => setSelectedRunId(value || null)}
          >
            <SelectTrigger className="h-8 w-full rounded-xl border border-border-muted bg-surface px-3 text-xs font-medium text-text-primary shadow-soft hover:bg-surface-hover/50">
              <SelectValue />
            </SelectTrigger>
            <SelectContent sideOffset={4}>
              {runs.map((run) => (
                <SelectItem key={run.id} value={run.id} className="text-xs">
                  {`#${run.seq} · ${triggerLabel(run)} · ${statusLabel(run)} · ${formatTime(run.startedAt)}`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {selectedRun && (
          <div className="flex min-w-0 flex-1 items-center gap-2 text-xs">
            <span className="font-mono font-semibold tabular-nums text-text-primary">
              #{selectedRun.seq}
            </span>
            <Badge tone={selectedRun.trigger === 'trial' ? 'default' : 'accent'}>
              {triggerLabel(selectedRun)}
            </Badge>
            <Badge tone={runStatusTone(selectedRun.status)}>{statusLabel(selectedRun)}</Badge>
            <span className="ml-auto hidden items-center gap-3 font-mono text-[12px] tabular-nums text-text-secondary md:flex">
              <span>{formatDuration(selectedRun)}</span>
              <span>
                {t('data.workflow.runRowsValue', {
                  input: selectedRun.inputRows ?? '—',
                  output: selectedRun.outputRows ?? '—',
                })}
              </span>
            </span>
          </div>
        )}
      </div>

      {selectedRun && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background-secondary">
          {selectedRun.status === 'failed' && selectedRun.error ? (
            <RunErrorDetail
              raw={selectedRun.error}
              failedNodeId={selectedRun.failedNodeId}
              nodes={workflowNodes}
              pipelineId={pipelineId}
              onSelectNode={onSelectNode}
            />
          ) : null}

          <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto p-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] lg:overflow-hidden">
            <div className="min-h-0 overflow-y-auto rounded-2xl border border-border-muted bg-surface p-3 shadow-soft">
              <div className="space-y-1.5 text-xs">
                <div className="grid grid-cols-[88px_minmax(0,1fr)] items-center gap-2 py-1">
                  <span className="font-medium text-text-secondary">
                    {t('data.workflow.runStartedAt')}
                  </span>
                  <span className="font-mono tabular-nums text-text-primary">
                    {formatTime(selectedRun.startedAt)}
                  </span>
                </div>
                <div className="grid grid-cols-[88px_minmax(0,1fr)] items-center gap-2 py-1">
                  <span className="font-medium text-text-secondary">
                    {t('data.workflow.runFinishedAt')}
                  </span>
                  <span className="font-mono tabular-nums text-text-primary">
                    {formatTime(selectedRun.finishedAt)}
                  </span>
                </div>
                <div className="grid grid-cols-[88px_minmax(0,1fr)] items-center gap-2 py-1">
                  <span className="font-medium text-text-secondary">
                    {t('data.workflow.runDuration')}
                  </span>
                  <span className="font-mono tabular-nums text-text-primary">
                    {formatDuration(selectedRun)}
                  </span>
                </div>
                <div className="grid grid-cols-[88px_minmax(0,1fr)] items-center gap-2 py-1">
                  <span className="font-medium text-text-secondary">
                    {t('data.workflow.runRows')}
                  </span>
                  <span className="font-mono tabular-nums text-text-primary">
                    {t('data.workflow.runRowsValue', {
                      input: selectedRun.inputRows ?? '—',
                      output: selectedRun.outputRows ?? '—',
                    })}
                  </span>
                </div>
                {selectedRun.workflowSignature ? (
                  <div className="grid grid-cols-[88px_minmax(0,1fr)] items-start gap-2 py-1">
                    <span className="pt-1 font-medium text-text-secondary">
                      {t('data.workflow.runVersion')}
                    </span>
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => setVersionExpanded((open) => !open)}
                        aria-expanded={versionExpanded}
                        className="flex w-full items-center gap-1.5 rounded-xl px-2 py-1 text-left font-mono text-[11.5px] text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary"
                      >
                        {versionExpanded ? (
                          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-text-muted" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-text-muted" />
                        )}
                        <span className="min-w-0 truncate">
                          {selectedRun.workflowSignature.slice(0, 32)}…
                        </span>
                      </button>
                      {versionExpanded && (
                        <pre className="mt-1.5 max-h-40 overflow-auto whitespace-pre-wrap break-all rounded-xl border border-border-muted bg-surface-muted/60 px-3 py-2 font-mono text-[11px] leading-4 text-text-secondary">
                          {formatWorkflowSignature(selectedRun.workflowSignature)}
                        </pre>
                      )}
                    </div>
                  </div>
                ) : null}
              </div>
            </div>

            <div className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-border-muted bg-surface shadow-soft">
              <div className="flex h-9 shrink-0 items-center justify-between px-4 pt-1 text-xs font-semibold text-text-primary">
                <span>{t('data.workflow.runNodeStats')}</span>
                {mergedStats.size > 0 && (
                  <span className="font-mono font-normal tabular-nums text-text-secondary">
                    {mergedStats.size}
                  </span>
                )}
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
                {statsError ? (
                  <RetryError message={statsError} retry={() => setStatsRetry((n) => n + 1)} />
                ) : statsLoading ? (
                  <div className="px-2 py-2 text-xs text-text-secondary">{t('common.loading')}</div>
                ) : mergedStats.size > 0 ? (
                  <div className="space-y-0.5">
                    {[...mergedStats.values()].map((stat) => {
                      const isCurrent = stat.nodeId === node.id;
                      const label = nodeLabelById.get(stat.nodeId) ?? stat.nodeId;
                      const canLocate =
                        onSelectNode && workflowNodes.some((n) => n.id === stat.nodeId);
                      return (
                        <div key={stat.nodeId}>
                          <button
                            type="button"
                            disabled={!canLocate}
                            onClick={() => onSelectNode?.(stat.nodeId)}
                            className={`flex min-h-[34px] w-full items-center justify-between gap-3 rounded-xl px-3 py-1.5 text-xs transition-colors ${
                              isCurrent
                                ? 'bg-accent-muted font-medium text-accent'
                                : 'text-text-secondary'
                            } ${canLocate ? 'cursor-pointer hover:bg-surface-hover' : ''}`}
                          >
                            <span
                              className={`min-w-0 truncate ${
                                isCurrent ? 'text-accent' : 'text-text-primary'
                              }`}
                            >
                              {label}
                            </span>
                            <span
                              className={`shrink-0 font-mono text-[11.5px] tabular-nums ${
                                isCurrent ? 'text-accent' : 'text-text-secondary'
                              }`}
                            >
                              {formatNodeRunStatLine(stat, t)}
                            </span>
                          </button>
                          <details className="px-3 text-xs text-text-muted">
                            <summary className="cursor-pointer">{t('data.nodeId')}</summary>
                            <code className="select-all break-all">{stat.nodeId}</code>
                          </details>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="px-2 py-2 text-xs text-text-secondary">
                    {selectedRun.status === 'running'
                      ? t('data.workflow.runInProgress')
                      : t('data.workflow.runNoNodeStats')}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Structured presentation of a failed run: a readable headline, the failed
 * node (jump-to-config), the missing field with the columns that were
 * available plus a did-you-mean hint — raw engine text tucked under 技术详情.
 */
function RunErrorDetail({
  raw,
  failedNodeId,
  nodes,
  pipelineId,
  onSelectNode,
}: {
  raw: string;
  failedNodeId: string | null;
  nodes: DataWorkflowNode[];
  pipelineId: string;
  onSelectNode?: (nodeId: string) => void;
}) {
  const { t } = useTranslation();
  const workflowData = useWorkflowDataContext();
  const parsed = useMemo(() => parseWorkflowRunError(raw), [raw]);
  const nodeId = failedNodeId ?? parsed.nodeId ?? null;
  const failedNode = nodeId ? nodes.find((item) => item.id === nodeId) : undefined;
  const [upstreamFields, setUpstreamFields] = useState<string[]>([]);
  const [detailsOpen, setDetailsOpen] = useState(false);

  // Columns available at the failed node — the "what you can use" list.
  useEffect(() => {
    if (!failedNode || !dataClient.has('getWorkflowNodeColumns')) return;
    let cancelled = false;
    dataClient
      .getWorkflowNodeColumns({
        pipelineId,
        nodeId: failedNode.id,
        nodeType: failedNode.type,
        nodeConfig: failedNode.config,
        workflow: workflowData.workflow,
      })
      .then((columns) => {
        if (!cancelled) setUpstreamFields(columns);
      })
      .catch(() => {
        if (!cancelled) setUpstreamFields([]);
      });
    return () => {
      cancelled = true;
    };
  }, [failedNode, pipelineId, workflowData.workflow]);

  const availableFields =
    parsed.candidateFields.length > 0 ? parsed.candidateFields : upstreamFields;
  const suggestion =
    parsed.suggestion ??
    (parsed.missingField ? closestFieldName(parsed.missingField, availableFields) : null);

  return (
    <div className="mx-3 mt-3 shrink-0 rounded-2xl border border-error/25 bg-error/10 px-4 py-3 text-xs">
      <div className="flex items-start gap-2 text-error">
        <AlertCircle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="font-medium leading-4">
            {parsed.missingField
              ? t('data.workflow.runErrorMissingField', { field: parsed.missingField })
              : (checkSummary(raw, t) ?? parsed.headline)}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-text-secondary">
            {parsed.kind ? (
              <span className="rounded-full border border-border-muted bg-surface px-2 py-0.5 font-mono text-[10.5px]">
                {parsed.kind}
              </span>
            ) : null}
            {parsed.line ? (
              <span>{t('data.workflow.runErrorAtLine', { line: parsed.line })}</span>
            ) : null}
            {failedNode ? (
              <button
                type="button"
                onClick={() => onSelectNode?.(failedNode.id)}
                title={t('data.workflow.runErrorNodeHint')}
                className="inline-flex items-center gap-1 rounded-full border border-border-muted bg-surface px-2.5 py-0.5 text-[11px] font-medium text-text-primary transition-colors hover:bg-surface-hover"
              >
                <Crosshair className="h-3 w-3" />
                {t('data.workflow.runErrorNode', {
                  name: failedNode.label || failedNode.id,
                })}
              </button>
            ) : null}
          </div>
          {parsed.missingField && availableFields.length > 0 ? (
            <div className="mt-1.5 text-[11px]">
              <span className="text-text-secondary">{t('data.workflow.runErrorFields')}：</span>
              <span className="font-mono text-text-primary">
                {availableFields.slice(0, 10).join(' · ')}
                {availableFields.length > 10 ? ' …' : ''}
              </span>
            </div>
          ) : null}
          {suggestion ? (
            <div className="mt-1 text-[11px] text-text-primary">
              {t('data.workflow.runErrorSuggestion', { field: suggestion })}
            </div>
          ) : null}
          <div className="mt-1.5">
            <button
              type="button"
              onClick={() => setDetailsOpen((open) => !open)}
              aria-expanded={detailsOpen}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-text-secondary transition-colors hover:text-text-primary"
            >
              {detailsOpen ? (
                <ChevronDown className="h-3 w-3" />
              ) : (
                <ChevronRight className="h-3 w-3" />
              )}
              {t('data.workflow.runErrorDetails')}
            </button>
            {detailsOpen && (
              <pre className="mt-1.5 max-h-28 overflow-auto whitespace-pre-wrap break-all rounded-xl border border-border-muted bg-surface p-2.5 font-mono text-[11px] text-text-secondary">
                {raw}
              </pre>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
