import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import Database from 'better-sqlite3';
import { expect, it } from 'vitest';
import { SqliteStore } from '../vendor/lmbp/src/store';
import { LMBP_PORT_KEY, LmbpStorage } from '../src/main/config/lmbp-storage';
import { createSecretCipher } from '../src/main/config/settings-encryption';
import { harnessDatabase, temporaryDatabasePath } from './fixtures/harness-db';

const signingKey = 'gateway_signing_seed';
const port = Buffer.from('27651');

function fixture() {
  const path = temporaryDatabasePath();
  const root = dirname(path);
  const db = harnessDatabase(path).raw;
  const cipher = createSecretCipher(randomBytes(32));
  const legacy = join(root, 'lmbp', 'gateway.sqlite');
  const prepare = () => new LmbpStorage(db, cipher, root);
  return { path, root, db, cipher, legacy, prepare };
}

function createLegacyGateway(path: string) {
  mkdirSync(dirname(path), { recursive: true });
  const raw = new Database(path);
  raw.pragma('journal_mode = WAL');
  const old = new SqliteStore(raw);
  const seed = randomBytes(32);
  old.putSecret(signingKey, seed);
  old.putSecret(LMBP_PORT_KEY, port);
  const device = {
    id: 'dev-1',
    tenant: 'sophron',
    owner: 'local-user',
    name: 'Test',
    pub: randomBytes(32),
    status: 'active' as const,
    created: new Date(),
    e2eeKey: '',
  };
  old.putDevice(device);
  for (const codeHash of ['first', 'latest']) {
    old.putDeviceAuth({
      codeHash,
      userCode: 'fixture',
      tenant: device.tenant,
      pub: device.pub,
      name: device.name,
      status: 'approved',
      expires: Date.now() + 60000,
      interval: 5,
      lastPoll: 0,
      deviceID: device.id,
      owner: device.owner,
    });
  }
  raw.exec("UPDATE lmbp_device_auths SET rowid=51 WHERE code_hash='latest'");
  const task = {
    id: 't1',
    tenant: device.tenant,
    owner: device.owner,
    device: device.id,
    model: 'demo',
    state: 'SUCCEEDED',
    events: [],
  };
  const idem = {
    tenant: device.tenant,
    owner: device.owner,
    taskID: task.id,
    bodyHash: 'fixture-hash',
  };
  old.createTask(task, { tenant: device.tenant, owner: device.owner, key: 'key', rec: idem });
  const event = { seq: 1, type: 'task.done', data: { part: 1 } };
  old.appendEvent(task.id, event);
  return { old, seed, device, idem, task, event };
}

it('imports the entire old gateway including committed WAL rows and keeps SDK lookups intact', () => {
  const f = fixture();
  const { old, seed, device, idem, task, event } = createLegacyGateway(f.legacy);
  try {
    expect(existsSync(f.legacy + '-wal')).toBe(true);
    const storage = f.prepare();
    expect(storage.hasSavedPort()).toBe(true);
    const store = storage.open();
    try {
      expect(store.getSecret(signingKey)).toEqual(seed);
      expect(store.getSecret(LMBP_PORT_KEY)).toEqual(port);
      const rawSeed = f.db
        .prepare('SELECT value FROM lmbp_secrets WHERE name=?')
        .pluck()
        .get(signingKey);
      expect(rawSeed).not.toEqual(seed);
      expect(store.listDevices(device.tenant, device.owner)).toEqual([device]);
      expect(store.deviceAuthByUserCode(device.tenant, 'fixture')?.codeHash).toBe('latest');
      expect(f.db.prepare('SELECT max(rowid) FROM lmbp_device_auths').pluck().get()).toBe(51);
      expect(store.getIdempotency(device.tenant, device.owner, 'key')).toEqual(idem);
      expect(store.getTask(task.id)).toEqual({ ...task, events: [event] });
      store.putDevice({ ...device, status: 'revoked' });
      expect(old.getDevice(device.id)?.status).toBe('active');
    } finally {
      store.close();
    }
  } finally {
    old.close();
  }
  f.db.close();
  writeFileSync(f.legacy, 'stale file');
  const db = harnessDatabase(f.path).raw;
  const reopened = new LmbpStorage(db, f.cipher, f.root).open();
  try {
    expect(reopened.getSecret(signingKey)).toEqual(seed);
    expect(reopened.getDevice(device.id)?.status).toBe('revoked');
  } finally {
    reopened.close();
  }
});

it('rolls back all rows and retries the import after a failure on the last table', () => {
  const f = fixture();
  createLegacyGateway(f.legacy).old.close();
  const original = readFileSync(f.legacy);
  f.db.exec(
    "CREATE TRIGGER fail_copy BEFORE INSERT ON lmbp_events BEGIN SELECT RAISE(ABORT,'test'); END"
  );
  expect(() => f.prepare().hasSavedPort()).toThrow();
  expect(
    f.db.prepare("SELECT 1 FROM app_meta WHERE key='lmbp.gateway.imported'").get()
  ).toBeUndefined();
  for (const name of ['secrets', 'devices', 'device_auths', 'tasks', 'events', 'idempotency']) {
    expect(f.db.prepare(`SELECT count(*) FROM lmbp_${name}`).pluck().get()).toBe(0);
  }
  f.db.exec('DROP TRIGGER fail_copy');
  expect(f.prepare().hasSavedPort()).toBe(true);
  expect(f.db.prepare('SELECT count(*) FROM lmbp_events').pluck().get()).toBe(1);
  expect(readFileSync(f.legacy)).toEqual(original);
});

it('does not adopt another profile’s legacy file after first use without a gateway', () => {
  const f = fixture();
  expect(f.prepare().hasSavedPort()).toBe(false);
  expect(existsSync(dirname(f.legacy))).toBe(false);
  createLegacyGateway(f.legacy).old.close();
  expect(f.prepare().hasSavedPort()).toBe(false);
  expect(f.db.prepare('SELECT 1 FROM lmbp_devices').get()).toBeUndefined();
});

it('never bypasses a newer schema by opening a writable second connection', () => {
  const f = fixture();
  const storage = f.prepare();
  f.db.pragma('query_only=ON');
  expect(() => storage.open()).toThrow();
  expect(() => f.prepare().hasSavedPort()).toThrow();
});

it('keeps a broken legacy identity retryable instead of generating a new signing key', () => {
  const f = fixture();
  const { old, seed } = createLegacyGateway(f.legacy);
  try {
    old.db.prepare('DELETE FROM lmbp_secrets WHERE name = ?').run(signingKey);
    expect(() => f.prepare().open()).toThrow();
    expect(f.db.prepare('SELECT count(*) FROM lmbp_secrets').pluck().get()).toBe(0);
    old.putSecret(signingKey, seed);
    expect(f.prepare().hasSavedPort()).toBe(true);
  } finally {
    old.close();
  }
});

it('rejects damaged legacy databases and cannot silently replace a missing gateway identity', () => {
  const f = fixture();
  mkdirSync(dirname(f.legacy));
  writeFileSync(f.legacy, 'corrupt');
  expect(() => f.prepare().hasSavedPort()).toThrow();
  writeFileSync(f.legacy, '');
  createLegacyGateway(f.legacy).old.close();
  const storage = f.prepare();
  expect(storage.hasSavedPort()).toBe(true);
  f.db.prepare('DELETE FROM lmbp_secrets WHERE name=?').run(signingKey);
  const store = storage.open();
  try {
    expect(() => store.getSecret(signingKey)).toThrow();
    expect(f.db.prepare('SELECT count(*) FROM lmbp_secrets').pluck().get()).toBe(1);
  } finally {
    store.close();
  }
});
