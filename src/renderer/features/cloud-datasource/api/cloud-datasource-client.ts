/**
 * Typed IPC adapter for the 云数据源 feature — the only place in the renderer that
 * touches `window.electronAPI.cloudDatasource`.
 */
import type {
  CloudDatasourceGroupInput,
  CloudDatasourceTableRefInput,
} from '../../../../shared/contracts';
import type { ElectronApi } from '../../../../shared/contracts/electron-api';

type CloudDatasourceApi = ElectronApi['cloudDatasource'];

function api(): CloudDatasourceApi {
  const bridge = window.electronAPI?.cloudDatasource;
  if (!bridge) throw new Error('Cloud datasource IPC bridge is unavailable');
  return bridge;
}

export const cloudDatasourceClient = {
  isAvailable(): boolean {
    return Boolean(window.electronAPI?.cloudDatasource);
  },
  getState: () => api().getState(),
  importConfig: () => api().importConfig(),
  clearConfig: () => api().clearConfig(),
  connect: () => api().connect(),
  disconnect: () => api().disconnect(),
  setAutoConnect: (enabled: boolean) => api().setAutoConnect(enabled),
  addGroup: (input: CloudDatasourceGroupInput) => api().addGroup(input),
  updateGroup: (id: string, input: CloudDatasourceGroupInput) => api().updateGroup(id, input),
  deleteGroup: (id: string) => api().deleteGroup(id),
  addTableRefs: (groupId: string, refs: CloudDatasourceTableRefInput[]) =>
    api().addTableRefs(groupId, refs),
  updateTableRef: (groupId: string, reportName: string, input: { reportName: string }) =>
    api().updateTableRef(groupId, reportName, input),
  deleteTable: (groupId: string, reportName: string) => api().deleteTable(groupId, reportName),
  refreshTables: (groupId?: string) => api().refreshTables(groupId),
  previewTable: (groupId: string, reportName: string) => api().previewTable(groupId, reportName),
  onState: (callback: Parameters<CloudDatasourceApi['onState']>[0]) =>
    window.electronAPI?.cloudDatasource?.onState(callback) ?? (() => undefined),
};
