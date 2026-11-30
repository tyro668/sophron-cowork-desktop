import { ipcRenderer } from 'electron';
import type {
  CloudDatasourceActionResult,
  CloudDatasourceGroupInput,
  CloudDatasourceState,
  CloudDatasourceTableRefInput,
  CloudDatasourceTablePreview,
} from '../../shared/contracts';
import type { ElectronApi } from '../../shared/contracts/electron-api';

export function createCloudDatasourceApi(): ElectronApi['cloudDatasource'] {
  return {
    getState: (): Promise<CloudDatasourceState> => ipcRenderer.invoke('cloudDatasource.getState'),
    importConfig: (): Promise<CloudDatasourceActionResult> =>
      ipcRenderer.invoke('cloudDatasource.importConfig'),
    clearConfig: (): Promise<CloudDatasourceActionResult> =>
      ipcRenderer.invoke('cloudDatasource.clearConfig'),
    connect: (): Promise<CloudDatasourceActionResult> =>
      ipcRenderer.invoke('cloudDatasource.connect'),
    disconnect: (): Promise<CloudDatasourceActionResult> =>
      ipcRenderer.invoke('cloudDatasource.disconnect'),
    setAutoConnect: (enabled: boolean): Promise<CloudDatasourceActionResult> =>
      ipcRenderer.invoke('cloudDatasource.setAutoConnect', enabled),
    addGroup: (input: CloudDatasourceGroupInput): Promise<CloudDatasourceActionResult> =>
      ipcRenderer.invoke('cloudDatasource.addGroup', input),
    updateGroup: (
      id: string,
      input: CloudDatasourceGroupInput
    ): Promise<CloudDatasourceActionResult> =>
      ipcRenderer.invoke('cloudDatasource.updateGroup', id, input),
    deleteGroup: (id: string): Promise<CloudDatasourceActionResult> =>
      ipcRenderer.invoke('cloudDatasource.deleteGroup', id),
    addTableRefs: (
      groupId: string,
      refs: CloudDatasourceTableRefInput[]
    ): Promise<CloudDatasourceActionResult> =>
      ipcRenderer.invoke('cloudDatasource.addTableRefs', groupId, refs),
    updateTableRef: (
      groupId: string,
      reportName: string,
      input: { reportName: string }
    ): Promise<CloudDatasourceActionResult> =>
      ipcRenderer.invoke('cloudDatasource.updateTableRef', groupId, reportName, input),
    deleteTable: (groupId: string, reportName: string): Promise<CloudDatasourceActionResult> =>
      ipcRenderer.invoke('cloudDatasource.deleteTable', groupId, reportName),
    refreshTables: (groupId?: string): Promise<CloudDatasourceActionResult> =>
      ipcRenderer.invoke('cloudDatasource.refreshTables', groupId),
    previewTable: (groupId: string, reportName: string): Promise<CloudDatasourceTablePreview> =>
      ipcRenderer.invoke('cloudDatasource.previewTable', groupId, reportName),
    onState: (callback: (state: CloudDatasourceState) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, state: CloudDatasourceState) =>
        callback(state);
      ipcRenderer.on('cloudDatasource.state', listener);
      return () => ipcRenderer.removeListener('cloudDatasource.state', listener);
    },
  };
}
