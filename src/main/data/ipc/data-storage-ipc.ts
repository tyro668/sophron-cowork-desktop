import { shell } from 'electron';
import { existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { handleIpc } from '../../ipc-handle';
import type { DataIpcContext } from './types';

export function registerDataStorageIpc({
  requireDataPipelineStore,
}: Pick<DataIpcContext, 'requireDataPipelineStore'>) {
  handleIpc('data.getDuckDbPath', () => requireDataPipelineStore().dbPath);
  handleIpc('data.showDuckDbInFolder', async () => {
    const path = requireDataPipelineStore().dbPath;
    // A newly restored library may have only SQLite metadata. Never create a file
    // or search other workspaces for another database with the same name.
    if (!existsSync(path)) return (await shell.openPath(dirname(path))) === '';
    shell.showItemInFolder(path);
    return true;
  });
}
