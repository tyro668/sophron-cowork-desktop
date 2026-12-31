import { ipcRenderer } from 'electron';
import type { MigrationApi } from '../../shared/contracts/migration';

export function createMigrationApi(): MigrationApi {
  return {
    matchSources: () => ipcRenderer.invoke('migration.matchSources'),
    remapSources: (ticket) => ipcRenderer.invoke('migration.remapSources', ticket),
    overview: () => ipcRenderer.invoke('migration.overview'),
    exportLibrary: () => ipcRenderer.invoke('migration.export'),
    preview: (code) => ipcRenderer.invoke('migration.preview', code),
    cancel: (ticket) => ipcRenderer.invoke('migration.cancel', ticket),
    restore: (ticket, name) => ipcRenderer.invoke('migration.restore', ticket, name),
    switchLibrary: (id) => ipcRenderer.invoke('migration.switch', id),
    activate: (service) => ipcRenderer.invoke('migration.activate', service),
  };
}
