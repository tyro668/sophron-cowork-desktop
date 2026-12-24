import type { AutomationStore } from './automation-store';
import { isDeepStrictEqual } from 'node:util';
import { CLOUD_SYNC_ACTION } from '../../shared/automation/cloud-sync';
import type { Automation } from '../../shared/automation/types';

// Compare the executable definition, not updatedAt (also changed by locks, renames
// and advancing the timer) or the already advanced nextRunAt. Legacy edge IDs may
// be generated on read; only the endpoints and bindings affect execution.
function executablePlan(task: Automation) {
  return {
    projectId: task.projectId,
    nodes: task.actionGraph.nodes.map(
      ({ id, type, enabled, config, failurePolicy, inputBindings }) => ({
        id,
        type,
        enabled,
        config,
        failurePolicy,
        inputBindings,
      })
    ),
    edges: task.actionGraph.edges.map(({ sourceNodeId, targetNodeId, inputKey, outputKey }) => ({
      sourceNodeId,
      targetNodeId,
      inputKey,
      outputKey,
    })),
    failurePolicy: task.failurePolicy,
    delivery: task.delivery,
  };
}

export function hasCloudOutput(task: Automation): boolean {
  return task.actionGraph.nodes.some(
    (node) => node.type === CLOUD_SYNC_ACTION && node.config.direction === 'output'
  );
}

export function sameExecutionPlan(source: Automation, current: Automation): boolean {
  return isDeepStrictEqual(executablePlan(source), executablePlan(current));
}

// Only automatic dispatches depend on the trigger and per-table conditions.
// A manual click requests all enabled actions, independently of the schedule.
export function sameTriggerConditions(source: Automation, current: Automation): boolean {
  return (
    isDeepStrictEqual(source.trigger, current.trigger) &&
    isDeepStrictEqual(source.tableBindings, current.tableBindings)
  );
}

// Only advance waiting snapshots on a successful compare-and-save by cloud.sync.
// A service update (including a manual change of just the version) is not a receipt.
// Track waiting requests, not a history of file IDs or version numbers.
interface PendingPlan {
  source: Automation;
}
const waiting = new WeakMap<AutomationStore, Set<PendingPlan>>();

export function trackCloudOutput(store: AutomationStore, plan: PendingPlan): () => void {
  const plans = waiting.get(store) ?? new Set<PendingPlan>();
  waiting.set(store, plans);
  plans.add(plan);
  return () => plans.delete(plan);
}

export function advanceCloudOutputPlans(
  store: AutomationStore,
  before: Automation,
  actionGraph: Automation['actionGraph']
) {
  for (const plan of waiting.get(store) ?? []) {
    if (plan.source.id !== before.id || !sameExecutionPlan(plan.source, before)) continue;
    // Do not import a changed trigger, binding or deadline into the old request.
    plan.source = { ...plan.source, actionGraph };
  }
}
