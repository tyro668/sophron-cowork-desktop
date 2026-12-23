import { isDeepStrictEqual } from 'node:util';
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
