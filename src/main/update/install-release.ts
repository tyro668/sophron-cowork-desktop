import { execFile, spawn } from 'node:child_process';
import { lstat, mkdtemp, rename, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { replaceAppImage, type ReleaseAsset } from './github-release';

const exec = promisify(execFile);
const run = async (program: string, args: string[]) =>
  (await exec(program, args, { timeout: 240_000 })).stdout.trim();

// The official assisted NSIS template runs StartApp in silent mode only with --force-run.
// --updated preserves user data. No shell, no user-provided flags or installation path.
export async function startWindowsUpdate(file: string) {
  const child = spawn(file, ['/S', '--updated', '--force-run'], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  });
  await new Promise<void>((done, fail) => {
    child.once('error', fail);
    child.once('spawn', done);
  });
  child.unref();
}

// Stage beside the installed app so renames never cross filesystems. Never clean up
// the backup if rollback failed: it might now be the only intact copy.
export async function replaceMacBundle(
  file: string,
  executable: string,
  version: string,
  command = run
) {
  const bundle = resolve(dirname(executable), '../..');
  const name = '九思助理.app';
  if (
    basename(bundle) !== name ||
    executable !== join(bundle, 'Contents/MacOS/九思助理') ||
    bundle.startsWith('/Volumes/') ||
    bundle.includes('/AppTranslocation/') ||
    !(await lstat(bundle)).isDirectory()
  )
    throw new Error('Install in a writable Applications folder first');
  const work = await mkdtemp(join(dirname(bundle), '.jiusi-update-'));
  const staged = join(work, name);
  const old = join(work, 'previous.app');
  let hasBackup = false;
  try {
    const mount = await mkdtemp(join(tmpdir(), 'jiusi-dmg-'));
    try {
      await command('/usr/bin/hdiutil', [
        'attach',
        '-readonly',
        '-nobrowse',
        '-mountpoint',
        mount,
        file,
      ]);
      try {
        await command('/usr/bin/ditto', [join(mount, name), staged]);
      } finally {
        await command('/usr/bin/hdiutil', ['detach', mount]);
      }
    } finally {
      // Never recursively remove a mount point.
      await rmdir(mount).catch(() => undefined);
    }
    if (!(await lstat(staged)).isDirectory()) throw new Error('Missing app bundle');
    const plist = join(staged, 'Contents/Info.plist');
    const property = (key: string) =>
      command('/usr/bin/plutil', ['-extract', key, 'raw', '-o', '-', plist]);
    if (
      (await property('CFBundleIdentifier')) !== 'com.sophron.app' ||
      (await property('CFBundleShortVersionString')) !== version ||
      (await property('CFBundleExecutable')) !== '九思助理'
    )
      throw new Error('Wrong app bundle');
    await command('/usr/bin/codesign', ['--verify', '--deep', '--strict', staged]);
    // Keep the one-time Gatekeeper approval from the installed app; a quarantine flag
    // copied from the DMG would make macOS re-prompt for the replaced bundle.
    await command('/usr/bin/xattr', ['-dr', 'com.apple.quarantine', staged]).catch(() => undefined);
    await rename(bundle, old);
    hasBackup = true;
    try {
      await rename(staged, bundle);
    } catch (error) {
      await rename(old, bundle);
      hasBackup = false;
      throw error;
    }
    hasBackup = false;
  } finally {
    if (!hasBackup) await rm(work, { recursive: true, force: true }).catch(() => undefined);
  }
}

// Ask the system package manager for authorization, never relaunch Electron as root.
export async function upgradeDeb(file: string, executable: string, version: string, command = run) {
  const owner = await command('/usr/bin/dpkg-query', ['-S', executable]);
  const field = (key: string) => command('/usr/bin/dpkg-deb', ['-f', file, key]);
  const pkg = await field('Package');
  if (
    pkg !== 'sophron' ||
    owner !== `${pkg}: ${executable}` ||
    (await field('Version')) !== version ||
    (await field('Architecture')) !== 'amd64'
  )
    throw new Error('Not the installed package');
  await exec('/usr/bin/pkexec', ['--disable-internal-agent', '/usr/bin/dpkg', '--install', file]);
}

// Returns the executable to relaunch. NSIS owns the restart on Windows.
export async function applyRelease(file: string, asset: ReleaseAsset): Promise<string | null> {
  if (basename(file) !== asset.name) throw new Error('Installer name mismatch');
  if (process.platform === 'win32' && file.endsWith('.exe')) {
    await startWindowsUpdate(file);
    return null;
  }
  if (process.platform === 'darwin' && file.endsWith('.dmg')) {
    await replaceMacBundle(file, process.execPath, asset.version);
    return process.execPath;
  }
  if (process.platform === 'linux' && file.endsWith('.deb')) {
    await upgradeDeb(file, process.execPath, asset.version);
    return process.execPath;
  }
  if (process.platform === 'linux' && file.endsWith('.AppImage') && process.env.APPIMAGE) {
    await replaceAppImage(file, process.env.APPIMAGE, asset.sha256);
    return process.env.APPIMAGE;
  }
  throw new Error('Unsupported installer');
}
