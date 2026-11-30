/**
 * 云数据源服务的进程内单例与生命周期（bootstrap 启动、退出时断开）。
 */
import { readFile } from 'node:fs/promises';

import type { CloudDatasourceState } from '../../../shared/contracts';
import { appContext } from '../../app/context';
import { createAppLocalAgentLogger } from '../../local-agent/app-logger';
import { requireDataPipelineStore } from '../data/service';
import { createCloudTableStoreAdapter } from './referenced-source';
import { CloudDatasourceService } from './service';
import { setRawTableDeletedHook } from '../../data/store/raw-table-deleted-hook';
import { ElectronCloudDatasourceStore } from './store';

let service: CloudDatasourceService | null = null;

function broadcast(state: CloudDatasourceState): void {
  const win = appContext.mainWindow;
  if (win && !win.isDestroyed()) win.webContents.send('cloudDatasource.state', state);
}

export function getCloudDatasourceService(): CloudDatasourceService {
  if (!service) {
    service = new CloudDatasourceService({
      store: new ElectronCloudDatasourceStore(),
      logger: createAppLocalAgentLogger(),
      notify: broadcast,
      tableStore: createCloudTableStoreAdapter(() => requireDataPipelineStore()),
    });
    setRawTableDeletedHook((ids) => service!.pruneRefsForDeletedTables(ids));
  }
  return service;
}

export async function importCloudDatasourceConfigFile(filePath: string): Promise<void> {
  const text = await readFile(filePath, 'utf8');
  getCloudDatasourceService().importConfigText(text, filePath);
}

export function startCloudDatasource(): void {
  getCloudDatasourceService().start();
}

export function stopCloudDatasource(): void {
  service?.stop();
}
