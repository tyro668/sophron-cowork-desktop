import { registerRawSourcesIpc } from './raw-sources-ipc';
import { registerAnalysisSpaceIpc } from './analysis-space-ipc';
import { registerDataStorageIpc } from './data-storage-ipc';
import { registerDataGroupsIpc } from './data-groups-ipc';
import { registerDataPipelinesIpc } from './data-pipelines-ipc';
import { registerRawTablesIpc } from './raw-tables-ipc';
import { registerResultTablesIpc } from './result-tables-ipc';
import type { DataIpcContext } from './types';

export function registerDataIpcHandlers(context: DataIpcContext): void {
  registerDataStorageIpc(context);
  registerDataPipelinesIpc(context);
  registerDataGroupsIpc(context);
  registerRawTablesIpc(context);
  registerRawSourcesIpc(() => context.requireDataPipelineStore().rawSources, context.logError);
  registerResultTablesIpc(context);
  registerAnalysisSpaceIpc(context);
}
