import { CLOUD_SYNC_ACTION } from '../../shared/automation/cloud-sync';
import type { AutomationActionNode } from '../../shared/automation/types';
import type { PipelineTableAccess } from '../data/data-command-types';
import { dataOperationMessage } from '../utils/harness-messages';

export class TemporaryOutputError extends Error {
  constructor(sync: boolean) {
    super(
      sync
        ? `E_TEMPORARY_OUTPUT_SYNC: ${dataOperationMessage('temporaryOutputSync')}`
        : `E_TEMPORARY_OUTPUT_READ: ${dataOperationMessage('temporaryOutputRead')}`
    );
  }
}

/** Private to one execution. Never expose a trial's saved destinations as action outputs. */
export class TemporaryOutputGuard {
  private readonly trials = new Map<string, readonly string[] | null>();
  private readonly commits = new Map<string, readonly string[]>();

  constructor(private readonly outgoing: ReadonlyMap<string, readonly string[]>) {}

  prepare(
    node: AutomationActionNode,
    config: Record<string, unknown>
  ): PipelineTableAccess | undefined {
    const sync = node.type === CLOUD_SYNC_ACTION && config.direction === 'output';
    const upstream = Array.from(this.trials).filter(([id]) => this.reaches(id, node.id));
    const assertReadable = (tableId: string) => {
      for (const [producer, targets] of upstream) {
        if (targets && !targets.includes(tableId)) continue;
        // Only an actual commit between THIS trial and THIS reader can supersede it.
        // A sibling that happened to run earlier in topological order cannot.
        const replaced = Array.from(this.commits).some(
          ([writer, ids]) =>
            ids.includes(tableId) && this.reaches(producer, writer) && this.reaches(writer, node.id)
        );
        if (!replaced) throw new TemporaryOutputError(sync);
      }
    };
    if (sync || node.type === 'data.result.preview') {
      assertReadable(String(config.resultTableId ?? '').trim());
    } else if (node.type === 'data.raw.preview') {
      // Both preview actions ultimately read from the same local table store.
      assertReadable(String(config.rawTableId ?? '').trim());
    }
    if (node.type !== 'data.pipeline.run' && node.type !== 'cloud.table.process') return;
    if (node.type === 'cloud.table.process') {
      // Generated pipelines can preview their local source before binding the workflow.
      const source = config.source as { location?: string; tableId?: string } | undefined;
      if (source?.location === 'local') assertReadable(String(source.tableId ?? '').trim());
    }
    const access: PipelineTableAccess = {};
    if (upstream.length) access.assertResultReadable = assertReadable;
    if (config.outputMode === 'temporary') {
      // Even onFailure=continue must fail closed if target resolution failed.
      this.trials.set(node.id, null);
      access.onTemporaryTargets = (ids) => this.trials.set(node.id, ids);
    } else if (upstream.length) {
      access.onCommittedTargets = (ids) => this.commits.set(node.id, ids);
    }
    return access;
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
