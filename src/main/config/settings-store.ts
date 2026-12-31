import type Database from 'better-sqlite3';
import type { AppConfig } from '../../shared/contracts';
import { initDatabase } from '../db/database';
import {
  createSecretCipher,
  type SecretCipher,
  createSettingsKey,
  loadSettingsKey,
  encryptSettings,
  decryptSettings,
} from './settings-encryption';
import { importPreviousSettings, validateSettings, type Settings } from './settings-import';

export { createRemoteDefaults } from './settings-import';

const KEY_RECORD = 'settings.key';
const APPLICATION_GROUPS = ['general', 'models', 'memory', 'analysis', 'security'] as const;
const MODULES = ['locale', 'mcpServers', 'remote', 'cloudDatasource', 'plugins'] as const;
type ApplicationGroup = (typeof APPLICATION_GROUPS)[number];
type Module = (typeof MODULES)[number];
type Namespace = ApplicationGroup | Module;

function splitApplication(
  config: Partial<AppConfig>
): Record<ApplicationGroup, Partial<AppConfig>> {
  const {
    theme,
    accentTheme,
    logoVariant,
    keepDockIconOnClose,
    defaultWorkdir,
    globalSkillsPath,
    enableDevLogs,
    memoryEnabled,
    memoryRuntime,
    personalAnalysis,
    permissionPolicy,
    sandboxEnabled,
    ...models
  } = config;
  return {
    general: {
      theme,
      accentTheme,
      logoVariant,
      keepDockIconOnClose,
      defaultWorkdir,
      globalSkillsPath,
      enableDevLogs,
    },
    memory: { memoryEnabled, memoryRuntime },
    security: { permissionPolicy, sandboxEnabled },
    analysis: { personalAnalysis },
    models,
  };
}

function initializeSettings(db: Database.Database): Buffer {
  const descriptor = db.prepare('SELECT value FROM app_meta WHERE key = ?').pluck().get(KEY_RECORD);
  if (typeof descriptor === 'string') return loadSettingsKey(descriptor);
  if (db.prepare('SELECT 1 FROM app_settings LIMIT 1').get())
    throw new Error('Missing settings key');

  if (db.pragma('query_only', { simple: true }))
    throw new Error('Cannot initialize settings in a read-only database');
  const previous = importPreviousSettings();
  const { key, descriptor: newDescriptor } = createSettingsKey();
  const insert = db.prepare(
    'INSERT INTO app_settings (namespace, value, updated_at) VALUES (?, ?, ?)'
  );
  const groups = splitApplication(previous.application);
  const now = Date.now();
  for (const namespace of APPLICATION_GROUPS) {
    insert.run(namespace, encryptSettings(key, namespace, JSON.stringify(groups[namespace])), now);
  }
  for (const namespace of MODULES) {
    insert.run(
      namespace,
      encryptSettings(key, namespace, JSON.stringify(previous[namespace])),
      now
    );
  }
  db.prepare('INSERT INTO app_meta (key, value) VALUES (?, ?)').run(KEY_RECORD, newDescriptor);
  return key;
}

class SettingsConnection {
  private readonly key: Buffer;
  readonly secrets: SecretCipher;
  private readonly select: Database.Statement<[string], Buffer>;
  private readonly update: Database.Statement<[Buffer, number, string]>;

  constructor(
    readonly db: Database.Database,
    snapshotKey?: Buffer
  ) {
    const readOnly = db.pragma('query_only', { simple: true });
    const initialize = db.transaction(() => initializeSettings(db));
    this.key = snapshotKey ?? (readOnly ? initialize.deferred() : initialize.immediate());
    this.secrets = createSecretCipher(this.key);
    this.select = db
      .prepare<[string], Buffer>('SELECT value FROM app_settings WHERE namespace = ?')
      .pluck();
    this.update = db.prepare(
      'UPDATE app_settings SET value = ?, updated_at = ? WHERE namespace = ?'
    );
    validateSettings({
      application: this.readApplication(),
      locale: this.read('locale'),
      mcpServers: this.read('mcpServers'),
      remote: this.read('remote'),
      cloudDatasource: this.read('cloudDatasource'),
      plugins: this.read('plugins'),
    });
  }

  private readJson(namespace: Namespace): string {
    const value = this.select.get(namespace);
    if (!value) throw new Error(`Missing settings section: ${namespace}`);
    return decryptSettings(this.key, namespace, value);
  }

  read<K extends Module>(namespace: K): Settings[K] {
    return JSON.parse(this.readJson(namespace));
  }

  readApplication(): Partial<AppConfig> {
    const result: Partial<AppConfig> = Object.create(null);
    for (const group of APPLICATION_GROUPS) Object.assign(result, JSON.parse(this.readJson(group)));
    return result;
  }

  write(namespace: Namespace, value: unknown): void {
    const json = JSON.stringify(value);
    if (this.readJson(namespace) === json) return;
    const encrypted = encryptSettings(this.key, namespace, json);
    this.update.run(encrypted, Date.now(), namespace);
  }

  writeApplication(config: AppConfig): void {
    const groups = splitApplication(config);
    this.db.transaction(() => {
      for (const group of APPLICATION_GROUPS) this.write(group, groups[group]);
    })();
  }
}

export function validateSnapshotSettings(db: Database.Database, key: Buffer): void {
  new SettingsConnection(db, key);
}

// Module imports run before Electron is ready. Acquire the shared connection only on first use.
class SettingsStore {
  private connection?: SettingsConnection;

  private get storage(): SettingsConnection {
    if (!this.connection?.db.open) this.connection = new SettingsConnection(initDatabase().raw);
    return this.connection;
  }

  get path(): string {
    return this.storage.db.name;
  }

  get secrets(): SecretCipher {
    return this.storage.secrets;
  }

  readApplication(): Partial<AppConfig> {
    return this.storage.readApplication();
  }

  writeApplication(config: AppConfig): void {
    this.storage.writeApplication(config);
  }

  read<K extends Module>(namespace: K): Settings[K] {
    return this.storage.read(namespace);
  }

  write<K extends Module>(namespace: K, value: Settings[K]): void {
    this.storage.write(namespace, value);
  }
}

export type ApplicationSettings = Pick<
  SettingsStore,
  'readApplication' | 'writeApplication' | 'path'
>;
export const settingsStore = new SettingsStore();
