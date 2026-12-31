import { notifyDataPipelineCompleted } from '../../app/notifications';
import { resolveModelRuntimeConfigForAutomation } from '../../core/runtime-config';
import { registerDataIpcHandlers } from '../../data/ipc/register-data-ipc';
import { logError } from '../../utils/logger';
import { requireDataPipelineStore, requireDataCommandService } from '../../core/data/service';

export function registerDataIpc(): void {
  registerDataIpcHandlers({
    requireDataPipelineStore,
    requireDataCommandService,
    resolveModelRuntimeConfig: resolveModelRuntimeConfigForAutomation,
    notifyDataPipelineCompleted,
    logError,
  });
}
