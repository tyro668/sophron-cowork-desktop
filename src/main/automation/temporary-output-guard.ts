import { CLOUD_SYNC_ACTION } from '../../shared/automation/cloud-sync';
import type { AutomationActionNode } from '../../shared/automation/types';
import { dataOperationMessage } from '../utils/harness-messages';

export class TemporaryOutputError extends Error {
  constructor() {
    super(`E_TEMPORARY_OUTPUT_SYNC: ${dataOperationMessage('temporaryOutputSync')}`);
  }
}

/** Private to one execution. Never expose a trial's saved destinations as action outputs. */
export class TemporaryOutputGuard {
  private readonly trials = new Map<string, readonly string[] | null>();

  constructor(private readonly outgoing: ReadonlyMap<string, readonly string[]>) {}

  prepare(node: AutomationActionNode, config: Record<string, unknown>) {
    if (
      (node.type === 'data.pipeline.run' || node.type === 'cloud.table.process') &&
      config.outputMode === 'temporary'
    ) {
      // Even onFailure=continue may not upload an old table if target resolution failed.
      this.trials.set(node.id, null);
      return (ids: readonly string[]) => {
        this.trials.set(node.id, ids);
      };
    }
    if (node.type === CLOUD_SYNC_ACTION && config.direction === 'output') {
      const tableId = String(config.resultTableId ?? '').trim();
      for (const [producer, targets] of this.trials) {
        if ((targets === null || targets.includes(tableId)) && this.reaches(producer, node.id)) {
          throw new TemporaryOutputError();
        }
      }
    }
    return undefined;
  }

  // The validated plan includes both explicit edges and node_output bindings.
  private reaches(source: string, target: string): boolean {
    const visit = new Set([source]);
    for (const id of visit) {
      for (const next of this.outgoing.get(id) ?? []) {
        if (next === target) return true;
        visit.add(next);
      }
    }
    return false;
  }
}
