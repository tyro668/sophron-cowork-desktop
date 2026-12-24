import type { Automation } from '../../../types';

export function hasInvalidConfiguration(task: Automation): boolean {
  return !!(task.invalidMetadata || task.actionGraph.invalid);
}

export function canRunAutomation(task: Automation): boolean {
  return !hasInvalidConfiguration(task) && !task.lockedRunId && task.status !== 'running';
}
