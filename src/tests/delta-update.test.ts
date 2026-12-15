import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { buildDeltaArtifacts } from '../../scripts/release/delta-build';
import {
  DeltaUnavailable,
  prepareDeltaUpdate,
  verifyBusinessTree,
  verifyPreparedDelta,
} from '../main/update/delta-client';
import {
  parseDeltaManifest,
  splitChunkRanges,
  type DeltaManifest,
} from '../main/update/delta-format';

// Fixture paths named app.asar must be read as ordinary files under Electron's test runtime.
(process as unknown as { noAsar?: boolean }).noAsar = true;

let root: string;
let oldApp: string;
let newApp: string;
let manifest: DeltaManifest;
let pack: Buffer;

function put(base: string, path: string, data: string | Buffer, mode?: number) {
  const target = join(base, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, data);
  if (mode !== undefined) chmodSync(target, mode);
}

function sha(data: string | Buffer) {
  return createHash('sha256').update(data).digest('hex');
}

function pattern(size: number, seed: number) {
  const data = Buffer.alloc(size);
  let value = seed >>> 0;
  for (let i = 0; i < size; i++) {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    data[i] = value >>> 24;
  }
  return data;
}

const sharedApp = pattern(620 * 1024, 7);
const oldAsar = Buffer.from(sharedApp);
oldAsar.fill(0x55, 310_000, 313_000);
const newAsar = Buffer.from(sharedApp);
newAsar.fill(0xaa, 310_000, 311_500);

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'delta-update-'));
  oldApp = join(root, 'old', '九思助理.app');
  newApp = join(root, 'new', '九思助理.app');
  for (const app of [oldApp, newApp]) {
    put(app, 'Contents/Info.plist', app === oldApp ? 'version 10.1.5' : 'version 10.1.6');
    put(app, 'Contents/MacOS/九思助理', 'electron-launcher-binary');
    put(
      app,
      'Contents/Frameworks/Electron Framework.framework/Versions/A/Electron Framework',
      'electron-framework'
    );
    put(
      app,
      'Contents/Frameworks/Electron Framework.framework/Versions/A/_CodeSignature/CodeResources',
      'signature-' + (app === oldApp ? 'old' : 'new')
    );
    put(app, 'Contents/Resources/python/bin/python3', 'python-runtime');
    put(app, 'Contents/Resources/node/bin/node', 'node-runtime');
    put(app, 'Contents/Resources/app.asar', app === oldApp ? oldAsar : newAsar);
    put(app, 'Contents/Resources/mcp/tool.js', app === oldApp ? 'tool v1' : 'tool v2');
    put(app, 'Contents/Resources/dock-icons/keep.png', 'unchanged-icon');
  }
  put(newApp, 'Contents/Resources/tools/newtool', '#!/bin/sh\necho hi\n', 0o755);
  const out = join(root, 'out');
  buildDeltaArtifacts({
    root: newApp,
    platform: 'darwin',
    arch: 'arm64',
    version: '10.1.6',
    productName: '九思助理',
    base: 'sophron-cn-10.1.6-mac-arm64',
    outDir: out,
  });
  const compressed = readFileSync(join(out, 'sophron-cn-10.1.6-mac-arm64.delta.json.gz'));
  manifest = parseDeltaManifest(JSON.parse(gunzipSync(compressed).toString('utf8')));
  pack = readFileSync(join(out, 'sophron-cn-10.1.6-mac-arm64.delta.pack'));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

function rangesFrom(packBytes: Buffer) {
  const calls: Array<{ start: number; end: number }> = [];
  const fetchRange = async (start: number, end: number) => {
    calls.push({ start, end });
    return packBytes.subarray(start, end + 1);
  };
  return { calls, fetchRange };
}

it('splits business and runtime blocks and keeps content-defined boundaries after an edit', () => {
  const runtimePaths = manifest.runtime.files.map((file) => file.path);
  expect(runtimePaths).toContain('Contents/Resources/python/bin/python3');
  expect(runtimePaths).toContain('Contents/Resources/node/bin/node');
  expect(runtimePaths.some((path) => path.startsWith('Contents/Frameworks/'))).toBe(true);
  expect(runtimePaths).not.toContain('Contents/Resources/app.asar');
  expect(runtimePaths).not.toContain('Contents/Info.plist');
  expect(runtimePaths.some((path) => path.includes('_CodeSignature'))).toBe(false);
  expect(runtimePaths).not.toContain('Contents/MacOS/九思助理');

  const business = manifest.business.map((file) => file.path);
  expect(business).toContain('Contents/Resources/app.asar');
  expect(business).toContain('Contents/Info.plist');
  expect(business).toContain('Contents/Resources/tools/newtool');
  expect(business).toContain('Contents/Resources/mcp/tool.js');

  const before = splitChunkRanges(oldAsar);
  const after = splitChunkRanges(newAsar);
  expect(sha(oldAsar.subarray(before[0].offset, before[0].offset + before[0].length))).toBe(
    sha(newAsar.subarray(after[0].offset, after[0].offset + after[0].length))
  );
});

it('downloads only changed chunks, rebuilds business files and preserves modes', async () => {
  const { calls, fetchRange } = rangesFrom(pack);
  const progress = vi.fn();
  const prepared = await prepareDeltaUpdate({
    root: oldApp,
    platform: 'darwin',
    arch: 'arm64',
    version: '10.1.6',
    manifest,
    workDir: join(root, 'work'),
    progress,
    fetchRange,
  });
  const downloaded = calls.reduce((sum, call) => sum + call.end - call.start + 1, 0);
  expect(downloaded).toBeGreaterThan(0);
  expect(downloaded).toBeLessThan(pack.length);
  expect(progress).toHaveBeenLastCalledWith({
    transferred: downloaded,
    total: downloaded,
  });

  const stagedPaths = prepared.files.map((file) => file.path);
  expect(stagedPaths).toContain('Contents/Resources/app.asar');
  expect(stagedPaths).toContain('Contents/Resources/mcp/tool.js');
  expect(stagedPaths).toContain('Contents/Info.plist');
  expect(stagedPaths).toContain('Contents/Resources/tools/newtool');
  expect(stagedPaths).not.toContain('Contents/Resources/dock-icons/keep.png');
  expect(await readFile(join(prepared.directory, 'Contents/Resources/app.asar'))).toEqual(newAsar);
  expect(
    statSync(join(prepared.directory, 'Contents/Resources/tools/newtool')).mode & 0o111
  ).not.toBe(0);

  await expect(verifyPreparedDelta(prepared)).resolves.toBeUndefined();

  const fakeRoot = join(root, 'installed');
  for (const file of manifest.business) {
    put(fakeRoot, file.path, readFileSync(join(newApp, file.path)));
  }
  await expect(verifyBusinessTree(fakeRoot, manifest)).resolves.toBeUndefined();
  await writeFile(join(fakeRoot, 'Contents/Resources/mcp/tool.js'), 'tampered');
  await expect(verifyBusinessTree(fakeRoot, manifest)).rejects.toThrow('verification failed');
});

it('falls back when the Electron/Python/Node runtime differs from the target', async () => {
  put(oldApp, 'Contents/Resources/python/bin/python3', 'python-runtime-upgraded');
  const { fetchRange } = rangesFrom(pack);
  await expect(
    prepareDeltaUpdate({
      root: oldApp,
      platform: 'darwin',
      arch: 'arm64',
      version: '10.1.6',
      manifest,
      workDir: join(root, 'work'),
      progress: vi.fn(),
      fetchRange,
    })
  ).rejects.toBeInstanceOf(DeltaUnavailable);
});

it('rejects checksum-corrupted chunks and never stages them', async () => {
  const corrupted = Buffer.from(pack);
  corrupted[0] ^= 0xff;
  await expect(
    prepareDeltaUpdate({
      root: oldApp,
      platform: 'darwin',
      arch: 'arm64',
      version: '10.1.6',
      manifest,
      workDir: join(root, 'work'),
      progress: vi.fn(),
      fetchRange: async (start, end) => corrupted.subarray(start, end + 1),
    })
  ).rejects.toThrow();
  expect(existsSync(join(root, 'work', '10.1.6-darwin-arm64', 'payload'))).toBe(false);
});

it('validates manifest paths and rejects path traversal', () => {
  const invalid = JSON.parse(JSON.stringify(manifest)) as DeltaManifest;
  invalid.business[0].path = '../outside';
  expect(() => parseDeltaManifest(invalid)).toThrow('Invalid update file');
  const wrongSize = JSON.parse(JSON.stringify(manifest)) as DeltaManifest;
  wrongSize.business[0].size += 1;
  expect(() => parseDeltaManifest(wrongSize)).toThrow('chunks do not match');
  expect(parseDeltaManifest(JSON.parse(JSON.stringify(manifest))).business.length).toBe(
    manifest.business.length
  );
});

it('does not stage unchanged business files', async () => {
  // An older app already matching the target business block needs no rebuilt files.
  const { fetchRange, calls } = rangesFrom(pack);
  const prepared = await prepareDeltaUpdate({
    root: newApp,
    platform: 'darwin',
    arch: 'arm64',
    version: '10.1.6',
    manifest,
    workDir: join(root, 'work'),
    progress: vi.fn(),
    fetchRange,
  });
  expect(prepared.files).toEqual([]);
  expect(calls).toEqual([]);
});
