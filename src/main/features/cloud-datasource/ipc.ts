import { dialog, type OpenDialogOptions } from 'electron';

import type {
  CloudDatasourceActionResult,
  CloudDatasourceGroupInput,
  CloudDatasourceTableRefInput,
} from '../../../shared/contracts';
import { appContext } from '../../app/context';
import { handleIpc } from '../../ipc-handle';
import { logError } from '../../utils/logger';
import {
  getCloudDatasourceService,
  importCloudDatasourceConfigFile,
} from '../../core/cloud-datasource/runtime';

async function run(action: () => unknown | Promise<unknown>): Promise<CloudDatasourceActionResult> {
  const service = getCloudDatasourceService();
  try {
    await action();
    return { success: true, state: service.getState() };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logError('[CloudDatasource]', message);
    return { success: false, error: message, state: service.getState() };
  }
}

async function showOpen(options: OpenDialogOptions): Promise<string[]> {
  const win = appContext.mainWindow;
  const result = win
    ? await dialog.showOpenDialog(win, options)
    : await dialog.showOpenDialog(options);
  return result.canceled ? [] : result.filePaths;
}

export function registerCloudDatasourceIpc(): void {
  handleIpc('cloudDatasource.getState', () => getCloudDatasourceService().getState());

  handleIpc('cloudDatasource.importConfig', () =>
    run(async () => {
      const [filePath] = await showOpen({
        properties: ['openFile'],
        filters: [{ name: 'config.yaml', extensions: ['yaml', 'yml'] }],
      });
      if (filePath) await importCloudDatasourceConfigFile(filePath);
    })
  );

  handleIpc('cloudDatasource.clearConfig', () =>
    run(() => getCloudDatasourceService().clearConfig())
  );
  handleIpc('cloudDatasource.connect', () => run(() => getCloudDatasourceService().connect()));
  handleIpc('cloudDatasource.disconnect', () =>
    run(() => getCloudDatasourceService().disconnect())
  );
  handleIpc('cloudDatasource.setAutoConnect', (_event, enabled: boolean) =>
    run(() => getCloudDatasourceService().setAutoConnect(enabled))
  );
  handleIpc('cloudDatasource.addGroup', (_event, input: CloudDatasourceGroupInput) =>
    run(() => getCloudDatasourceService().addGroup(input))
  );
  handleIpc('cloudDatasource.updateGroup', (_event, id: string, input: CloudDatasourceGroupInput) =>
    run(() => getCloudDatasourceService().updateGroup(id, input))
  );
  handleIpc('cloudDatasource.deleteGroup', (_event, id: string) =>
    run(() => getCloudDatasourceService().deleteGroup(id))
  );
  handleIpc(
    'cloudDatasource.addTableRefs',
    (_event, groupId: string, refs: CloudDatasourceTableRefInput[]) =>
      run(() => getCloudDatasourceService().addTableRefs(groupId, refs))
  );
  handleIpc(
    'cloudDatasource.updateTableRef',
    (_event, groupId: string, reportName: string, input: { reportName: string }) =>
      run(() => getCloudDatasourceService().updateTableRef(groupId, reportName, input))
  );
  handleIpc('cloudDatasource.deleteTable', (_event, groupId: string, reportName: string) =>
    run(() => getCloudDatasourceService().deleteTable(groupId, reportName))
  );
  handleIpc('cloudDatasource.refreshTables', (_event, groupId?: string) =>
    run(() => getCloudDatasourceService().refreshTables(groupId))
  );
  handleIpc('cloudDatasource.previewTable', (_event, groupId: string, reportName: string) =>
    getCloudDatasourceService().previewTable(groupId, reportName)
  );
}
