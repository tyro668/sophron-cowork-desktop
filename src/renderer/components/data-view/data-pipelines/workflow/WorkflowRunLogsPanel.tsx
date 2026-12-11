import { formatIpcError } from '../../../../utils/ipc-error';
/**
 * Inspector "日志" tab — run history + per-node row stats. Each recorded run
 * shows seq/status/trigger/times/row totals/workflow version; selecting a run
 * lists every node's stats for that execution (selected node highlighted).
 */
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, ChevronDown, ChevronRight, Crosshair } from 'lucide-react';
import type { DataPipelineRun, DataWorkflowNode, WorkflowNodeRunStat } from '../../../../types';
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

export function WorkflowRunLogsPanel({
  pipelineId,
  node,
  workflowNodes,
  runStat,
  refreshKey,
  onSelectNode,
}: {
  pipelineId: string;
  node: DataWorkflowNode;
  /** Current graph nodes — resolves stat nodeIds to labels. */
  workflowNodes: DataWorkflowNode[];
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
  const [statsLoading, setStatsLoading] = useState(false);
  const [versionExpanded, setVersionExpanded] = useState(false);

  useEffect(() => {
    if (!available) return;
    let cancelled = false;
    dataClient
      .listPipelineRuns(pipelineId, RUN_LIST_LIMIT)
      .then((list) => {
        if (cancelled) return;
        setRuns(list);
        setRunsError(null);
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
  }, [available, pipelineId, refreshKey]);

  const selectedRun = useMemo(
    () => runs?.find((run) => run.id === selectedRunId) ?? null,
    [runs, selectedRunId]
  );

  useEffect(() => {
    if (!available || !selectedRun) {
      setRunStats(null);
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
      .catch(() => {
        if (!cancelled) {
          setRunStats([]);
          setStatsLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [available, pipelineId, selectedRun]);

  const nodeLabelById = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of workflowNodes) map.set(item.id, item.label || item.id);
    return map;
  }, [workflowNodes]);

  // Live stats from the just-finished run carry its runId; they win over a
  // reread so the panel updates even before the next listPipelineRuns refresh.
  const mergedStats = useMemo(() => {
    const merged = new Map<string, WorkflowNodeRunStat>();
    for (const stat of runStats ?? []) merged.set(stat.nodeId, stat);
    if (runStat && runStat.runId === selectedRun?.id) merged.set(node.id, runStat);
    return merged;
  }, [runStats, runStat, selectedRun, node.id]);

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
    return (
      <div className="flex h-full min-h-0 items-start bg-error/10 px-4 py-3 text-xs text-error">
        {runsError}
      </div>
    );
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
      {/* 扁平贴边子工具栏：运行记录切换 + 状态与摘要 */}
      <div className="flex h-9 shrink-0 items-stretch border-b border-border-subtle bg-surface-muted/50">
        <div className="w-[260px] shrink-0 border-r border-border-subtle sm:w-[300px]">
          <Select
            value={selectedRunId ?? ''}
            onValueChange={(value) => setSelectedRunId(value || null)}
          >
            <SelectTrigger className="h-full w-full rounded-none border-0 bg-transparent px-3 text-xs font-medium text-text-primary shadow-none hover:bg-surface-hover focus-visible:ring-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent sideOffset={0}>
              {runs.map((run) => (
                <SelectItem key={run.id} value={run.id} className="text-xs">
                  {`#${run.seq} · ${triggerLabel(run)} · ${statusLabel(run)} · ${formatTime(run.startedAt)}`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {selectedRun && (
          <div className="flex min-w-0 flex-1 items-center gap-2 px-3 text-xs">
            <span className="font-mono font-semibold tabular-nums text-text-primary">
              #{selectedRun.seq}
            </span>
            <Badge tone={selectedRun.trigger === 'trial' ? 'default' : 'accent'}>
              {triggerLabel(selectedRun)}
            </Badge>
            <Badge tone={runStatusTone(selectedRun.status)}>{statusLabel(selectedRun)}</Badge>
            <span className="ml-auto hidden items-center gap-3 font-mono text-[11.5px] tabular-nums text-text-muted md:flex">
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
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {selectedRun.status === 'failed' && selectedRun.error ? (
            <RunErrorDetail
              raw={selectedRun.error}
              failedNodeId={selectedRun.failedNodeId}
              nodes={workflowNodes}
              pipelineId={pipelineId}
              onSelectNode={onSelectNode}
            />
          ) : null}

          <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-border-subtle overflow-y-auto lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] lg:divide-x lg:divide-y-0 lg:overflow-hidden">
            {/* 左列：执行详情贴边键值表 */}
            <div className="min-h-0 overflow-y-auto bg-surface">
              <div className="divide-y divide-border-subtle border-b border-border-subtle text-xs">
                <div className="grid grid-cols-[88px_minmax(0,1fr)]">
                  <span className="border-r border-border-subtle bg-surface-muted/50 px-3 py-2 text-text-muted">
                    {t('data.workflow.runStartedAt')}
                  </span>
                  <span className="px-3 py-2 font-mono tabular-nums text-text-primary">
                    {formatTime(selectedRun.startedAt)}
                  </span>
                </div>
                <div className="grid grid-cols-[88px_minmax(0,1fr)]">
                  <span className="border-r border-border-subtle bg-surface-muted/50 px-3 py-2 text-text-muted">
                    {t('data.workflow.runFinishedAt')}
                  </span>
                  <span className="px-3 py-2 font-mono tabular-nums text-text-primary">
                    {formatTime(selectedRun.finishedAt)}
                  </span>
                </div>
                <div className="grid grid-cols-[88px_minmax(0,1fr)]">
                  <span className="border-r border-border-subtle bg-surface-muted/50 px-3 py-2 text-text-muted">
                    {t('data.workflow.runDuration')}
                  </span>
                  <span className="px-3 py-2 font-mono tabular-nums text-text-primary">
                    {formatDuration(selectedRun)}
                  </span>
                </div>
                <div className="grid grid-cols-[88px_minmax(0,1fr)]">
                  <span className="border-r border-border-subtle bg-surface-muted/50 px-3 py-2 text-text-muted">
                    {t('data.workflow.runRows')}
                  </span>
                  <span className="px-3 py-2 font-mono tabular-nums text-text-primary">
                    {t('data.workflow.runRowsValue', {
                      input: selectedRun.inputRows ?? '—',
                      output: selectedRun.outputRows ?? '—',
                    })}
                  </span>
                </div>
                {selectedRun.workflowSignature ? (
                  <div className="grid grid-cols-[88px_minmax(0,1fr)]">
                    <span className="border-r border-border-subtle bg-surface-muted/50 px-3 py-2 text-text-muted">
                      {t('data.workflow.runVersion')}
                    </span>
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => setVersionExpanded((open) => !open)}
                        aria-expanded={versionExpanded}
                        className="flex w-full items-center gap-1.5 px-3 py-2 text-left font-mono text-[11.5px] text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary"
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
                        <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all border-t border-border-subtle bg-surface-muted/40 px-3 py-2 font-mono text-[11px] leading-4 text-text-muted">
                          {formatWorkflowSignature(selectedRun.workflowSignature)}
                        </pre>
                      )}
                    </div>
                  </div>
                ) : null}
              </div>
            </div>

            {/* 右列：各节点行数扁平列表 */}
            <div className="flex min-h-0 flex-col overflow-hidden bg-surface">
              <div className="flex h-9 shrink-0 items-center justify-between border-b border-border-subtle bg-surface-muted/50 px-3 text-[11.5px] font-semibold text-text-muted">
                <span>{t('data.workflow.runNodeStats')}</span>
                {mergedStats.size > 0 && (
                  <span className="font-mono font-normal tabular-nums">{mergedStats.size}</span>
                )}
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto">
                {statsLoading ? (
                  <div className="px-3 py-3 text-xs text-text-muted">{t('common.loading')}</div>
                ) : mergedStats.size > 0 ? (
                  <div className="divide-y divide-border-subtle border-b border-border-subtle">
                    {[...mergedStats.values()].map((stat) => {
                      const isCurrent = stat.nodeId === node.id;
                      const label = nodeLabelById.get(stat.nodeId) ?? stat.nodeId;
                      return (
                        <div
                          key={stat.nodeId}
                          onClick={onSelectNode ? () => onSelectNode(stat.nodeId) : undefined}
                          className={`flex min-h-[34px] items-center justify-between gap-3 px-3 py-1.5 text-xs transition-colors ${
                            isCurrent
                              ? 'bg-accent-muted/60 font-medium text-accent shadow-[inset_2px_0_0_var(--color-accent)]'
                              : 'text-text-secondary'
                          } ${onSelectNode ? 'cursor-pointer hover:bg-surface-hover' : ''}`}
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
                              isCurrent ? 'text-accent' : 'text-text-muted'
                            }`}
                          >
                            {formatNodeRunStatLine(stat, t)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="px-3 py-3 text-xs text-text-muted">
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
    <div className="shrink-0 border-b border-error/25 bg-error/10 px-3.5 py-2.5 text-xs">
      <div className="flex items-start gap-2 text-error">
        <AlertCircle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="font-medium leading-4">
            {parsed.missingField
              ? t('data.workflow.runErrorMissingField', { field: parsed.missingField })
              : parsed.headline}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-text-muted">
            {parsed.kind ? (
              <span className="border border-border-subtle bg-surface px-1.5 py-px font-mono text-[10.5px]">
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
                className="inline-flex items-center gap-1 border border-border-subtle bg-surface px-2 py-0.5 text-[11px] font-medium text-text-secondary transition-colors hover:bg-accent-muted hover:text-accent"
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
              <span className="text-text-muted">{t('data.workflow.runErrorFields')}：</span>
              <span className="font-mono text-text-secondary">
                {availableFields.slice(0, 10).join(' · ')}
                {availableFields.length > 10 ? ' …' : ''}
              </span>
            </div>
          ) : null}
          {suggestion ? (
            <div className="mt-1 text-[11px] text-text-secondary">
              {t('data.workflow.runErrorSuggestion', { field: suggestion })}
            </div>
          ) : null}
          <div className="mt-1.5">
            <button
              type="button"
              onClick={() => setDetailsOpen((open) => !open)}
              aria-expanded={detailsOpen}
              className="inline-flex items-center gap-1 text-[11px] text-text-muted transition-colors hover:text-text-primary"
            >
              {detailsOpen ? (
                <ChevronDown className="h-3 w-3" />
              ) : (
                <ChevronRight className="h-3 w-3" />
              )}
              {t('data.workflow.runErrorDetails')}
            </button>
            {detailsOpen && (
              <pre className="mt-1 max-h-28 overflow-auto whitespace-pre-wrap break-all border border-border-subtle bg-surface p-2 font-mono text-[11px] text-text-muted">
                {raw}
              </pre>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
