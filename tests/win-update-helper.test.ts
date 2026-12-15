import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// Fixture paths named app.asar must be read as ordinary files under Electron's test runtime.
(process as unknown as { noAsar?: boolean }).noAsar = true;

const require = createRequire(import.meta.url);
const { applyDeltaPlan, safeJoin } = require('../scripts/release/win-update-helper.cjs');
const sha = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');

let root: string;
let target: string;
let staged: string;
let backup: string;

function put(base: string, path: string, data: string) {
  const file = join(base, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, data);
}

function planFor(files: Array<{ path: string; data: string }>) {
  return {
    targetDir: target,
    stagedDir: staged,
    backupDir: backup,
    files: files.map(({ path }) => {
      const data = readFileSync(join(staged, path));
      return { path, size: data.length, sha256: sha(data) };
    }),
  };
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'win-update-helper-'));
  target = join(root, 'installed');
  staged = join(root, 'payload');
  backup = join(root, 'backup');
  put(target, 'resources/app.asar', 'old asar');
  put(target, '九思助理.exe', 'old exe');
  put(staged, 'resources/app.asar', 'new asar');
  put(staged, '九思助理.exe', 'new exe');
  put(staged, 'resources/new.bin', 'new file');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

it('replaces business files, keeps backups and adds new files', async () => {
  const files = [
    { path: 'resources/app.asar', data: 'new asar' },
    { path: '九思助理.exe', data: 'new exe' },
    { path: 'resources/new.bin', data: 'new file' },
  ];
  await applyDeltaPlan(planFor(files));
  expect(readFileSync(join(target, 'resources/app.asar'), 'utf8')).toBe('new asar');
  expect(readFileSync(join(target, '九思助理.exe'), 'utf8')).toBe('new exe');
  expect(readFileSync(join(target, 'resources/new.bin'), 'utf8')).toBe('new file');
  expect(readFileSync(join(backup, 'resources/app.asar'), 'utf8')).toBe('old asar');
  expect(readFileSync(join(backup, '九思助理.exe'), 'utf8')).toBe('old exe');
});

it('rejects a corrupted staged file before touching the installed app', async () => {
  const plan = planFor([{ path: 'resources/app.asar', data: 'new asar' }]);
  plan.files[0].sha256 = '0'.repeat(64);
  await expect(applyDeltaPlan(plan)).rejects.toThrow('checksum mismatch');
  expect(readFileSync(join(target, 'resources/app.asar'), 'utf8')).toBe('old asar');
});

it('rolls back a partial replacement when a later target cannot be read', async () => {
  put(target, 'resources/new.bin', 'unrelated');
  rmSync(join(target, 'resources/new.bin'));
  mkdirSync(join(target, 'resources/new.bin'), { recursive: true });
  const log = vi.fn();
  const plan = planFor([
    { path: 'resources/app.asar', data: 'new asar' },
    { path: 'resources/new.bin', data: 'new file' },
  ]);
  await expect(applyDeltaPlan(plan, log)).rejects.toThrow('Target is not a file');
  expect(readFileSync(join(target, 'resources/app.asar'), 'utf8')).toBe('old asar');
  expect(log).toHaveBeenCalledWith(expect.stringContaining('apply failed'));
});

it('keeps paths inside their roots', () => {
  expect(() => safeJoin(target, '../escape')).toThrow('escapes');
  expect(() => safeJoin(target, '/absolute')).toThrow('Invalid update path');
  expect(() => safeJoin(target, 'resources\\..\\escape')).toThrow('Invalid update path');
  expect(safeJoin(target, 'resources/app.asar')).toBe(join(target, 'resources/app.asar'));
});
