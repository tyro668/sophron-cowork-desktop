import Database from 'better-sqlite3';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { SqliteStore } from '../../../vendor/lmbp/src/store';
import { harnessMessage } from '../utils/harness-messages';
import type { SecretCipher } from './settings-encryption';

export const LMBP_PORT_KEY = 'sophron.loopback.port';
const IMPORT_MARKER = 'lmbp.gateway.imported';
const SIGNING_KEY = 'gateway_signing_seed';
const TABLE_COLUMNS = {
  lmbp_secrets: ['name', 'value'],
  lmbp_device_auths: ['code_hash', 'tenant', 'user_code', 'doc'],
  lmbp_devices: ['id', 'tenant', 'owner', 'doc'],
  lmbp_idempotency: ['tenant', 'owner', 'idem_key', 'doc'],
  lmbp_tasks: ['id', 'doc'],
  lmbp_events: ['task_id', 'seq', 'doc'],
};

function protectSecret(cipher: SecretCipher, name: string, value: Buffer): Buffer {
  return name === LMBP_PORT_KEY ? value : cipher.encrypt(`lmbp_secrets:${name}`, value);
}

class GatewayStore extends SqliteStore {
  constructor(
    db: Database.Database,
    private readonly cipher: SecretCipher
  ) {
    super(db);
  }

  override getSecret(name: string): Buffer | undefined {
    const value = super.getSecret(name);
    if (name === SIGNING_KEY && !value && super.getSecret(LMBP_PORT_KEY)) {
      // The SDK generates a new identity on a missing seed. Never do this for a paired gateway.
      throw new Error(harnessMessage('lmbpIdentityUnavailable'));
    }
    if (!value || name === LMBP_PORT_KEY) return value;
    return this.cipher.decrypt(`lmbp_secrets:${name}`, value);
  }

  override putSecret(name: string, value: Buffer): void {
    super.putSecret(name, protectSecret(this.cipher, name, value));
  }
}

function validateLegacyGateway(source: Database.Database) {
  const tables = source
    .prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name GLOB 'lmbp_*'")
    .pluck()
    .all();
  if (
    tables.length !== Object.keys(TABLE_COLUMNS).length ||
    tables.some((name) => !Object.hasOwn(TABLE_COLUMNS, String(name)))
  ) {
    throw new Error('Unexpected legacy LMBP schema');
  }
  const secret = source
    .prepare<[string], Buffer>('SELECT value FROM lmbp_secrets WHERE name = ?')
    .pluck();
  const port = secret.get(LMBP_PORT_KEY);
  const seed = secret.get(SIGNING_KEY);
  const hasDevices = source.prepare('SELECT 1 FROM lmbp_devices LIMIT 1').get();
  if (port !== undefined || hasDevices) {
    const value = Number(port?.toString());
    if (!Number.isInteger(value) || value < 1 || value > 65535 || !seed) {
      throw new Error('Incomplete LMBP gateway identity');
    }
  }
  if (seed && seed.length !== 32) throw new Error('Invalid LMBP signing seed');
}

function copyGatewayTables(
  source: Database.Database,
  target: Database.Database,
  cipher: SecretCipher
) {
  validateLegacyGateway(source);
  // The SDK uses rowid to order devices and resolve the most recent authorization.
  for (const [table, columns] of Object.entries(TABLE_COLUMNS)) {
    if (target.prepare(`SELECT 1 FROM ${table} LIMIT 1`).get()) {
      throw new Error('Cannot combine two LMBP identities');
    }
    const fields = ['rowid', ...columns].join(', ');
    const params = ['?', ...columns.map(() => '?')].join(', ');
    const read = source
      .prepare<[], unknown[]>(`SELECT ${fields} FROM ${table}`)
      .raw()
      .safeIntegers();
    const insert = target.prepare(`INSERT INTO ${table} (${fields}) VALUES (${params})`);
    for (const row of read.iterate()) {
      if (table === 'lmbp_secrets') {
        const [, name, value] = row;
        if (typeof name !== 'string' || !Buffer.isBuffer(value)) {
          throw new Error('Invalid LMBP secret');
        }
        row[2] = protectSecret(cipher, name, value);
      }
      insert.run(...row);
    }
  }
}

function importLegacyGateway(db: Database.Database, cipher: SecretCipher, userData: string): void {
  const imported = db.prepare('SELECT 1 FROM app_meta WHERE key = ?');
  if (imported.get(IMPORT_MARKER)) return;

  db.transaction(() => {
    if (imported.get(IMPORT_MARKER)) return;
    const path = join(userData, 'lmbp', 'gateway.sqlite');
    if (statSync(path, { throwIfNoEntry: false })) {
      const source = new Database(path, { readonly: true, fileMustExist: true });
      try {
        source.pragma('trusted_schema = OFF');
        source.transaction(() => copyGatewayTables(source, db, cipher))();
      } finally {
        source.close();
      }
    }
    // Record absence too: a restored cowork.db must never absorb another machine's old gateway.
    db.prepare("INSERT INTO app_meta (key, value) VALUES (?, '1')").run(IMPORT_MARKER);
  }).immediate();
}

export class LmbpStorage {
  constructor(
    private readonly main: Database.Database,
    private readonly cipher: SecretCipher,
    private readonly userData: string
  ) {}

  private ensureReady() {
    if (!this.main.open || this.main.readonly || this.main.pragma('query_only', { simple: true })) {
      throw new Error(harnessMessage('lmbpReadOnly'));
    }
    try {
      importLegacyGateway(this.main, this.cipher, this.userData);
    } catch (cause) {
      throw new Error(harnessMessage('lmbpImportFailed'), { cause });
    }
  }

  hasSavedPort(): boolean {
    this.ensureReady();
    return !!this.main.prepare('SELECT 1 FROM lmbp_secrets WHERE name = ?').get(LMBP_PORT_KEY);
  }

  open(): SqliteStore {
    this.ensureReady();
    // The SDK closes its connection on shutdown and issues its own BEGIN IMMEDIATE.
    const connection = new Database(this.main.name, { fileMustExist: true });
    try {
      return new GatewayStore(connection, this.cipher);
    } catch (error) {
      connection.close();
      throw error;
    }
  }
}
