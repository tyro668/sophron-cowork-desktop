import {
  defaultRunFilters,
  logStatuses,
  runMatcher,
  type RunFilters,
} from '../../../components/settings/schedule/run-log-window';
import { useEffect, useState, type ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowUpRight, Check, CircleDashed, ListChecks, Minus, RefreshCw, X } from 'lucide-react';
import type { AutomationArtifact, AutomationRun } from '../../../../shared/automation/types';
import { GlassSelect } from '../../../components/GlassSelect';
import { Dialog } from '../../../components/ui/dialog';
import {
  formatScriptRepair,
  getRunSortTime,
  ScriptRepairActions,
  type AutomationRunLogPanel,
} from '../../../components/settings/schedule/listPanels';
import {
  checkSummary,
  missingSource,
  SourceFailure,
  SessionReceipt,
} from '../../../components/settings/schedule/run-feedback';
import { formatDurationMs } from '../../../utils/i18n-format';
import { requireElectronNamespace } from '../../../utils/ipc-client';
import { formatIpcError } from '../../../utils/ipc-error';
import { useAppStore } from '../../../store';
import { SearchBox, stamp } from './shared';

type LogProps = ComponentProps<typeof AutomationRunLogPanel> & {
  history?: {
    filters: RunFilters;
    onChange: (filters: RunFilters) => void;
    more: boolean;
    onMore: () => void;
    failed: boolean;
  };
};
const columns = [
  'automation',
  'status',
  'reason',
  'startedAt',
  'duration',
  'artifacts',
  'delivery',
  'error',
];

function Status({ run }: { run: AutomationRun }) {
  const { t } = useTranslation();
  return (
    <span className="au-tag" data-status={run.status}>
      {t(`schedule.runStatus.${run.status}`)}
    </span>
  );
}

function RunDetails({
  entry,
  automations,
  onRefresh,
  tr,
}: { entry: LogProps['entries'][number] } & Pick<LogProps, 'automations' | 'onRefresh' | 'tr'>) {
  const { run, automation } = entry;
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [artifacts, setArtifacts] = useState<AutomationArtifact[] | null>(null);
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState('');
  const navigate = useAppStore((s) => s.navigateToDataElement);
  useEffect(() => {
    setError('');
    setArtifacts(null);
    if (!run.artifactCount) return;
    let stale = false;
    void requireElectronNamespace('automation')
      .listArtifacts(run.id)
      .then((items) => {
        if (!stale) setArtifacts(items);
      })
      .catch((e) => {
        if (!stale) setError(formatIpcError(e, tr('schedule.runsLoadFailed')));
      });
    return () => {
      stale = true;
    };
  }, [run.id, run.artifactCount, tr, retry]);
  const summary = run.executionSummary;
  const nodes = automations.find((a) => a.id === automation.id)?.actionGraph.nodes ?? [];
  const executed = summary?.executedNodeIds ?? [];
  const steps = summary?.steps?.length
    ? summary.steps
    : nodes
        .filter((node) => executed.includes(node.id) || summary?.skippedNodeIds.includes(node.id))
        .map((node) => ({
          nodeId: node.id,
          type: node.type,
          // Older runs store node IDs only. Never attribute a run-level failure to an arbitrary node.
          status: summary?.skippedNodeIds.includes(node.id)
            ? 'skipped'
            : run.status === 'succeeded'
              ? 'succeeded'
              : 'executed',
          output: '',
          error: '',
          durationMs: null,
        }));
  const missing = missingSource(run.error);
  const metrics = [
    ['automationUI.when', stamp(getRunSortTime(run), true)],
    ['automationUI.elapsed', formatDurationMs(run.durationMs)],
    [
      'schedule.actionsTitle',
      summary ? t('automationUI.actions', { count: executed.length }) : '—',
    ],
    [
      'schedule.runColumns.delivery',
      run.deliveryStatus
        ? tr(`schedule.deliveryStatus.${run.deliveryStatus}`)
        : tr('schedule.deliveryNotConfigured'),
    ],
  ];
  return (
    <section className="au-card au-details">
      <header>
        <h3>
          <ListChecks />
          {tr('automationUI.detail')}
        </h3>
        <Status run={run} />
        <button
          className="au-btn"
          disabled={!run.artifactCount}
          onClick={() => {
            if (error) setRetry((n) => n + 1);
            setOpen(true);
          }}
        >
          <ArrowUpRight />
          {tr('automationUI.artifacts')}
        </button>
      </header>
      <div className="au-detail-body">
        <ol>
          <li>
            <i>
              <Check />
            </i>
            <strong>
              {run.triggerReason === 'manual'
                ? tr('schedule.triggerManual')
                : tr(`schedule.runReason.${run.triggerReason}`)}
            </strong>
            <span>{automation.name}</span>
          </li>
          {steps.map((step) => {
            const node = nodes.find((n) => n.id === step.nodeId);
            const sessionId =
              step.output?.match(/(?:^| · )sessionId: ([\w-]+)/)?.[1] ??
              (step.type === 'conversation.run' ? run.createdSessionId : null);
            const title =
              step.type === 'data.pipeline.run'
                ? tr('automationUI.runPipeline')
                : node?.label ||
                  tr(`schedule.actionTypeName.${step.type.replace(/\./g, '_')}`, step.type);
            const detail =
              checkSummary(step.error, tr) ||
              step.error ||
              step.output ||
              String(
                node?.config.pipelineName ||
                  (step.status === 'executed'
                    ? tr('automationUI.ran')
                    : tr(`schedule.actionRunState.${step.status}`, step.status))
              );
            const Icon =
              step.status === 'failed'
                ? X
                : step.status === 'skipped'
                  ? Minus
                  : step.status === 'executed'
                    ? CircleDashed
                    : Check;
            return (
              <li
                key={step.nodeId}
                data-status={step.status}
                title={[detail, formatDurationMs(step.durationMs)].join(' · ')}
              >
                <i
                  aria-label={
                    step.status === 'executed'
                      ? tr('automationUI.ran')
                      : tr(`schedule.actionRunState.${step.status}`, step.status)
                  }
                >
                  <Icon />
                </i>
                <strong>{title}</strong>
                <span>{sessionId ? <SessionReceipt id={sessionId} /> : detail}</span>
              </li>
            );
          })}
          {artifacts
            ?.filter((a) => a.dataRef?.kind === 'result_table' || a.kind === 'data_output')
            .map((a) => (
              <li key={a.id}>
                <i>
                  <Check />
                </i>
                <strong>{tr('automationUI.output')}</strong>
                <span>
                  {a.title}
                  {a.summary && ` · ${a.summary}`}
                </span>
              </li>
            ))}
        </ol>
        <dl>
          {metrics.map(([label, value]) => (
            <div key={label}>
              <dt>{tr(label)}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
      {run.error && (
        <div className="au-error">
          {missing ? (
            <SourceFailure run={run} path={missing.path} onRefresh={onRefresh} />
          ) : (
            <>
              {checkSummary(run.error, tr) && <div>{checkSummary(run.error, tr)}</div>}
              {run.error}
            </>
          )}
        </div>
      )}
      {Object.entries(run.scriptRepairs ?? {}).map(([id, repair]) => (
        <div key={id}>
          {formatScriptRepair(repair)}
          <ScriptRepairActions repair={repair} tr={tr} />
        </div>
      ))}
      <Dialog
        open={open}
        onOpenChange={setOpen}
        closeOnOverlayClick
        className="max-w-2xl"
        ariaLabel={tr('automationUI.artifacts')}
      >
        <header className="flex justify-between">
          <strong>{tr('automationUI.artifacts')}</strong>
          <button title={tr('common.close')} onClick={() => setOpen(false)}>
            <X size={18} />
          </button>
        </header>
        <div className="min-h-0 overflow-auto">
          {artifacts === null
            ? error || tr('common.loading')
            : !artifacts.length && tr('context.noArtifactsYet')}
          {artifacts?.map((item) => {
            const ref = item.dataRef;
            return (
              <article
                key={item.id}
                className="select-text break-words border-t border-border py-4"
              >
                {ref && ref.kind !== 'session' ? (
                  <button
                    className="font-semibold text-accent"
                    onClick={() => {
                      if (ref.kind === 'session') return;
                      setOpen(false);
                      navigate({ kind: ref.kind, id: ref.id });
                    }}
                  >
                    {item.title} ↗
                  </button>
                ) : (
                  <strong>{item.title}</strong>
                )}
                {ref?.kind === 'session' && <SessionReceipt id={ref.id} />}
                <p>{item.summary}</p>
                <p>{item.filePath || item.href}</p>
                <div className="whitespace-pre-wrap">{item.content}</div>
              </article>
            );
          })}
        </div>
      </Dialog>
    </section>
  );
}

export function AutomationLogs({
  history,
  entries,
  automations,
  initialRunId,
  isLoading,
  tr,
  onRefresh,
}: LogProps) {
  const { t } = useTranslation();
  const [localFilters, setLocalFilters] = useState(defaultRunFilters);
  const filters = history?.filters ?? localFilters;
  const { query, status, days } = filters;
  const change = (patch: Partial<RunFilters>) =>
    (history?.onChange ?? setLocalFilters)({ ...filters, ...patch });
  const [selected, setSelected] = useState(initialRunId);
  // A paged search uses a single time cutoff for all rows. Only a pinned
  // notification can be injected outside the page and needs a separate check.
  const matches = runMatcher(filters, tr);
  const visible = history
    ? entries.filter((entry) => entry.run.id !== initialRunId || matches(entry))
    : entries.filter(matches);
  const filtered = !!query.trim() || days !== 'all' || status !== 'all';
  const active = visible.find((e) => e.run.id === selected) ?? visible[0];
  return (
    <>
      <div className="au-toolbar au-log-tools">
        <SearchBox
          value={query}
          onChange={(query) => change({ query })}
          placeholder={tr('schedule.runSearch').replace(/…$/, '')}
        />
        <GlassSelect
          triggerClassName="au-filter"
          value={status}
          ariaLabel={tr('schedule.runFilterAllStatus')}
          options={logStatuses.map((value) => ({
            value,
            label: tr(
              value === 'all' ? 'schedule.runFilterAllStatus' : `schedule.runStatus.${value}`
            ),
          }))}
          onValueChange={(value) => {
            const next = logStatuses.find((option) => option === value);
            if (next && next !== status) change({ status: next });
          }}
        />
        <GlassSelect
          triggerClassName="au-filter"
          value={days}
          ariaLabel={tr('schedule.runFilterAllTime')}
          options={['all', '1', '7', '30'].map((value) => ({
            value,
            label: tr(
              value === 'all' ? 'schedule.runFilterAllTime' : `schedule.runFilter${value}d`
            ),
          }))}
          onValueChange={(days) => change({ days })}
        />
        <button className="au-btn" disabled={isLoading} onClick={onRefresh}>
          <RefreshCw />
          {tr('common.refresh')}
        </button>
      </div>
      <div className="au-logs">
        <section className="au-card au-log-table">
          <div className="au-scroll">
            <div className="au-log-row au-columns">
              {columns.map((key) => (
                <span key={key}>{tr(`schedule.runColumns.${key}`)}</span>
              ))}
            </div>
            {visible.map(({ run, automation }) => {
              const summary = run.executionSummary;
              const detail =
                missingSource(run.error)?.summary(tr) ||
                checkSummary(run.error, tr) ||
                run.error ||
                (summary
                  ? summary.skippedNodeIds.length
                    ? t('schedule.executionSummary', {
                        executed: summary.executedNodeIds.length,
                        skipped: summary.skippedNodeIds.length,
                      })
                    : t('automationUI.executed', { count: summary.executedNodeIds.length })
                  : '—');
              return (
                <button
                  key={run.id}
                  className="au-log-row"
                  aria-pressed={active?.run.id === run.id}
                  onClick={() => setSelected(run.id)}
                >
                  <strong title={automation.name}>{automation.name}</strong>
                  <Status run={run} />
                  <span>{tr(`schedule.runReason.${run.triggerReason}`)}</span>
                  <span>{stamp(getRunSortTime(run), true)}</span>
                  <span>{formatDurationMs(run.durationMs)}</span>
                  <span>{t('automationUI.artifactCount', { count: run.artifactCount })}</span>
                  <span>
                    {run.deliveryStatus
                      ? tr(`schedule.deliveryStatus.${run.deliveryStatus}`)
                      : tr('schedule.deliveryNotConfigured')}
                  </span>
                  <span title={detail} data-status={run.status}>
                    {detail}
                  </span>
                </button>
              );
            })}
            {!visible.length && (
              <p className="au-empty">
                {tr(
                  isLoading
                    ? 'schedule.runsLoading'
                    : history?.failed
                      ? 'schedule.runsLoadFailed'
                      : history && filtered
                        ? 'automationUI.noMatchingRuns'
                        : 'schedule.runsEmpty'
                )}
              </p>
            )}
          </div>
          <footer aria-live="polite">
            {isLoading ? (
              visible.length > 0 && tr('schedule.runsLoading')
            ) : history?.failed ? (
              visible.length > 0 && tr('schedule.runsLoadFailed')
            ) : (
              <>
                {t(history?.more ? 'automationUI.shownRecords' : 'automationUI.records', {
                  count: visible.length,
                })}
                {history?.more && (
                  <button type="button" className="au-log-more" onClick={history.onMore}>
                    {tr('automationUI.moreRecords')}
                  </button>
                )}
              </>
            )}
          </footer>
        </section>
        {active && (
          <RunDetails
            key={`${active.run.id}:${active.run.artifactCount}`}
            entry={active}
            automations={automations}
            onRefresh={onRefresh}
            tr={tr}
          />
        )}
      </div>
    </>
  );
}
