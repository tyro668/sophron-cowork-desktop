import { isMigrationPaused } from '../migration/libraries';
import {
  trackCloudOutput,
  hasCloudOutput,
  sameExecutionPlan,
  sameTriggerConditions,
} from './automation-dispatch-plan';
import { assertMetadataReady } from './automation-metadata';
import { orderActions, bindActionInputs } from './automation-inputs';
import { TemporaryOutputGuard, TemporaryOutputError } from './temporary-output-guard';
import { dataOperationMessage, harnessMessage } from '../utils/harness-messages';
import { planTableExecution } from '../../shared/automation/table-execution-plan';
import { tableBindingKey } from '../../shared/automation/table-bindings';
import { automationRunScope, automationTableChangeScope } from './automation-run-scope';
import type {
  Automation,
  AutomationTableTriggerContext,
  AutomationArtifact,
  AutomationRun,
  AutomationRunStep,
  AutomationTriggerReason,
} from '../../shared/automation/types';
import type { AutomationStore } from './automation-store';
import { AutomationActionRegistry, type AutomationRunLogEvent } from './automation-action-registry';

export interface AutomationRunnerOptions {
  store: AutomationStore;
  registry: AutomationActionRegistry;
  maxConcurrentRuns?: number;
  now?: () => number;
  deliver?: (
    automation: Automation,
    run: AutomationRun,
    artifacts: AutomationArtifact[]
  ) => Promise<AutomationRun['deliveryStatus']>;
  notifyRunFinished?: (automation: Automation, run: AutomationRun) => void;
}

interface TimerDispatch {
  isDue: () => boolean;
  onStart?: (current: Automation) => void;
}

interface QueuedAutomationRun {
  run: AutomationRun;
  executionReason: AutomationTriggerReason;
  ancestors: readonly string[];
  context?: AutomationTableTriggerContext;
  source: Automation;
  untrack?: () => void;
  timer?: TimerDispatch;
}

export class AutomationRunner {
  private readonly store: AutomationStore;
  private readonly registry: AutomationActionRegistry;
  private readonly maxConcurrentRuns: number;
  private readonly now: () => number;
  private readonly deliver?: AutomationRunnerOptions['deliver'];
  private readonly notifyRunFinished?: AutomationRunnerOptions['notifyRunFinished'];
  private runningCount = 0;
  private readonly queued: QueuedAutomationRun[] = [];
  private readonly idleWaiters = new Set<() => void>();

  /** Hosts stop scheduling before awaiting work already admitted by a timer. */
  async waitForIdle(): Promise<void> {
    if (this.runningCount || this.queued.length)
      await new Promise<void>((resolve) => this.idleWaiters.add(resolve));
  }

  private notifyIdleIfDrained(): void {
    if (this.runningCount || this.queued.length) return;
    for (const resolve of this.idleWaiters) resolve();
    this.idleWaiters.clear();
  }

  constructor(options: AutomationRunnerOptions) {
    this.store = options.store;
    this.registry = options.registry;
    this.maxConcurrentRuns = options.maxConcurrentRuns ?? 4;
    this.now = options.now ?? (() => Date.now());
    this.deliver = options.deliver;
    this.notifyRunFinished = options.notifyRunFinished;
  }

  validateDelivery(delivery: Automation['delivery'] | undefined): void {
    if (delivery?.enabled && !this.deliver) {
      throw new Error(
        `E_DELIVERY_UNAVAILABLE: ${dataOperationMessage('automationDeliveryUnavailable')}`
      );
    }
  }

  run(automation: Automation, reason: 'manual'): Promise<AutomationRun>;
  run(
    automation: Automation,
    reason: AutomationTriggerReason,
    context?: AutomationTableTriggerContext,
    timer?: TimerDispatch
  ): Promise<AutomationRun> | null;
  run(
    automation: Automation,
    reason: AutomationTriggerReason,
    context?: AutomationTableTriggerContext,
    timer?: TimerDispatch
  ): Promise<AutomationRun> | null {
    if (isMigrationPaused('automation')) throw new Error(harnessMessage('migrationPaused'));
    assertMetadataReady(automation);
    // Never merge a new occurrence into an obsolete queued one, even when the
    // replacement deadline passes before the busy slot is released.
    this.revalidateQueuedSchedules(automation);
    if (automation.concurrencyPolicy.overlapPolicy === 'queue_once' || reason === 'output_change') {
      const pending = this.queued.find((entry) => entry.run.automationId === automation.id);
      if (pending) {
        this.mergeQueuedTrigger(pending, reason, context);
        // A click can join a table event whose original plan predates the click.
        // Bind the request to what the user just selected, not the older event.
        if (reason !== 'output_change') pending.source = automation;
        if (timer) pending.timer = timer;
        return Promise.resolve(pending.run);
      }
    }

    if (automation.lockedRunId && automation.concurrencyPolicy.overlapPolicy === 'skip') {
      if (reason === 'manual') throw new Error('Automation is already running');
      return null;
    }

    if (automation.lockedRunId || this.runningCount >= this.maxConcurrentRuns) {
      const run = this.store.createRun({
        automationId: automation.id,
        status: 'queued',
        triggerReason: reason,
        queuedAt: this.now(),
      });
      const pending: QueuedAutomationRun = {
        run,
        executionReason: reason,
        context,
        source: automation,
        timer,
        ancestors: automationRunScope.getStore() ?? [],
      };
      if (hasCloudOutput(automation)) pending.untrack = trackCloudOutput(this.store, pending);
      this.queued.push(pending);
      return Promise.resolve(run);
    }

    timer?.onStart?.(automation);
    return this.execute(automation, reason, undefined, context);
  }

  // Also invalidate on edits so changing a schedule back cannot revive an old tick.
  revalidateQueuedSchedules(current: Automation): void {
    for (let index = this.queued.length - 1; index >= 0; index--) {
      const entry = this.queued[index];
      if (entry.run.automationId !== current.id) continue;
      if (this.retainQueuedRequest(entry, current)) continue;
      this.queued.splice(index, 1);
      entry.untrack?.();
      this.store.updateRun(entry.run.id, { status: 'cancelled', finishedAt: this.now() });
    }
    this.notifyIdleIfDrained();
  }

  private retainQueuedRequest(entry: QueuedAutomationRun, current: Automation): boolean {
    const active = current.enabled && current.status !== 'paused';
    // A coalesced table event must not carry an obsolete cloud authorization
    // into a different destination, even as a fallback after dropping a timer.
    const samePlan = sameExecutionPlan(entry.source, current);
    if (!samePlan && (hasCloudOutput(entry.source) || hasCloudOutput(current))) return false;
    // Local table events still use the latest saved actions and conditions.
    if (entry.executionReason === 'output_change') return active;

    // A click authorizes the selected actions, not a future replacement. This also
    // applies when queue_once merged the click into a file event or timer.
    const manual = entry.executionReason === 'manual';
    if (manual && !samePlan) return false;
    if (manual && !entry.timer) return true;
    if (
      active &&
      samePlan &&
      sameTriggerConditions(entry.source, current) &&
      (!entry.timer || entry.timer.isDue())
    )
      return true;

    // queue_once can coalesce a manual request or an independent table event.
    // Discard the stale timer, including its one-shot disable callback.
    entry.timer = undefined;
    if (manual) return true;
    if (active && entry.context?.tables.length) {
      entry.executionReason = 'output_change';
      return true;
    }
    return false;
  }

  private mergeQueuedTrigger(
    pending: QueuedAutomationRun,
    reason: AutomationTriggerReason,
    context?: AutomationTableTriggerContext
  ): void {
    // Manual runs cover every action. Timers and file events also cover actions outside a changed table.
    if (reason === 'manual' || pending.executionReason === 'output_change') {
      pending.executionReason = reason;
    }
    const tables = new Map(
      [...(pending.context?.tables ?? []), ...(context?.tables ?? [])].map((table) => [
        tableBindingKey(table),
        table,
      ])
    );
    pending.context = { tables: [...tables.values()] };
    pending.ancestors = [
      ...new Set([...pending.ancestors, ...(automationRunScope.getStore() ?? [])]),
    ];
  }

  private async execute(
    automation: Automation,
    reason: AutomationTriggerReason,
    existingRunId?: string,
    context?: AutomationTableTriggerContext
  ): Promise<AutomationRun> {
    this.runningCount += 1;
    try {
      return await automationRunScope.run(
        [...(automationRunScope.getStore() ?? []), automation.id],
        () =>
          automationTableChangeScope.run({ tables: [...(context?.tables ?? [])] }, () =>
            this.executeInScope(
              automation,
              reason,
              existingRunId,
              automationTableChangeScope.getStore()
            )
          )
      );
    } finally {
      this.runningCount = Math.max(0, this.runningCount - 1);
      void this.drainQueue().finally(() => this.notifyIdleIfDrained());
    }
  }

  private async executeInScope(
    automation: Automation,
    reason: AutomationTriggerReason,
    existingRunId?: string,
    context?: AutomationTableTriggerContext
  ): Promise<AutomationRun> {
    const startedAt = this.now();
    // When draining a queued entry, advance its existing run record to `running`
    // instead of orphaning it as a stale `queued` row (which recovery would later
    // mark `cancelled`). Fall back to a fresh run if the record went missing.
    let run =
      (existingRunId
        ? this.store.updateRun(existingRunId, { status: 'running', startedAt })
        : null) ??
      this.store.createRun({
        automationId: automation.id,
        status: 'running',
        triggerReason: reason,
        startedAt,
      });
    this.store.setRuntimeState(automation.id, {
      // The run has its own status. Keep a paused schedule excluded from timers.
      status: automation.status === 'paused' ? 'paused' : 'running',
      lockedRunId: run.id,
      lastError: null,
    });
    const emittedArtifacts: AutomationArtifact[] = [];
    const logs: AutomationRunLogEvent[] = [];
    const outputs = new Map<string, unknown>();
    const skippedNodeIds: string[] = [];
    const steps: AutomationRunStep[] = [];
    const failedPrerequisites = new Set<string>();
    let deferredFailure: Error | undefined;
    const executionSummary = () => ({
      tables: context?.tables ?? [],
      executedNodeIds: [...outputs.keys()],
      skippedNodeIds,
      steps,
    });

    try {
      // Older saved plans may predate save-time validation. Never replay a write.
      this.validateDelivery(automation.delivery);
      const retry = automation.failurePolicy.retry;
      const plan = orderActions(automation.actionGraph, this.registry);
      this.registry.validateRetry(automation.actionGraph, retry);
      const trialGuard = new TemporaryOutputGuard(plan.outgoing);
      for (const node of plan.nodes) {
        if (
          !planTableExecution(automation, reason, context, failedPrerequisites).execute.has(
            node.id
          ) ||
          Object.values(node.inputBindings ?? {}).some(
            (ref) => ref.kind === 'node_output' && !outputs.has(ref.nodeId)
          )
        ) {
          skippedNodeIds.push(node.id);
          steps.push({
            nodeId: node.id,
            type: node.type,
            status: 'skipped',
            startedAt: null,
            finishedAt: null,
            durationMs: null,
          });
          continue;
        }
        const definition = this.registry.get(node.type);
        if (!definition) {
          throw new Error(`Automation action is not registered: ${node.type}`);
        }
        let result: unknown;
        const stepStartedAt = this.now();
        try {
          const config = bindActionInputs(node, outputs, {
            automationId: automation.id,
            runId: run.id,
            projectId: automation.projectId,
          });
          const tableAccess = trialGuard.prepare(node, config);
          await definition.validate?.(config);
          const initialArtifactCount = emittedArtifacts.length;
          const execute = () =>
            definition.execute(
              config,
              {
                automationId: automation.id,
                runId: run.id,
                projectId: automation.projectId,
                now: this.now(),
                outputs,
                tableAccess,
                emitArtifact: (artifact) => {
                  const created = this.store.createArtifact({
                    runId: run.id,
                    sourceNodeId: artifact.sourceNodeId ?? node.id,
                    kind: artifact.kind,
                    title: artifact.title,
                    summary: artifact.summary,
                    mimeType: artifact.mimeType,
                    content: artifact.content,
                    filePath: artifact.filePath,
                    href: artifact.href,
                    dataRef: artifact.dataRef,
                  });
                  emittedArtifacts.push(created);
                },
                log: (event) => logs.push({ ...event, nodeId: event.nodeId ?? node.id }),
              },
              node
            );
          for (let attempt = 1; ; attempt += 1) {
            try {
              result = await execute();
              break;
            } catch (error) {
              if (
                !retry?.enabled ||
                !definition.retrySafe ||
                attempt >= retry.maxAttempts ||
                emittedArtifacts.length !== initialArtifactCount
              )
                throw error;
              await new Promise((resolve) => setTimeout(resolve, retry.backoffMs));
            }
          }
        } catch (error) {
          const stepFinishedAt = this.now();
          steps.push({
            nodeId: node.id,
            type: node.type,
            status: 'failed',
            startedAt: stepStartedAt,
            finishedAt: stepFinishedAt,
            durationMs: Math.max(0, stepFinishedAt - stepStartedAt),
            error: truncateText(error instanceof Error ? error.message : String(error)),
          });
          // Persist one terminal error, never intermediate failed attempts.
          if (node.failurePolicy?.emitErrorArtifact === true) {
            emittedArtifacts.push(
              this.store.createArtifact({
                runId: run.id,
                sourceNodeId: node.id,
                kind: 'text',
                title: dataOperationMessage('automationStepFailed', {
                  name: node.label || node.type,
                }),
                summary: truncateText(error instanceof Error ? error.message : String(error)),
              })
            );
          }
          const policy = node.failurePolicy?.onFailure;
          if (policy !== 'continue' && policy !== 'skip_downstream') throw error;
          // A blocked read or upload cannot be reported as a successful run even with 'continue'.
          if (policy === 'skip_downstream' || error instanceof TemporaryOutputError)
            failedPrerequisites.add(node.id);
          deferredFailure ??= error instanceof Error ? error : new Error(String(error));
          logs.push({
            level: 'error',
            message: error instanceof Error ? error.message : String(error),
            nodeId: node.id,
            timestamp: this.now(),
          });
          continue;
        }
        outputs.set(node.id, result);
        const stepFinishedAt = this.now();
        steps.push({
          nodeId: node.id,
          type: node.type,
          status: 'succeeded',
          startedAt: stepStartedAt,
          finishedAt: stepFinishedAt,
          durationMs: Math.max(0, stepFinishedAt - stepStartedAt),
          output: summarizeStepOutput(result),
        });
      }

      // Continue still permits partial success, but a failed action is never a
      // cancellation. Finish independent branches before reporting a blocked DAG.
      if (deferredFailure && (outputs.size === 0 || failedPrerequisites.size > 0)) {
        throw deferredFailure;
      }
      const deliveryStatus =
        outputs.size > 0 && automation.delivery?.enabled
          ? await this.deliver?.(automation, run, emittedArtifacts)
          : 'skipped';
      const finishedAt = this.now();
      run =
        this.store.updateRun(run.id, {
          status: outputs.size > 0 ? 'succeeded' : 'cancelled',
          executionSummary: executionSummary(),
          finishedAt,
          durationMs: Math.max(0, finishedAt - startedAt),
          artifactCount: emittedArtifacts.length,
          deliveryStatus: deliveryStatus ?? 'skipped',
          createdSessionId: findSessionArtifactId(emittedArtifacts),
        }) ?? run;
      const current = this.store.get(automation.id) ?? automation;
      this.store.setRuntimeState(automation.id, {
        status: current.status === 'paused' ? 'paused' : current.enabled ? 'enabled' : 'disabled',
        lockedRunId: null,
        lastRunAt: finishedAt,
        lastRunStatus: outputs.size > 0 ? 'succeeded' : 'cancelled',
        lastError: null,
      });
      this.notifyRunFinished?.(automation, run);
      return run;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const finishedAt = this.now();
      const deliveryStatus =
        automation.delivery?.enabled && !this.deliver
          ? 'failed'
          : automation.delivery?.enabled && automation.failurePolicy.notifyOnFailure
            ? await this.deliver?.(automation, run, emittedArtifacts)
            : 'skipped';
      run =
        this.store.updateRun(run.id, {
          status: 'failed',
          executionSummary: executionSummary(),
          finishedAt,
          durationMs: Math.max(0, finishedAt - startedAt),
          error: message,
          artifactCount: emittedArtifacts.length,
          deliveryStatus: deliveryStatus ?? 'skipped',
        }) ?? run;
      const current = this.store.get(automation.id) ?? automation;
      const enabled = current.enabled && !automation.failurePolicy.disableOnFailure;
      this.store.setRuntimeState(automation.id, {
        status: !enabled ? 'disabled' : current.status === 'paused' ? 'paused' : 'failed',
        enabled,
        lockedRunId: null,
        lastRunAt: finishedAt,
        lastRunStatus: 'failed',
        lastError: message,
      });
      this.notifyRunFinished?.(automation, run);
      return run;
    }
  }

  private async drainQueue(): Promise<void> {
    while (this.runningCount < this.maxConcurrentRuns && this.queued.length > 0) {
      // An overlap may be waiting for its own automation while other slots are
      // free. Its current run will drain the queue when it releases its lock.
      const index = this.queued.findIndex(
        (entry) => !this.store.get(entry.run.automationId)?.lockedRunId
      );
      if (index < 0) return;
      const [next] = this.queued.splice(index, 1);
      next.untrack?.();
      const current = this.store.get(next.run.automationId);
      if (!current || current.invalidMetadata || !this.retainQueuedRequest(next, current)) {
        this.store.updateRun(next.run.id, { status: 'cancelled', finishedAt: this.now() });
        continue;
      }
      next.timer?.onStart?.(current);
      await automationRunScope.run(next.ancestors, () =>
        this.execute(current, next.executionReason, next.run.id, next.context)
      );
    }
  }
}

function findSessionArtifactId(artifacts: AutomationArtifact[]): string | null {
  return artifacts.find((artifact) => artifact.kind === 'session')?.dataRef?.id ?? null;
}

const STEP_TEXT_LIMIT = 200;

function truncateText(text: string, limit = STEP_TEXT_LIMIT): string {
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
}

/** Compact, size-bounded summary of an action result for the run log. */
export function summarizeStepOutput(result: unknown): string | undefined {
  if (result === undefined || result === null) return undefined;
  if (typeof result === 'string') return truncateText(result);
  if (typeof result !== 'object') return truncateText(String(result));
  const record = result as Record<string, unknown>;
  const parts: string[] = [];
  for (const key of [
    'summary',
    'message',
    'tableName',
    'rawTableName',
    'resultTableName',
    'fileName',
    'writeMode',
    'rowCount',
    'rows',
    'sessionId',
  ]) {
    const value = record[key];
    if (typeof value === 'string' || typeof value === 'number') parts.push(`${key}: ${value}`);
  }
  if (parts.length > 0) return truncateText(parts.join(' · '));
  try {
    return truncateText(JSON.stringify(result));
  } catch {
    return undefined;
  }
}
