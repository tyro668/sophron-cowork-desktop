import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Store from 'electron-store';

const host = vi.hoisted(() => ({ dir: '', useSystemKey: false }));
vi.mock('electron', () => {
  const app = { getPath: () => host.dir, getVersion: () => '1.0.0' };
  const ipcMain = { on: vi.fn() };
  const safeStorage = {
    isEncryptionAvailable: () => host.useSystemKey,
    getSelectedStorageBackend: () => 'test',
    encryptString: (text: string) => Buffer.from(text).reverse(),
    decryptString: (value: Buffer) => {
      if (!host.useSystemKey) throw new Error('locked');
      return value.reverse().toString();
    },
  };
  return { app, ipcMain, default: { app, ipcMain, safeStorage } };
});
vi.mock('../src/main/utils/logger', () => ({ log: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }));

beforeEach(() => {
  vi.resetModules();
  host.useSystemKey = false;
  host.dir = mkdtempSync(join(tmpdir(), 'jiusi-settings-'));
});
afterEach(async () => {
  (await import('../src/main/db/database')).closeDatabase();
  rmSync(host.dir, { recursive: true, force: true });
});

async function openSettings() {
  const { settingsStore } = await import('../src/main/config/settings-store');
  const { initDatabase } = await import('../src/main/db/database');
  const db = initDatabase();
  const { configStore } = await import('../src/main/config/config-store');
  const { remoteConfigStore } = await import('../src/main/remote/remote-config-store');
  const { mcpConfigStore } = await import('../src/main/mcp/mcp-config-store');
  const { pluginRegistryStore } = await import('../src/main/skills/plugin-registry-store');
  const { ElectronCloudDatasourceStore } =
    await import('../src/main/features/cloud-datasource/store');
  configStore.getAll();
  return {
    db,
    settingsStore,
    configStore,
    remoteConfigStore,
    mcpConfigStore,
    pluginRegistryStore,
    cloud: new ElectronCloudDatasourceStore(),
  };
}

const server = {
  id: 'sample',
  name: 'Sample',
  enabled: false,
  type: 'sse' as const,
  url: 'https://qa.invalid',
  headers: { Authorization: 'mcp-placeholder' },
};

it('stores all preferences in the main database and limits reads and resets to the owning section', async () => {
  const first = await openSettings();
  first.settingsStore.write('locale', 'zh');
  first.configStore.update({ theme: 'dark' });
  first.mcpConfigStore.saveServer(server);
  first.cloud.write({ autoConnect: false, schemaVersion: 4 });
  first.remoteConfigStore.setGatewayConfig({ port: 34000 });
  expect(first.settingsStore.path).toBe(join(host.dir, 'data', 'cowork.db'));
  expect(existsSync(join(host.dir, 'settings.json'))).toBe(false);
  expect(
    first.db.raw.prepare('SELECT namespace FROM app_settings ORDER BY namespace').pluck().all()
  ).toEqual([
    'analysis',
    'cloudDatasource',
    'general',
    'locale',
    'mcpServers',
    'memory',
    'models',
    'plugins',
    'remote',
    'security',
  ]);
  expect(first.configStore.getPath()).toBe(first.remoteConfigStore.getPath());
  const values = first.db.raw.prepare('SELECT value FROM app_settings').pluck().all() as Buffer[];
  expect(
    values.every((value) => Buffer.isBuffer(value) && !value.includes('mcp-placeholder'))
  ).toBe(true);
  expect(JSON.stringify(first.configStore.getAll())).not.toContain('mcp-placeholder');

  first.db.close();
  vi.resetModules();
  const second = await openSettings();
  expect(second.settingsStore.read('locale')).toBe('zh');
  expect(second.configStore.get('theme')).toBe('dark');
  expect(second.remoteConfigStore.getGatewayConfig().port).toBe(34000);
  second.remoteConfigStore.reset();
  expect(second.configStore.get('theme')).toBe('dark');
  second.remoteConfigStore.setGatewayConfig({ port: 34001 });
  second.configStore.reset();
  expect(second.remoteConfigStore.getGatewayConfig().port).toBe(34001);
  expect(second.mcpConfigStore.getServers()).toEqual([server]);
  expect(second.cloud.read()).toMatchObject({ autoConnect: false, schemaVersion: 4 });
});

it('imports the five previous stores once, retaining the original files untouched', async () => {
  new Store({ name: 'config', encryptionKey: 'sophron-config-stable-v1' }).store = {
    theme: 'dark',
    accentTheme: 'lake',
    apiKey: 'app-placeholder',
    provider: 'openai',
  };
  new Store({ name: 'remote-config', encryptionKey: 'sophron-remote-stable-v1' }).store = {
    gateway: { port: 34000, enabled: false, auth: { mode: 'pairing' } },
    pairedUsers: [{ userId: 'u', channelType: 'lark' }],
  };
  new Store({
    name: 'cloud-datasource',
    encryptionKey: 'sophron-cloud-datasource-stable-v1',
  }).store = {
    autoConnect: false,
    sourceName: 'qa',
    files: ['qa.xlsx'],
    config: { config: { token: 'cloud-placeholder' } },
  };
  new Store({ name: 'plugin-registry' }).store = { plugins: [{ pluginId: 'one', name: 'Sample' }] };
  new Store({ name: 'mcp-config' }).store = { servers: [server] };
  const originals = readdirSync(host.dir).map((name) => join(host.dir, name));
  const before = originals.map((path) => readFileSync(path));

  const first = await openSettings();
  expect(first.configStore.getAll()).toMatchObject({
    theme: 'dark',
    accentTheme: 'lake',
    apiKey: 'app-placeholder',
  });
  expect(first.remoteConfigStore.getGatewayConfig().auth).toMatchObject({
    mode: 'allowlist',
    allowlist: ['lark:u'],
  });
  expect(first.mcpConfigStore.getServers()).toEqual([server]);
  expect(first.cloud.read()).toMatchObject({
    autoConnect: false,
    sourceName: 'qa',
    files: ['qa.xlsx'],
    config: { config: { token: 'cloud-placeholder' } },
  });
  expect(JSON.stringify(first.configStore.getAll())).not.toContain('cloud-placeholder');
  expect(first.pluginRegistryStore.get('one')?.name).toBe('Sample');
  first.mcpConfigStore.deleteServer(server.id);
  first.pluginRegistryStore.delete('one');
  first.configStore.update({ theme: 'light' });
  expect(originals.map((path) => readFileSync(path))).toEqual(before);

  first.db.close();
  vi.resetModules();
  const second = await openSettings();
  expect(second.mcpConfigStore.getServers()).toEqual([]);
  expect(second.pluginRegistryStore.list()).toEqual([]);
  expect(second.configStore.get('theme')).toBe('light');
});

it('commits nothing when a previous file cannot be read and retries after repair', async () => {
  const path = join(host.dir, 'plugin-registry.json');
  writeFileSync(path, '{');
  await expect(openSettings()).rejects.toThrow('Cannot import plugin-registry.json');
  expect(existsSync(join(host.dir, 'settings.json'))).toBe(false);
  expect(readFileSync(path, 'utf8')).toBe('{');
  const db = (await import('../src/main/db/database')).getDatabase();
  expect(db.raw.prepare('SELECT * FROM app_settings').all()).toEqual([]);
  db.close();
  writeFileSync(path, '{"plugins":[]}');
  vi.resetModules();
  expect((await openSettings()).pluginRegistryStore.list()).toEqual([]);
});

it('does not overwrite an unknown version or silently re-import older files', async () => {
  const file = new Store({ name: 'settings', encryptionKey: 'sophron-settings-stable-v1' });
  file.store = { settingsVersion: 100 };
  const before = readFileSync(file.path);
  await expect(openSettings()).rejects.toThrow('Unsupported settings format');
  expect(readFileSync(file.path)).toEqual(before);
});

it('leaves the current file intact when a required section is missing', async () => {
  const file = new Store({ name: 'settings', encryptionKey: 'sophron-settings-stable-v1' });
  file.store = { settingsVersion: 1, application: { theme: 'dark' } };
  const before = readFileSync(file.path);
  await expect(openSettings()).rejects.toThrow('Invalid settings sections');
  expect(readFileSync(file.path)).toEqual(before);
});

it('prefers unified settings and never replays the files after migration', async () => {
  const unified = new Store({ name: 'settings', encryptionKey: 'sophron-settings-stable-v1' });
  unified.store = {
    settingsVersion: 1,
    application: { theme: 'dark' },
    locale: 'zh',
    mcpServers: [server],
    plugins: [],
    remote: { gateway: { enabled: false }, channels: {}, pairedUsers: [] },
    cloudDatasource: {
      config: null,
      groups: [],
      versions: {},
      autoConnect: false,
      schemaVersion: 4,
    },
  };
  writeFileSync(join(host.dir, 'mcp-config.json'), '{');
  const first = await openSettings();
  expect(first.configStore.get('theme')).toBe('dark');
  expect(first.settingsStore.read('locale')).toBe('zh');
  first.settingsStore.write('locale', 'en');
  first.mcpConfigStore.deleteServer(server.id);
  first.db.close();
  writeFileSync(unified.path, 'unreadable');
  const second = await openSettings();
  expect(second.settingsStore.read('locale')).toBe('en');
  expect(second.mcpConfigStore.getServers()).toEqual([]);
});

it('rolls back every section and the import marker when SQLite rejects an insert', async () => {
  const { initDatabase } = await import('../src/main/db/database');
  const db = initDatabase().raw;
  db.exec(`CREATE TRIGGER fail_settings BEFORE INSERT ON app_settings
    WHEN NEW.namespace = 'plugins' BEGIN SELECT RAISE(ABORT, 'injected error'); END`);
  await expect(openSettings()).rejects.toThrow('injected error');
  expect(db.prepare('SELECT count(*) FROM app_settings').pluck().get()).toBe(0);
  expect(db.prepare("SELECT value FROM app_meta WHERE key='settings.key'").get()).toBeUndefined();
  db.exec('DROP TRIGGER fail_settings');
  expect((await openSettings()).configStore.get('theme')).toBe('light');
});

it('updates only changed groups and rolls back an entire multi-group update on failure', async () => {
  const { db, configStore } = await openSettings();
  configStore.update({ theme: 'light', memoryEnabled: false });
  const rows = () =>
    db.raw.prepare('SELECT namespace, value FROM app_settings ORDER BY namespace').all() as {
      namespace: string;
      value: Buffer;
    }[];
  const before = rows();
  configStore.update({ theme: 'dark' });
  const after = rows();
  expect(
    after.filter((row, i) => !row.value.equals(before[i].value)).map((row) => row.namespace)
  ).toEqual(['general']);
  db.raw
    .exec(`CREATE TRIGGER fail_memory BEFORE UPDATE ON app_settings WHEN NEW.namespace = 'memory'
    BEGIN SELECT RAISE(ABORT, 'injected error'); END`);
  expect(() => configStore.update({ theme: 'light', memoryEnabled: true })).toThrow(
    'injected error'
  );
  expect(rows()).toEqual(after);
});

it('handles locked system credentials without replacing the original key or falling back', async () => {
  host.useSystemKey = true;
  const first = await openSettings();
  first.configStore.update({ theme: 'dark' });
  first.db.close();
  host.useSystemKey = false;
  await expect(openSettings()).rejects.toThrow('Unable to unlock settings');
  expect(existsSync(join(host.dir, 'settings.key'))).toBe(false);
  host.useSystemKey = true;
  expect((await openSettings()).configStore.get('theme')).toBe('dark');
});

it('keeps a missing local key missing and never overwrites encrypted settings', async () => {
  const first = await openSettings();
  first.db.close();
  rmSync(join(host.dir, 'settings.key'));
  await expect(openSettings()).rejects.toThrow('Unable to unlock settings');
  expect(existsSync(join(host.dir, 'settings.key'))).toBe(false);
});

it('reads migrated preferences without writing to newer, read-only databases', async () => {
  const first = await openSettings();
  first.configStore.update({ theme: 'dark' });
  first.db.raw
    .prepare('INSERT INTO app_schema_migrations VALUES (?, ?, ?)')
    .run(999, 'future', Date.now());
  first.db.close();
  const reopened = await openSettings();
  expect(reopened.configStore.get('theme')).toBe('dark');
  expect(() => reopened.configStore.update({ theme: 'light' })).toThrow(/readonly/i);
});
