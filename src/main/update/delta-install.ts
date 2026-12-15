import { execFile, spawn } from 'node:child_process';
import { constants } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import {
  resolveDeltaPath,
  verifyBusinessTree,
  verifyPreparedDelta,
  type PreparedDelta,
} from './delta-client';
import { rawFs, rawFsPromises as fsp } from './raw-fs';

const exec = promisify(execFile);
const run = async (program: string, args: string[]) =>
  (await exec(program, args, { timeout: 240_000 })).stdout.trim();

export function deltaPrerequisites(
  platform: NodeJS.Platform,
  resourcesPath: string
): string | null {
  if (platform === 'darwin') return null;
  if (platform === 'win32') {
    if (!rawFs.existsSync(join(resourcesPath, 'node', 'node.exe')))
      return 'missing bundled Node runtime';
    if (!rawFs.existsSync(join(resourcesPath, 'update-helper.cjs'))) return 'missing update helper';
    return null;
  }
  return 'incremental updates are not available on this platform';
}

/**
 * Copies the current app bundle beside itself, overlays the staged business files,
 * verifies the complete business block, re-signs the ad-hoc bundle and swaps it in.
 * The running bundle is restored untouched if any step fails.
 */
export async function applyMacDelta(
  prepared: PreparedDelta,
  executable: string,
  version = prepared.version,
  command = run
) {
  await verifyPreparedDelta(prepared);
  const bundle = resolve(dirname(executable), '../..');
  const name = '九思助理.app';
  if (
    basename(bundle) !== name ||
    executable !== join(bundle, 'Contents/MacOS/九思助理') ||
    bundle.startsWith('/Volumes/') ||
    bundle.includes('/AppTranslocation/') ||
    !(await fsp.lstat(bundle)).isDirectory()
  )
    throw new Error('Install in a writable Applications folder first');
  const work = await fsp.mkdtemp(join(dirname(bundle), '.jiusi-update-'));
  const staged = join(work, name);
  const old = join(work, 'previous.app');
  let hasBackup = false;
  try {
    await command('/usr/bin/ditto', [bundle, staged]);
    for (const file of prepared.files) {
      const source = resolveDeltaPath(prepared.directory, file.path);
      const target = resolveDeltaPath(staged, file.path);
      await fsp.mkdir(dirname(target), { recursive: true });
      await fsp.copyFile(source, target);
      if (file.executable) await fsp.chmod(target, 0o755).catch(() => undefined);
    }
    await verifyBusinessTree(staged, prepared.manifest);
    const plist = join(staged, 'Contents/Info.plist');
    const property = (key: string) =>
      command('/usr/bin/plutil', ['-extract', key, 'raw', '-o', '-', plist]);
    if (
      (await property('CFBundleIdentifier')) !== 'com.sophron.app' ||
      (await property('CFBundleShortVersionString')) !== version ||
      (await property('CFBundleExecutable')) !== '九思助理'
    )
      throw new Error('Wrong app bundle');
    // Patching resources invalidates the outer seal. Keep the original runtime flags and
    // entitlements, re-sign only this bundle ad hoc and verify the deep signature again.
    await command('/usr/bin/codesign', [
      '--force',
      '--sign',
      '-',
      '--preserve-metadata=entitlements,requirements,flags,runtime',
      staged,
    ]);
    await command('/usr/bin/codesign', ['--verify', '--deep', '--strict', staged]);
    // The copy inherits the quarantine flag from the installed app. The user already
    // approved this app once; without clearing it Gatekeeper would judge the freshly
    // ad-hoc signed bundle as a new, unidentified download and block the launch.
    await command('/usr/bin/xattr', ['-dr', 'com.apple.quarantine', staged]).catch(() => undefined);
    await fsp.rename(bundle, old);
    hasBackup = true;
    try {
      await fsp.rename(staged, bundle);
    } catch (error) {
      await fsp.rename(old, bundle);
      hasBackup = false;
      throw error;
    }
    hasBackup = false;
    return executable;
  } finally {
    if (!hasBackup) await fsp.rm(work, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** Starts the detached helper that swaps business files after this process exits. */
export async function startWindowsDelta(
  prepared: PreparedDelta,
  executable: string,
  resourcesPath: string
) {
  await verifyPreparedDelta(prepared);
  const nodeExe = join(resourcesPath, 'node', 'node.exe');
  const helper = join(resourcesPath, 'update-helper.cjs');
  if (!rawFs.existsSync(nodeExe) || !rawFs.existsSync(helper))
    throw new Error('Missing update helper');
  const targetDir = dirname(executable);
  await fsp.access(targetDir, constants.W_OK).catch(() => {
    throw new Error('Install in a writable folder first');
  });
  for (const file of prepared.files) {
    const target = resolveDeltaPath(targetDir, file.path);
    if (rawFs.existsSync(target)) {
      await fsp.access(target, constants.W_OK).catch(() => {
        throw new Error(`Install folder is not writable: ${file.path}`);
      });
    }
  }
  const stageRoot = dirname(prepared.directory);
  const planPath = join(stageRoot, 'update-plan.json');
  const logPath = join(stageRoot, 'apply.log');
  const backupDir = join(stageRoot, 'backup');
  const plan = {
    parentPid: process.pid,
    targetDir,
    stagedDir: prepared.directory,
    backupDir,
    logPath,
    relaunch: executable,
    files: prepared.files.map(({ path, size, sha256 }) => ({ path, size, sha256 })),
  };
  await fsp.writeFile(planPath, JSON.stringify(plan), { mode: 0o600 });
  const child = spawn(nodeExe, [helper, planPath], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  });
  await new Promise<void>((done, fail) => {
    child.once('error', fail);
    child.once('spawn', done);
  });
  child.unref();
  return null;
}

export async function applyPreparedDelta(
  prepared: PreparedDelta,
  executable = process.execPath,
  resourcesPath = process.resourcesPath
): Promise<string | null> {
  if (prepared.platform === 'darwin') return applyMacDelta(prepared, executable);
  if (prepared.platform === 'win32') return startWindowsDelta(prepared, executable, resourcesPath);
  throw new Error('Unsupported incremental update platform');
}
