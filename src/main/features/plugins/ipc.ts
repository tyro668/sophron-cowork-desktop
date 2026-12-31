import { coreContext } from '../../core/context';
import { handleIpc } from '../../ipc-handle';
import { logError } from '../../utils/logger';

export function registerPluginsIpc(): void {
  handleIpc(
    'plugins.listCatalog',
    async (
      _event,
      options?: {
        installableOnly?: boolean;
        source?: 'skillhub' | 'claude-marketplace' | 'all';
        page?: number;
        pageSize?: number;
      }
    ) => {
      try {
        if (!coreContext.pluginRuntimeService) {
          throw new Error('PluginRuntimeService not initialized');
        }
        return await coreContext.pluginRuntimeService.listCatalog(options);
      } catch (error) {
        logError('[Plugins] Error listing catalog:', error);
        throw error;
      }
    }
  );

  handleIpc('plugins.listInstalled', async () => {
    try {
      if (!coreContext.pluginRuntimeService) {
        throw new Error('PluginRuntimeService not initialized');
      }
      return coreContext.pluginRuntimeService.listInstalled();
    } catch (error) {
      logError('[Plugins] Error listing installed plugins:', error);
      throw error;
    }
  });

  handleIpc('plugins.install', async (_event, pluginName: string) => {
    try {
      if (!coreContext.pluginRuntimeService) {
        throw new Error('PluginRuntimeService not initialized');
      }
      const result = await coreContext.pluginRuntimeService.install(pluginName);
      coreContext.sessionManager?.invalidateSkillsSetup();
      return result;
    } catch (error) {
      logError('[Plugins] Error installing plugin:', error);
      throw error;
    }
  });

  handleIpc('plugins.setEnabled', async (_event, pluginId: string, enabled: boolean) => {
    try {
      if (!coreContext.pluginRuntimeService) {
        throw new Error('PluginRuntimeService not initialized');
      }
      const result = await coreContext.pluginRuntimeService.setEnabled(pluginId, enabled);
      coreContext.sessionManager?.invalidateSkillsSetup();
      return result;
    } catch (error) {
      logError('[Plugins] Error toggling plugin:', error);
      throw error;
    }
  });

  handleIpc(
    'plugins.setComponentEnabled',
    async (
      _event,
      pluginId: string,
      component: 'skills' | 'commands' | 'agents' | 'hooks' | 'mcp',
      enabled: boolean
    ) => {
      try {
        if (!coreContext.pluginRuntimeService) {
          throw new Error('PluginRuntimeService not initialized');
        }
        const result = await coreContext.pluginRuntimeService.setComponentEnabled(
          pluginId,
          component,
          enabled
        );
        if (component === 'skills') {
          coreContext.sessionManager?.invalidateSkillsSetup();
        }
        return result;
      } catch (error) {
        logError('[Plugins] Error toggling plugin component:', error);
        throw error;
      }
    }
  );

  handleIpc('plugins.uninstall', async (_event, pluginId: string) => {
    try {
      if (!coreContext.pluginRuntimeService) {
        throw new Error('PluginRuntimeService not initialized');
      }
      const result = await coreContext.pluginRuntimeService.uninstall(pluginId);
      coreContext.sessionManager?.invalidateSkillsSetup();
      return result;
    } catch (error) {
      logError('[Plugins] Error uninstalling plugin:', error);
      throw error;
    }
  });
}
