import { CLOUD_SYNC_ACTION, cloudSyncSchema } from '../../shared/automation/cloud-sync';
import type { AutomationActionRegistry } from './automation-action-registry';
import { objectSchema } from './automation-action-registry';
import type { DataCommandService } from '../data/data-command-service';
import type { AutomationStore } from './automation-store';
import { cloudActionState } from './cloud-action-state';

export function registerCloudSyncAction(
  registry: AutomationActionRegistry,
  commands: DataCommandService | undefined,
  store: AutomationStore | undefined
): void {
  const pending = new Map<string, { original: string; updates: Record<string, unknown> }>();
  registry.register({
    type: CLOUD_SYNC_ACTION,
    title: 'Sync between cloud space and local tables',
    category: 'integration',
    icon: 'cloud',
    version: 1,
    defaultConfig: {
      direction: '',
      spaceId: '',
      projectId: '',
    },
    configSchema: objectSchema(
      {
        direction: { type: 'string', enum: ['input', 'output'] },
        syncKey: { type: 'string' },
        spaceId: { type: 'string' },
        projectId: { type: 'string' },
        tableId: { type: 'string' },
        tableKind: { type: 'string', enum: ['analysis', 'base'] },
        tableName: { type: 'string' },
        rawTableId: { type: 'string' },
        rawTableName: { type: 'string' },
        resultTableId: { type: 'string', title: 'Output table' },
        type: { type: 'string', enum: ['drive_file'] },
        writeMode: { type: 'string', enum: ['create', 'replace', 'append'] },
        fileId: { type: 'string' },
        fileName: { type: 'string' },
        version: { type: 'integer' },
      },
      ['direction', 'spaceId', 'projectId']
    ),
    validate: (config) => {
      cloudSyncSchema.parse(config);
    },
    execute: async (raw, context, node) => {
      if (!commands || !store) throw new Error('Cloud sync action is unavailable');
      const config = cloudSyncSchema.parse(raw);
      const state = cloudActionState(store, context.automationId, node, cloudSyncSchema, config);
      if (config.direction === 'input') {
        const result = await commands.syncRawTableFromCloud(
          config,
          config.syncKey ?? `automation-${context.automationId}-${node.id}`
        );
        state.save(result);
        context.emitArtifact({
          sourceNodeId: node.id,
          kind: 'data_input',
          title: result.rawTableName,
          dataRef: { kind: 'raw_table', id: result.rawTableId },
        });
        return { ...config, ...result };
      }
      const key = `${context.automationId}:${node.id}`;
      const recovery = pending.get(key);
      if (recovery) {
        if (recovery.original === JSON.stringify(state.config) && state.save(recovery.updates)) {
          pending.delete(key);
          return state.config;
        }
        pending.delete(key);
      }
      const receipt = await commands.syncResultTableToCloud(
        config.resultTableId,
        config,
        config.syncKey ?? `automation-${context.automationId}-${node.id}`,
        (version) => {
          if (!state.save({ version }))
            throw new Error('Cloud output action changed during execution');
        }
      );
      // A receipt is never a new authorization to change the table, space or project.
      if (
        Object.keys(receipt).some(
          (k) => !['fileId', 'fileName', 'version', 'writeMode'].includes(k)
        )
      ) {
        throw new Error('Cloud sync receipt does not match the selected destination');
      }
      if (config.fileId && 'fileId' in receipt && receipt.fileId !== config.fileId) {
        // The command already completed. Don't invite a duplicate append or
        // apply an unrelated file's identity / version to any future request.
        const message =
          'Cloud sync returned a different file; ignored its receipt. Verify the selected file before running again.';
        context.log({ level: 'warning', message });
        return { ...state.config, message };
      }
      const updates = { ...receipt };
      // Create graduates to replace, but an append must never become a replace.
      if (updates.writeMode !== undefined)
        updates.writeMode = config.writeMode === 'append' ? 'append' : 'replace';
      pending.set(key, { original: JSON.stringify(state.config), updates });
      state.save(updates);
      pending.delete(key);
      context.emitArtifact({
        sourceNodeId: node.id,
        kind: 'data_output',
        title: String(updates.fileName ?? config.resultTableId),
        dataRef: { kind: 'result_table', id: config.resultTableId },
      });
      return { ...state.config, ...updates };
    },
  });
}
