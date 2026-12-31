import Database from 'better-sqlite3';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import type { MigrationCounts } from '../../shared/contracts/migration';
import {
  resultTableConfigPredicateSql,
  storedRawTableSourceKindSql,
} from '../data/store/data-store-records';
import { LMBP_PORT_KEY } from '../config/lmbp-storage';
import {
  createSecretCipher,
  createSettingsKey,
  decryptSettings,
  encryptSettings,
  loadSettingsKey,
} from '../config/settings-encryption';
import { validateSnapshotSettings } from '../config/settings-store';
import { MAIN_SCHEMA_VERSION } from '../db/database';
import { METADATA_SCHEMA_VERSION } from '../data/store/migrations';
import { checkSpace, digestFile, readArchive, writeArchive, type Manifest } from './archive';
import { verify } from './errors';
import { unresolvedReferences } from './references';

const TRANSFER = 'v1:transfer';
const versions = { schema: MAIN_SCHEMA_VERSION, metadata: METADATA_SCHEMA_VERSION };
type Db = Database.Database;

function value(db: Db, key: string) {
  return db.prepare<[string], string>('SELECT value FROM app_meta WHERE key=?').pluck().get(key);
}

function scalar(db: Db, query: string) {
  return Number(db.prepare(query).pluck().get());
}

export function libraryCounts(db: Db): MigrationCounts {
  const output = resultTableConfigPredicateSql();
  const input = storedRawTableSourceKindSql() + " <> 'output'";
  const results = scalar(db, `SELECT count(*) FROM data_raw_tables WHERE ${output}`);
  return {
    projects: scalar(db, 'SELECT count(*) FROM projects'),
    sessions: scalar(db, 'SELECT count(*) FROM sessions'),
    rawTables: scalar(db, `SELECT count(*) FROM data_raw_tables WHERE ${input}`),
    results,
    pipelines: scalar(db, 'SELECT count(*) FROM data_pipelines'),
    automations: scalar(db, 'SELECT count(*) FROM automations'),
    enabled: scalar(db, 'SELECT count(*) FROM automations WHERE enabled=1'),
    sources: scalar(db, `SELECT count(DISTINCT source_path) FROM data_raw_tables WHERE ${input}`),
    scripts:
      scalar(db, 'SELECT count(*) FROM script_package_versions') +
      scalar(db, 'SELECT count(*) FROM data_raw_table_normalizer_artifact_versions'),
    devices: scalar(db, 'SELECT count(*) FROM lmbp_devices'),
  };
}

export function checkIdle(db: Db) {
  for (const query of [
    "SELECT 1 FROM data_table_commits WHERE state NOT IN ('completed','failed')",
    "SELECT 1 FROM data_output_commits WHERE state NOT IN ('completed','failed')",
    "SELECT 1 FROM automation_runs WHERE status IN ('running','queued')",
    "SELECT 1 FROM session_turns WHERE status IN ('running','queued')",
    "SELECT 1 FROM data_pipeline_runs WHERE status='running'",
  ])
    verify(!db.prepare(query + ' LIMIT 1').get(), 'busy');
}

function schema(db: Db) {
  return db
    .prepare(
      `SELECT type,name,tbl_name,sql FROM sqlite_schema
    WHERE name NOT GLOB 'sqlite_stat*' ORDER BY type,name`
    )
    .all();
}

function checkSnapshot(db: Db, trusted: Db) {
  // Compare the DDL with this installation before using any application tables.
  verify(isDeepStrictEqual(schema(db), schema(trusted)), 'incompatible');
  verify(
    scalar(db, 'SELECT max(version) FROM app_schema_migrations') === versions.schema &&
      scalar(db, 'SELECT max(version) FROM data_schema_migrations') === versions.metadata &&
      scalar(db, "SELECT count(*) FROM sqlite_schema WHERE type='table' AND name GLOB 'lmbp_*'") ===
        6 &&
      value(db, 'lmbp.gateway.imported') === '1',
    'incompatible'
  );
  for (const ledger of ['app_schema_migrations', 'data_schema_migrations']) {
    const sql = 'SELECT version FROM ' + ledger + ' ORDER BY version';
    verify(isDeepStrictEqual(db.prepare(sql).all(), trusted.prepare(sql).all()), 'incompatible');
  }
  checkIdle(db);
  verify(db.pragma('integrity_check', { simple: true }) === 'ok');
  verify(!db.prepare('PRAGMA foreign_key_check').get());
}

function tableCounts(db: Db) {
  const names = db
    .prepare<[], string>("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name")
    .pluck()
    .all();
  return Object.fromEntries(
    names.map((name) => {
      verify(/^[a-zA-Z0-9_]+$/.test(name));
      return [name, scalar(db, `SELECT count(*) FROM "${name}"`)];
    })
  );
}

function rekey(db: Db, oldKey: Buffer, key: Buffer, descriptor: string) {
  db.transaction(() => {
    validateSnapshotSettings(db, oldKey);
    const settings = db
      .prepare<[], { namespace: string; value: Buffer }>('SELECT namespace,value FROM app_settings')
      .all();
    const update = db.prepare('UPDATE app_settings SET value=? WHERE namespace=?');
    for (const row of settings) {
      const json = decryptSettings(oldKey, row.namespace, row.value);
      const encrypted = encryptSettings(key, row.namespace, json);
      verify(decryptSettings(key, row.namespace, encrypted) === json);
      update.run(encrypted, row.namespace);
    }
    const before = createSecretCipher(oldKey);
    const after = createSecretCipher(key);
    const secrets = db
      .prepare<[], { name: string; value: Buffer }>('SELECT name,value FROM lmbp_secrets')
      .all();
    const save = db.prepare('UPDATE lmbp_secrets SET value=? WHERE name=?');
    for (const row of secrets) {
      if (row.name === LMBP_PORT_KEY) {
        const port = Number(row.value.toString());
        verify(Number.isInteger(port) && port > 0 && port <= 65535);
        continue;
      }
      const name = 'lmbp_secrets:' + row.name;
      const bytes = before.decrypt(name, row.value);
      if (row.name === 'gateway_signing_seed') verify(bytes.length === 32);
      const encrypted = after.encrypt(name, bytes);
      verify(after.decrypt(name, encrypted).equals(bytes));
      save.run(encrypted, row.name);
    }
    if (
      secrets.some((item) => item.name === LMBP_PORT_KEY) ||
      scalar(db, 'SELECT count(*) FROM lmbp_devices')
    ) {
      verify(secrets.some((item) => item.name === 'gateway_signing_seed'));
    }
    verify(
      db.prepare("UPDATE app_meta SET value=? WHERE key='settings.key'").run(descriptor).changes ===
        1
    );
    validateSnapshotSettings(db, key);
  })();
}

function openSnapshot(path: string, readonly: boolean) {
  const db = new Database(path, { readonly, fileMustExist: true });
  try {
    db.pragma('trusted_schema = OFF');
    db.pragma('foreign_keys = ON');
    if (!readonly) verify(db.pragma('journal_mode = DELETE', { simple: true }) === 'delete');
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

async function stage(root: string) {
  const directory = join(root, '.transfer-' + randomUUID());
  await mkdir(join(directory, 'data'), { recursive: true, mode: 0o700 });
  return { directory, snapshot: join(directory, 'data', 'cowork.db') };
}

export async function exportLibrary(
  db: Db,
  root: string,
  userData: string,
  destination: string,
  version: string
) {
  checkIdle(db);
  await checkSpace(
    root,
    Number(db.pragma('page_count', { simple: true })) *
      Number(db.pragma('page_size', { simple: true })) *
      2
  );
  const { directory, snapshot } = await stage(root);
  const key = randomBytes(32);
  try {
    await db.backup(snapshot);
    const created = Date.now();
    const copy = openSnapshot(snapshot, false);
    let tables: Record<string, number>, counts: MigrationCounts;
    try {
      checkSnapshot(copy, db);
      const descriptor = value(copy, 'settings.key');
      verify(descriptor);
      rekey(copy, loadSettingsKey(descriptor, userData), key, TRANSFER);
      tables = tableCounts(copy);
      counts = libraryCounts(copy);
    } finally {
      copy.close();
    }
    const code = await writeArchive(snapshot, destination, {
      packageId: randomUUID(),
      version,
      platform: process.platform,
      created,
      ...versions,
      tables,
      bytes: (await stat(snapshot)).size,
      sha256: await digestFile(snapshot),
      key: key.toString('base64url'),
    });
    return { code, counts };
  } finally {
    key.fill(0);
    await rm(directory, { recursive: true, force: true });
  }
}

export async function previewLibrary(db: Db, root: string, path: string, code: string) {
  const { directory, snapshot } = await stage(root);
  try {
    const manifest = await readArchive(path, code, snapshot);
    verify(
      manifest.schema === versions.schema && manifest.metadata === versions.metadata,
      'incompatible'
    );
    const copy = openSnapshot(snapshot, true);
    try {
      checkSnapshot(copy, db);
      verify(value(copy, 'settings.key') === TRANSFER);
      verify(isDeepStrictEqual(manifest.tables, tableCounts(copy)));
      const key = Buffer.from(manifest.key, 'base64url');
      validateSnapshotSettings(copy, key);
      const unresolved = unresolvedReferences(copy, key);
      return { directory, snapshot, manifest, counts: libraryCounts(copy), unresolved };
    } finally {
      copy.close();
    }
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}

export interface StagedLibrary {
  directory: string;
  snapshot: string;
  manifest: Manifest;
  unresolved: Set<string>;
}

export async function prepareLibrary(
  db: Db,
  { directory, snapshot, manifest, unresolved }: StagedLibrary
) {
  verify((await digestFile(snapshot)) === manifest.sha256);
  verify(!['-wal', '-journal', '-shm'].some((suffix) => existsSync(snapshot + suffix)));
  const { key, descriptor } = createSettingsKey(directory);
  verify(loadSettingsKey(descriptor, directory).equals(key));
  const copy = openSnapshot(snapshot, false);
  try {
    verify(value(copy, 'settings.key') === TRANSFER);
    rekey(copy, Buffer.from(manifest.key, 'base64url'), key, descriptor);
    checkSnapshot(copy, db);
    verify(isDeepStrictEqual(tableCounts(copy), manifest.tables));
    verify(isDeepStrictEqual(unresolved, unresolvedReferences(copy, key)));
  } finally {
    key.fill(0);
    copy.close();
  }
}
