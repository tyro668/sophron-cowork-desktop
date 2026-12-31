import { coreContext } from '../../core/context';
import { routeEvent } from '../../core/events';
import { configStore } from '../../config/config-store';
import { handleIpc } from '../../ipc-handle';

export function registerMemoryIpc(): void {
  handleIpc('memory.getOverview', (_event, cwd?: string) => {
    if (!coreContext.memoryService) {
      throw new Error('Memory service not initialized');
    }
    return coreContext.memoryService.getOverview(cwd);
  });

  handleIpc(
    'memory.search',
    (
      _event,
      payload: {
        query: string;
        cwd?: string;
        sourceWorkspace?: string | null;
        scope?: 'workspace' | 'global' | 'all';
        limit?: number;
      }
    ) => {
      if (!coreContext.memoryService) {
        throw new Error('Memory service not initialized');
      }
      return coreContext.memoryService.search(payload);
    }
  );

  handleIpc('memory.read', (_event, id: string) => {
    if (!coreContext.memoryService) {
      throw new Error('Memory service not initialized');
    }
    return coreContext.memoryService.read(id);
  });

  handleIpc('memory.listCoreEntries', () => {
    if (!coreContext.memoryService) {
      throw new Error('Memory service not initialized');
    }
    return coreContext.memoryService.listCoreEntries();
  });

  handleIpc(
    'memory.updateCoreEntry',
    (
      _event,
      combinedKey: string,
      updates: {
        key?: string;
        value?: string;
        confidence?: number;
        status?: 'active' | 'pending' | 'rejected' | 'archived';
      }
    ) => {
      if (!coreContext.memoryService) {
        throw new Error('Memory service not initialized');
      }
      return coreContext.memoryService.updateCoreEntry(combinedKey, updates);
    }
  );

  handleIpc('memory.deleteCoreEntry', (_event, combinedKey: string) => {
    if (!coreContext.memoryService) {
      throw new Error('Memory service not initialized');
    }
    return coreContext.memoryService.deleteCoreEntry(combinedKey);
  });

  handleIpc('memory.listProjectEntries', (_event, workspaceKey?: string | null) => {
    if (!coreContext.memoryService) {
      throw new Error('Memory service not initialized');
    }
    return coreContext.memoryService.listProjectEntries(workspaceKey);
  });

  handleIpc(
    'memory.updateProjectEntry',
    (
      _event,
      id: string,
      updates: {
        key?: string;
        value?: string;
        confidence?: number;
        status?: 'active' | 'pending' | 'rejected' | 'archived';
      }
    ) => {
      if (!coreContext.memoryService) {
        throw new Error('Memory service not initialized');
      }
      return coreContext.memoryService.updateProjectEntry(id, updates);
    }
  );

  handleIpc('memory.deleteProjectEntry', (_event, id: string) => {
    if (!coreContext.memoryService) {
      throw new Error('Memory service not initialized');
    }
    return coreContext.memoryService.deleteProjectEntry(id);
  });

  handleIpc('memory.rebuildWorkspace', async (_event, cwd: string) => {
    if (!coreContext.memoryService) {
      throw new Error('Memory service not initialized');
    }
    return coreContext.memoryService.rebuildWorkspace(cwd);
  });

  handleIpc('memory.clearWorkspace', (_event, cwd: string) => {
    if (!coreContext.memoryService) {
      throw new Error('Memory service not initialized');
    }
    return coreContext.memoryService.clearWorkspace(cwd);
  });

  handleIpc('memory.clearCoreMemory', () => {
    if (!coreContext.memoryService) {
      throw new Error('Memory service not initialized');
    }
    return coreContext.memoryService.clearCoreMemory();
  });

  handleIpc('memory.rebuildAll', async () => {
    if (!coreContext.memoryService) {
      throw new Error('Memory service not initialized');
    }
    return coreContext.memoryService.rebuildAll();
  });

  handleIpc('memory.listFiles', () => {
    if (!coreContext.memoryService) {
      throw new Error('Memory service not initialized');
    }
    return coreContext.memoryService.listFiles();
  });

  handleIpc('memory.readFile', (_event, filePath: string) => {
    if (!coreContext.memoryService) {
      throw new Error('Memory service not initialized');
    }
    return coreContext.memoryService.readFile(filePath);
  });

  handleIpc('memory.inspectSession', (_event, sessionId: string, workspaceKey?: string) => {
    if (!coreContext.memoryService) {
      throw new Error('Memory service not initialized');
    }
    return coreContext.memoryService.inspectSession(sessionId, workspaceKey);
  });

  handleIpc('memory.listInjections', (_event, limit?: number) => {
    if (!coreContext.memoryService) {
      throw new Error('Memory service not initialized');
    }
    return coreContext.memoryService.listInjections(limit);
  });

  handleIpc('memory.setEnabled', (_event, enabled: boolean) => {
    if (!coreContext.memoryService) {
      throw new Error('Memory service not initialized');
    }
    const result = coreContext.memoryService.setEnabled(enabled);
    coreContext.sessionManager?.clearAllCachedAgentSessions();
    routeEvent({
      type: 'config.status',
      payload: {
        isConfigured: configStore.isConfigured(),
        config: configStore.getAll(),
      },
    });
    return result;
  });
}
