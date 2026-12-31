import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { randomBytes } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import Database from 'better-sqlite3';
import { initDatabase, closeDatabase, openDatabase } from '../src/main/db/database';
import {
  createDataPipelineStore,
  type DataPipelineStore,
} from '../src/main/data/data-pipeline-store';
import { AutomationActionRegistry } from '../src/main/automation/automation-action-registry';
import { AutomationRunner } from '../src/main/automation/automation-runner';
import { AutomationService } from '../src/main/automation/automation-service';
import { DataStoreContext } from '../src/main/data/store/data-store-context';
import { WatermarkRepository } from '../src/main/data/store/repositories/watermark-repository';
import { ProfileCloudDatasourceStore } from '../src/main/core/cloud-datasource/store';
import { createAutomationStore } from '../src/main/automation/automation-store';
import { settingsStore } from '../src/main/config/settings-store';
import { LmbpStorage, LMBP_PORT_KEY } from '../src/main/config/lmbp-storage';
import { LibraryRegistry, initializeLibraries } from '../src/main/migration/libraries';
import { exportLibrary, previewLibrary, prepareLibrary } from '../src/main/migration/snapshot';
import { applySourceMapping, matchSources } from '../src/main/migration/source-mapping';
import { digestFile, writeArchive } from '../src/main/migration/archive';

const host = vi.hoisted(() => ({ dir: '', sealed: false }));
vi.mock('electron', () => {
  const app = { getPath: () => host.dir, getVersion: () => '1.0.0' };
  const safeStorage = {
    isEncryptionAvailable: () => host.sealed,
    getSelectedStorageBackend: () => 'test',
    encryptString: (text: string) => Buffer.from(text).reverse(),
    decryptString: (value: Buffer) => value.reverse().toString(),
  };
  const ipcMain = { on: vi.fn() };
  return { app, ipcMain, default: { app, ipcMain, safeStorage } };
});
vi.mock('../src/main/utils/logger', () => ({ log: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }));

let root: string;
let source: LibraryRegistry;
let target: LibraryRegistry;
let data: DataPipelineStore;
let file: string;

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'jiusi-transfer-'));
  host.dir = join(root, 'a');
  host.sealed = false;
  source = initializeLibraries(host.dir);
  target = new LibraryRegistry(join(root, 'b'));
  file = join(root, 'test.jiusi-migration');
  const db = initDatabase();
  db.raw.pragma('journal_mode=WAL');
  db.raw.pragma('wal_autocheckpoint=0');
  settingsStore.write('locale', 'en');
  new LmbpStorage(db.raw, settingsStore.secrets, host.dir).hasSavedPort();
  data = createDataPipelineStore(join(host.dir, 'data', 'workspace.duckdb'), { metadataDb: db });
  await data.initializeMetadata();
});

afterEach(() => {
  data?.close();
  closeDatabase();
  rmSync(root, { recursive: true, force: true });
});

function save() {
  return exportLibrary(initDatabase().raw, source.root, source.path, file, '1.0.0');
}
function preview(code: string) {
  return previewLibrary(initDatabase().raw, target.root, file, code);
}

it.each([false, true])(
  'preserves WAL, IDs, settings and gateway identity with a fresh destination key (system key %s)',
  async (sealed) => {
    const db = initDatabase();
    const seed = randomBytes(32);
    const gateway = new LmbpStorage(db.raw, settingsStore.secrets, host.dir).open();
    gateway.putSecret('gateway_signing_seed', seed);
    gateway.putSecret(LMBP_PORT_KEY, Buffer.from('23456'));
    gateway.close();
    const csv = join(host.dir, 'raw.csv');
    writeFileSync(csv, 'id,name\n1,duckdb-only-sample\n');
    const raw = await data.importRawTable({ filePath: csv });
    const output = await data.createResultTable({ name: 'Result' });
    const pipeline = await data.createPipeline({ name: 'Linked', sourceRawTableId: raw.id });
    await data.savePipelineWorkflow(pipeline.id, {
      nodes: [
        {
          id: 'source',
          type: 'input',
          label: 'source',
          x: 0,
          y: 0,
          config: { source: 'pipeline' },
        },
        {
          id: 'out',
          type: 'output',
          label: 'output',
          x: 1,
          y: 1,
          config: { outputResultTableId: output.id },
        },
      ],
      edges: [{ id: 'e', sourceNodeId: 'source', targetNodeId: 'out' }],
    });
    const automation = createAutomationStore(db).create({
      name: 'test',
      trigger: { kind: 'manual', timezone: 'UTC' },
      outputBindings: [{ resultTableId: output.id, runOnChange: true }],
      actionGraph: {
        version: 1,
        edges: [],
        nodes: [{ id: 'node', type: 'test', enabled: true, config: { pipelineId: pipeline.id } }],
      },
    });
    db.raw
      .prepare(
        `INSERT INTO data_pipeline_watermarks (pipeline_id,node_id,column_name,watermark_value,updated_at,source_fingerprint) VALUES (?,'source','id','10',1,'fingerprint')`
      )
      .run(pipeline.id);
    new ProfileCloudDatasourceStore().write({ versions: { remote: { table: [] } } });
    const payload = 'sqlite-only-' + randomBytes(900000).toString('hex');
    db.raw.prepare("INSERT INTO app_meta(key,value) VALUES('test',?)").run(payload);
    expect(existsSync(db.raw.name + '-wal')).toBe(true);
    const localKey = readFileSync(join(host.dir, 'settings.key'));
    const { code, counts } = await save();
    expect(code).toHaveLength(43);
    expect(counts).toMatchObject({ rawTables: 1, results: 1, pipelines: 1, automations: 1 });
    expect(readdirSync(source.root)).toEqual([]);
    for (const value of [localKey, seed, code, 'sqlite-only-', 'SQLite format 3'])
      expect(readFileSync(file).includes(value)).toBe(false);
    data.close();
    closeDatabase();
    rmSync(host.dir, { recursive: true, force: true });

    host.dir = target.base;
    host.sealed = sealed;
    const original = initDatabase();
    settingsStore.write('locale', 'zh');
    const oldDuck = join(host.dir, 'data', 'workspace.duckdb');
    writeFileSync(oldDuck, 'original-duck');
    original.raw.prepare("INSERT INTO app_meta(key,value) VALUES('test','original')").run();
    data = createDataPipelineStore(oldDuck, { metadataDb: original });
    await data.initializeMetadata();
    const staged = await preview(code);
    expect(staged.unresolved.size).toBe(0);
    expect(readFileSync(staged.snapshot).includes('duckdb-only-sample')).toBe(false);
    expect(readFileSync(staged.snapshot).includes(localKey)).toBe(false);
    expect(settingsStore.read('locale')).toBe('zh');
    await prepareLibrary(original.raw, staged);
    target.install(staged.directory, staged.manifest.packageId, 'Imported');
    data.close();
    closeDatabase();

    const imported = initializeLibraries(target.base);
    expect(imported.findPackage(staged.manifest.packageId)).toBe(imported.current);
    expect(imported.isPaused('automation')).toBe(true);
    expect(imported.isPaused('connections')).toBe(true);
    expect(imported.isPaused('gateway')).toBe(true);
    host.dir = imported.path;
    const path = join(host.dir, 'data', 'workspace.duckdb');
    expect(readdirSync(join(host.dir, 'data'))).toEqual(['cowork.db']);
    expect(existsSync(join(host.dir, 'settings.key'))).toBe(!sealed);
    if (!sealed) expect(readFileSync(join(host.dir, 'settings.key'))).not.toEqual(localKey);
    const restored = initDatabase();
    expect(settingsStore.read('locale')).toBe('en');
    const restoredGateway = new LmbpStorage(restored.raw, settingsStore.secrets, host.dir).open();
    expect(restoredGateway.getSecret('gateway_signing_seed')).toEqual(seed);
    expect(restoredGateway.getSecret(LMBP_PORT_KEY)?.toString()).toBe('23456');
    restoredGateway.close();
    expect(
      restored.raw.prepare("SELECT value FROM app_meta WHERE key='test'").pluck().get() === payload
    ).toBe(true);
    data = createDataPipelineStore(path, { metadataDb: restored });
    await data.initializeMetadata();
    const watermarks = new WatermarkRepository(
      new DataStoreContext(path, { metadataDb: restored })
    );
    expect(
      await watermarks.getPipelineWatermark(pipeline.id, 'source', 'id', 'fingerprint')
    ).toEqual({ value: null, reset: true });
    expect(settingsStore.read('cloudDatasource').versions).toEqual({ remote: { table: [] } });
    expect(new ProfileCloudDatasourceStore().read().versions).toEqual({});
    const store = createAutomationStore(restored);
    const registry = new AutomationActionRegistry();
    const runner = new AutomationRunner({ store, registry });
    const service = new AutomationService({ store, registry, runner });
    await expect(service.runNow(automation.id)).rejects.toThrow();
    expect(service.listRuns(automation.id)).toHaveLength(0);
    expect((await data.getRawTableRecord(raw.id))?.rowCount).toBe(1);
    expect((await data.getResultTableRecord(output.id))?.name).toBe('Result');
    expect(createAutomationStore(restored).get(automation.id)?.actionGraph).toEqual(
      automation.actionGraph
    );
    expect((await data.getPipelineWorkflow(pipeline.id)).nodes).toHaveLength(2);
    const dashboard = await data.getDashboard({ includeResultTables: true });
    expect(dashboard.rawTables.find((item) => item.id === raw.id)?.materialized).toBe(false);
    expect(dashboard.resultTables.find((item) => item.id === output.id)?.materialized).toBe(false);
    expect(existsSync(path)).toBe(false);
    expect((await data.describeBoundTable('raw', raw.id)).materialized).toBe(false);
    expect((await data.describeBoundTable('result', output.id)).materialized).toBe(false);
    expect(imported.previous).toBe('local');
    imported.finishStartup(true);
    expect(new LibraryRegistry(target.base).previous).toBeUndefined();
    const moved = join(root, 'raw.csv');
    writeFileSync(moved, 'id,name\n3,local-row\n');
    const plan = await matchSources(restored.raw, root);
    expect(plan.matches).toHaveLength(1);
    expect(plan.matches[0]).toMatchObject({ status: 'matched', from: csv, to: moved });
    applySourceMapping(restored.raw, plan);
    expect((await data.getRawTableRecord(raw.id))?.sourcePath).toBe(moved);
    expect((await data.describeBoundTable('raw', raw.id)).materialized).toBe(false);
    await data.refreshRawSource(plan.matches[0].id);
    expect((await data.getRawTableRecord(raw.id))?.materialized).toBe(true);
    expect((await data.previewRawTable({ id: raw.id })).rows).toEqual([
      expect.objectContaining({ name: 'local-row' }),
    ]);
    imported.activate('gateway');
    expect(new LibraryRegistry(target.base).isPaused('gateway')).toBe(false);
    imported.select('local');
    expect(new LibraryRegistry(target.base).path).toBe(target.base);
    expect(readFileSync(oldDuck, 'utf8')).toBe('original-duck');
    const before = openDatabase(join(target.base, 'data', 'cowork.db'));
    expect(before.raw.prepare("SELECT value FROM app_meta WHERE key='test'").pluck().get()).toBe(
      'original'
    );
    before.close();
  }
);

it('refuses wrong codes, tampering, truncation and trailing bytes and clears staging', async () => {
  const { code } = await save();
  await expect(preview(randomBytes(32).toString('base64url'))).rejects.toMatchObject({
    reason: 'invalid',
  });
  const bytes = readFileSync(file);
  const changed = Buffer.from(bytes);
  changed[changed.length - 10] ^= 1;
  for (const damaged of [
    changed,
    bytes.subarray(0, -1),
    Buffer.concat([bytes, Buffer.from('x')]),
  ]) {
    writeFileSync(file, damaged);
    await expect(preview(code)).rejects.toMatchObject({ reason: 'invalid' });
    expect(readdirSync(target.root)).toEqual([]);
  }
});

it('rejects extra SQL triggers even in a correctly authenticated package', async () => {
  const { code } = await save();
  const stage = await preview(code);
  const copy = new Database(stage.snapshot);
  copy.exec('CREATE TRIGGER unexpected AFTER INSERT ON projects BEGIN DELETE FROM app_meta; END');
  copy.close();
  const malicious = await writeArchive(stage.snapshot, file, {
    ...stage.manifest,
    bytes: readFileSync(stage.snapshot).length,
    sha256: await digestFile(stage.snapshot),
  });
  await expect(preview(malicious)).rejects.toMatchObject({ reason: 'incompatible' });
  expect(new LibraryRegistry(target.base).current).toBe('local');
});

it('leaves an existing export intact on an incomplete commit or missing gateway marker', async () => {
  writeFileSync(file, 'earlier');
  const db = initDatabase().raw;
  db.exec(
    "INSERT INTO data_table_commits (id,raw_table_id,operation,staging_table,target_table,target_existed,state,created_at,updated_at) VALUES ('1','r','reimport','tmp','t',1,'prepared',1,1)"
  );
  await expect(save()).rejects.toMatchObject({ reason: 'busy' });
  db.exec("DELETE FROM data_table_commits; DELETE FROM app_meta WHERE key='lmbp.gateway.imported'");
  await expect(save()).rejects.toMatchObject({ reason: 'incompatible' });
  expect(readFileSync(file, 'utf8')).toBe('earlier');
  expect(readdirSync(source.root)).toEqual([]);
});

it('leaves existing broken references visible and does not publish a changed preview', async () => {
  const db = initDatabase().raw;
  db.exec(
    "INSERT INTO data_workflow_edges (id,pipeline_id,source_node_id,target_node_id,created_at) VALUES ('e','p','missing','absent',0)"
  );
  const { code } = await save();
  const staged = await preview(code);
  expect(staged.unresolved.size).toBe(1);
  writeFileSync(staged.snapshot, 'changed');
  await expect(prepareLibrary(db, staged)).rejects.toMatchObject({ reason: 'invalid' });
  const restarted = new LibraryRegistry(target.base);
  expect(restarted.current).toBe('local');
  expect(readdirSync(target.root)).toEqual([]);
});

it('rejects a validly encrypted package with a missing migration even if the max version matches', async () => {
  const { code } = await save();
  const staged = await preview(code);
  const copy = new Database(staged.snapshot);
  copy.exec('DELETE FROM data_schema_migrations WHERE version=1');
  copy.close();
  const other = await writeArchive(staged.snapshot, file, {
    ...staged.manifest,
    bytes: readFileSync(staged.snapshot).length,
    sha256: await digestFile(staged.snapshot),
  });
  await expect(preview(other)).rejects.toMatchObject({ reason: 'incompatible' });
});

it('skips expired timers on switch and falls back to the previous library if opening fails', async () => {
  const store = createAutomationStore(initDatabase());
  const item = store.create({
    name: 'Past',
    enabled: true,
    trigger: { kind: 'once', timezone: 'UTC', runAt: Date.now() + 60000 },
    actionGraph: {
      version: 1,
      edges: [],
      nodes: [{ id: 'node', type: 'test', enabled: true, config: {} }],
    },
  });
  const registry = new AutomationActionRegistry();
  const runner = new AutomationRunner({ store, registry });
  const service = new AutomationService({
    store,
    registry,
    runner,
    now: () => Date.now() + 120000,
  });
  expect(store.get(item.id)?.nextRunAt).toBeTruthy();
  service.rescheduleAfterSwitch();
  expect(store.get(item.id)?.nextRunAt).toBeNull();
  expect(service.listRuns(item.id)).toHaveLength(0);
  const { code } = await save();
  const staged = await preview(code);
  await prepareLibrary(initDatabase().raw, staged);
  target.install(staged.directory, staged.manifest.packageId, 'Other');
  new LibraryRegistry(target.base).finishStartup(false);
  expect(new LibraryRegistry(target.base).current).toBe('local');
});

it('rejects a standalone Core profile before writing Desktop library state', () => {
  const dir = join(root, 'core');
  mkdirSync(join(dir, '.sophorn-core-v1'), { recursive: true });
  expect(() => new LibraryRegistry(dir)).toThrow(/Core profile/);
  expect(readdirSync(dir)).toEqual(['.sophorn-core-v1']);
});
