import { existsSync } from 'node:fs';
import { app } from 'electron';
import { join } from 'node:path';
import Store from 'electron-store';
import { DEFAULT_AUTO_CONNECT } from '../../shared/contracts/cloud-datasource';
import type { AppConfig, InstalledPlugin, McpServerConfig } from '../../shared/contracts';
import {
  DEFAULT_REMOTE_CONFIG,
  type PairedUser,
  type RemoteConfig,
} from '../../shared/contracts/remote';
import type { CloudDatasourcePersisted } from '../features/cloud-datasource/service';

export interface Settings {
  application: Partial<AppConfig>;
  locale: 'en' | 'zh' | null;
  mcpServers: McpServerConfig[];
  remote: RemoteConfig & { pairedUsers: PairedUser[] };
  cloudDatasource: CloudDatasourcePersisted;
  plugins: InstalledPlugin[];
}

type SettingsFile = Settings & { settingsVersion: number };
const SETTINGS_VERSION = 1;

export function createRemoteDefaults(): Settings['remote'] {
  return { ...structuredClone(DEFAULT_REMOTE_CONFIG), pairedUsers: [] };
}

// Open without defaults so reading an old store neither creates nor rewrites it.
function readPreviousStore<T extends object>(name: string, encryptionKey?: string): Partial<T> {
  const cwd = app.getPath('userData');
  if (!existsSync(join(cwd, name + '.json'))) return {};
  const options = { name, cwd, encryptionKey };
  try {
    return new Store<Partial<T>>(options).store;
  } catch {
    // Parser errors can quote the contents of credentials or request headers.
    throw new Error(`Cannot import ${name}.json into SQLite`);
  }
}

function collectPreviousSettings(): SettingsFile {
  const application = readPreviousStore<AppConfig>('config', 'sophron-config-stable-v1');
  const remote = readPreviousStore<Settings['remote']>('remote-config', 'sophron-remote-stable-v1');
  const cloud = readPreviousStore<CloudDatasourcePersisted>(
    'cloud-datasource',
    'sophron-cloud-datasource-stable-v1'
  );
  const mcp = readPreviousStore<{ servers: McpServerConfig[] }>('mcp-config');
  const registry = readPreviousStore<{ plugins: InstalledPlugin[] }>('plugin-registry');
  return {
    settingsVersion: SETTINGS_VERSION,
    application,
    locale: null,
    mcpServers: mcp.servers ?? [],
    plugins: registry.plugins ?? [],
    remote: { ...createRemoteDefaults(), ...remote },
    cloudDatasource: {
      config: null,
      autoConnect: DEFAULT_AUTO_CONNECT,
      groups: [],
      versions: {},
      schemaVersion: 0,
      ...cloud,
    },
  };
}

function isRecord(value: unknown): boolean {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Check section boundaries before allowing any module to normalize and save its own data.
export function validateSettings(settings: Partial<Settings>): asserts settings is Settings {
  if (
    !isRecord(settings.application) ||
    (settings.locale !== null && settings.locale !== 'en' && settings.locale !== 'zh') ||
    !Array.isArray(settings.mcpServers) ||
    !Array.isArray(settings.plugins) ||
    !isRecord(settings.remote?.gateway) ||
    !isRecord(settings.remote?.channels) ||
    !Array.isArray(settings.remote?.pairedUsers) ||
    !Array.isArray(settings.cloudDatasource?.groups) ||
    !isRecord(settings.cloudDatasource?.versions)
  ) {
    throw new Error('Invalid settings sections');
  }
}

export function importPreviousSettings(): Settings {
  const settings = existsSync(join(app.getPath('userData'), 'settings.json'))
    ? readPreviousStore<SettingsFile>('settings', 'sophron-settings-stable-v1')
    : collectPreviousSettings();
  if (settings.settingsVersion !== SETTINGS_VERSION) throw new Error('Unsupported settings format');
  validateSettings(settings);
  const remote = settings.remote;
  if (remote.gateway.auth?.mode === 'pairing') {
    remote.gateway.auth = {
      mode: 'allowlist',
      allowlist: remote.pairedUsers.map((user) => `${user.channelType}:${user.userId}`),
      requirePairing: false,
    };
  }
  return settings;
}
