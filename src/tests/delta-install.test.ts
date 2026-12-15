import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { applyMacDelta } from '../main/update/delta-install';
import type { PreparedDelta } from '../main/update/delta-client';
import type { DeltaManifest } from '../main/update/delta-format';

// Fixture paths named app.asar must be read as ordinary files under Electron's test runtime.
(process as unknown as { noAsar?: boolean }).noAsar = true;

const sha = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');

let root: string;
let applications: string;
let bundle: string;
let executable: string;
let prepared: PreparedDelta;

async function put(base: string, path: string, data: string) {
  const target = join(base, path);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, data);
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'mac-delta-'));
  applications = join(root, 'Applications');
  bundle = join(applications, '九思助理.app');
  executable = join(bundle, 'Contents/MacOS/九思助理');
  await put(bundle, 'Contents/MacOS/九思助理', 'launcher');
  await put(bundle, 'Contents/Info.plist', 'version 1.0.0');
  await put(bundle, 'Contents/Resources/app.asar', 'old asar');
  await put(bundle, 'Contents/Resources/keep.txt', 'keep me');
  const payload = join(root, 'stage', 'payload');
  await put(payload, 'Contents/Info.plist', 'version 2.0.0');
  await put(payload, 'Contents/Resources/app.asar', 'new asar');
  const business = [
    {
      path: 'Contents/Info.plist',
      size: 'version 2.0.0'.length,
      sha256: sha('version 2.0.0'),
      executable: false,
      chunks: [],
    },
    {
      path: 'Contents/Resources/app.asar',
      size: 'new asar'.length,
      sha256: sha('new asar'),
      executable: false,
      chunks: [],
    },
    {
      path: 'Contents/Resources/keep.txt',
      size: 'keep me'.length,
      sha256: sha('keep me'),
      executable: false,
      chunks: [],
    },
  ];
  const manifest: DeltaManifest = {
    format: 1,
    version: '2.0.0',
    platform: 'darwin',
    arch: 'arm64',
    runtime: { files: [], links: [] },
    business,
    chunks: [],
  };
  prepared = {
    directory: payload,
    version: '2.0.0',
    platform: 'darwin',
    files: business.slice(0, 2).map(({ path, size, sha256, executable }) => ({
      path,
      size,
      sha256,
      executable,
    })),
    manifest,
  };
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

function mockCommand(scenario: 'valid' | 'signature-failed' = 'valid') {
  const calls: Array<{ file: string; args: string[] }> = [];
  const command = async (file: string, args: string[]) => {
    calls.push({ file, args });
    if (file.endsWith('ditto')) await cp(args[0], args[1], { recursive: true });
    if (file.endsWith('plutil')) {
      if (args[1] === 'CFBundleIdentifier') return 'com.sophron.app';
      if (args[1] === 'CFBundleShortVersionString') return '2.0.0';
      if (args[1] === 'CFBundleExecutable') return '九思助理';
    }
    if (file.endsWith('codesign') && args.includes('--verify') && scenario === 'signature-failed')
      throw new Error('signature');
    return '';
  };
  return { calls, command };
}

it('stages a complete bundle, verifies it, re-signs and swaps it in', async () => {
  const { calls, command } = mockCommand();
  await expect(applyMacDelta(prepared, executable, '2.0.0', command)).resolves.toBe(executable);
  expect(await readFile(join(bundle, 'Contents/Resources/app.asar'), 'utf8')).toBe('new asar');
  expect(await readFile(join(bundle, 'Contents/Info.plist'), 'utf8')).toBe('version 2.0.0');
  expect(await readFile(join(bundle, 'Contents/Resources/keep.txt'), 'utf8')).toBe('keep me');
  expect(await readdir(applications)).toEqual(['九思助理.app']);
  const files = calls.map((call) => call.file.split('/').pop());
  expect(files.slice(0, 2)).toEqual(['ditto', 'plutil']);
  expect(files.filter((file) => file === 'codesign')).toHaveLength(2);
  const xattr = calls.find((call) => call.file.endsWith('xattr'));
  expect(xattr?.args).toEqual([
    '-dr',
    'com.apple.quarantine',
    expect.stringContaining('九思助理.app'),
  ]);
  expect(files.indexOf('xattr')).toBeGreaterThan(files.lastIndexOf('codesign'));
  expect(calls.find((call) => call.file.endsWith('codesign'))?.args).toEqual(
    expect.arrayContaining([
      '--force',
      '--sign',
      '-',
      '--preserve-metadata=entitlements,requirements,flags,runtime',
    ])
  );
});

it('leaves the running bundle untouched when verification fails', async () => {
  const { command } = mockCommand('signature-failed');
  await expect(applyMacDelta(prepared, executable, '2.0.0', command)).rejects.toThrow('signature');
  expect(await readFile(join(bundle, 'Contents/Resources/app.asar'), 'utf8')).toBe('old asar');
  expect(await readdir(applications)).toEqual(['九思助理.app']);
});
