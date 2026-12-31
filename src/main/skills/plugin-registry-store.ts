import { settingsStore } from '../config/settings-store';
import type { InstalledPlugin } from '../../shared/contracts';

class PluginRegistryStore {
  list(): InstalledPlugin[] {
    return settingsStore
      .read('plugins')
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  get(pluginId: string): InstalledPlugin | undefined {
    return settingsStore.read('plugins').find((plugin) => plugin.pluginId === pluginId);
  }

  save(plugin: InstalledPlugin): InstalledPlugin {
    const plugins = settingsStore.read('plugins');
    const index = plugins.findIndex((item) => item.pluginId === plugin.pluginId);
    if (index >= 0) {
      plugins[index] = plugin;
    } else {
      plugins.push(plugin);
    }
    settingsStore.write('plugins', plugins);
    return plugin;
  }

  delete(pluginId: string): boolean {
    const plugins = settingsStore.read('plugins');
    const filtered = plugins.filter((item) => item.pluginId !== pluginId);
    if (filtered.length === plugins.length) {
      return false;
    }
    settingsStore.write('plugins', filtered);
    return true;
  }
}

export const pluginRegistryStore = new PluginRegistryStore();
