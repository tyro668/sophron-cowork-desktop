import { createHash, randomUUID } from 'node:crypto';
import { constants, createReadStream, createWriteStream } from 'node:fs';
import { chmod, copyFile, lstat, mkdir, readdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { AppUpdateState } from '../../shared/contracts';

const releases = 'https://github.com/tyro668/sophron-cowork-desktop/releases';
const maxBytes = 2 * 1024 ** 3;
const stable = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;

export interface ReleaseFetchInit {
  redirect: 'manual' | 'error';
  signal?: AbortSignal;
  cache?: RequestCache;
  headers?: Record<string, string>;
}
export type ReleaseFetch = (url: string, init: ReleaseFetchInit) => Promise<Response>;

export interface ReleaseDeltaAssets {
  manifest: { name: string; sha256: string };
  pack: { name: string; sha256: string };
}

export interface ReleaseAsset {
  version: string;
  name: string;
  sha256: string;
  delta?: ReleaseDeltaAssets;
}

export function installerSuffix(platform: NodeJS.Platform, arch: string, appImage: boolean) {
  if (platform === 'darwin' && (arch === 'arm64' || arch === 'x64')) return `mac-${arch}.dmg`;
  if (platform === 'win32' && arch === 'x64') return 'win-x64.exe';
  if (platform === 'linux' && arch === 'x64')
    return appImage ? 'linux-x64.AppImage' : 'linux-x64.deb';
  return null;
}

export function newerStable(version: string, current: string) {
  if (!stable.test(version) || !stable.test(current)) return false;
  const installed = current.split('.').map(Number);
  const parts = version.split('.').map(Number);
  const first = parts.findIndex((n, i) => n !== installed[i]);
  return first !== -1 && parts[first] > installed[first];
}

// Use the public latest redirect, not the API (shared IPs can exhaust its anonymous quota).
// Neither URLs nor paths come from IPC or release descriptions.
async function openReleaseFile(
  version: string,
  name: string,
  timeout: number,
  fetcher: ReleaseFetch,
  headers: Record<string, string> = {},
  allowPartial = false
) {
  const options = {
    redirect: 'manual' as const,
    signal: AbortSignal.timeout(timeout),
    ...(Object.keys(headers).length ? { headers } : {}),
  };
  const response = await fetcher(`${releases}/download/v${version}/${name}`, options);
  const accepted = (status: number) => status === 200 || (allowPartial && status === 206);
  if (accepted(response.status)) return response;
  await response.body?.cancel();
  const location = response.headers.get('location');
  if (
    response.status !== 302 ||
    !location ||
    new URL(location).origin !== 'https://release-assets.githubusercontent.com'
  )
    throw new Error('Unexpected asset response');
  const asset = await fetcher(location, { ...options, redirect: 'error' });
  if (accepted(asset.status)) return asset;
  await asset.body?.cancel();
  throw new Error('Asset unavailable');
}

const releaseFile = (version: string, name: string, timeout: number, fetcher: ReleaseFetch) =>
  openReleaseFile(version, name, timeout, fetcher);

function deltaPlatformKey(suffix: string): string | null {
  if (suffix === 'mac-arm64.dmg') return 'mac-arm64';
  if (suffix === 'mac-x64.dmg') return 'mac-x64';
  if (suffix === 'win-x64.exe') return 'win-x64';
  return null;
}

function deltaAssetNames(version: string, key: string) {
  const base = `sophron-cn-${version}-${key}.delta`;
  return { manifest: `${base}.json.gz`, pack: `${base}.pack` };
}

export async function latestRelease(
  current: string,
  suffix: string,
  fetcher: ReleaseFetch = fetch
): Promise<ReleaseAsset | null> {
  const response = await fetcher(`${releases}/latest`, {
    redirect: 'manual',
    signal: AbortSignal.timeout(15000),
    cache: 'no-store',
  });
  await response.body?.cancel();
  const prefix = `${releases}/tag/v`;
  const tag = response.headers.get('location');
  if (response.status !== 302 || !tag?.startsWith(prefix)) throw new Error('Release check failed');
  const version = tag.slice(prefix.length);
  if (!newerStable(version, current)) return null;
  const name = `sophron-cn-${version}-${suffix}`;
  const sums = await releaseFile(version, 'SHA256SUMS.txt', 20000, fetcher);
  const checksums = new Map<string, string>();
  for (const line of (await sums.text()).split(/\r?\n/)) {
    if (!line) continue;
    const match = /^([a-f0-9]{64}) {2}(.+)$/.exec(line);
    if (!match) continue;
    if (checksums.has(match[2])) throw new Error('Duplicate installer checksum');
    checksums.set(match[2], match[1]);
  }
  const sha256 = checksums.get(name);
  if (!sha256) throw new Error('Missing installer checksum');
  const asset: ReleaseAsset = { version, name, sha256 };
  const key = deltaPlatformKey(suffix);
  if (key) {
    const names = deltaAssetNames(version, key);
    const manifest = checksums.get(names.manifest);
    const pack = checksums.get(names.pack);
    if (manifest && pack)
      asset.delta = {
        manifest: { name: names.manifest, sha256: manifest },
        pack: { name: names.pack, sha256: pack },
      };
  }
  return asset;
}

export interface ReleaseBytesOptions {
  sha256?: string;
  maxBytes: number;
  timeout: number;
  range?: { start: number; end: number };
  fetcher?: ReleaseFetch;
}

/** Fetch a small asset whole, or an exact byte range of a large pack file. */
export async function fetchReleaseBytes(
  version: string,
  name: string,
  options: ReleaseBytesOptions
): Promise<Buffer> {
  const fetcher = options.fetcher ?? fetch;
  const headers: Record<string, string> = options.range
    ? { Range: `bytes=${options.range.start}-${options.range.end}` }
    : {};
  const response = await openReleaseFile(
    version,
    name,
    options.timeout,
    fetcher,
    headers,
    Boolean(options.range)
  );
  try {
    const declared = Number(response.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > options.maxBytes)
      throw new Error('Update asset too large');
    if (options.range && response.status !== 206) throw new Error('Range not supported');
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!bytes.length || bytes.length > options.maxBytes) throw new Error('Invalid update asset');
    if (options.range && bytes.length !== options.range.end - options.range.start + 1)
      throw new Error('Unexpected update range');
    if (options.sha256 && createHash('sha256').update(bytes).digest('hex') !== options.sha256)
      throw new Error('Update asset checksum mismatch');
    return bytes;
  } catch (error) {
    await response.body?.cancel().catch(() => undefined);
    throw error;
  }
}

export async function verifyFile(path: string, expected: string) {
  if (!(await lstat(path)).isFile()) throw new Error('Invalid update file');
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  if (hash.digest('hex') !== expected) throw new Error('Installer checksum mismatch');
}

// This directory is managed by the updater. Only prune our own files, never
// arbitrary user files. Reuse a completed download across application restarts.
async function prepareCache(directory: string, asset: ReleaseAsset) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const names = await readdir(directory);
  for (const name of names) {
    if (
      name !== asset.name &&
      /^(?:[0-9a-f-]{36}\.part|sophron-cn-\d+\.\d+\.\d+-(?:mac-(?:arm64|x64)\.dmg|win-x64\.exe|linux-x64\.(?:deb|AppImage)))$/.test(
        name
      )
    ) {
      await rm(join(directory, name), { force: true }).catch(() => undefined);
    }
  }
  if (!names.includes(asset.name)) return false;
  try {
    await verifyFile(join(directory, asset.name), asset.sha256);
    return true;
  } catch {
    return false;
  }
}

export async function downloadRelease(
  asset: ReleaseAsset,
  directory: string,
  progress: (patch: Partial<AppUpdateState>) => void,
  fetcher: ReleaseFetch = fetch
) {
  const dest = join(directory, asset.name);
  if (await prepareCache(directory, asset)) return dest;
  const temp = join(directory, `${randomUUID()}.part`);
  const response = await releaseFile(asset.version, asset.name, 30 * 60 * 1000, fetcher);
  const total = Number(response.headers.get('content-length'));
  if (!response.body || total > maxBytes) {
    await response.body?.cancel();
    throw new Error('Invalid installer size');
  }
  const reader = response.body.getReader();
  const hash = createHash('sha256');
  async function* chunks() {
    let transferred = 0,
      last = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      transferred += value.byteLength;
      if (transferred > maxBytes) throw new Error('Installer too large');
      hash.update(value);
      if (Date.now() - last >= 200) {
        last = Date.now();
        progress({
          transferred,
          total: total || null,
          percent: total ? Math.min(99, Math.floor((transferred * 100) / total)) : null,
        });
      }
      yield value;
    }
    if (!transferred || (total && total !== transferred) || hash.digest('hex') !== asset.sha256)
      throw new Error('Installer checksum mismatch');
    progress({ transferred, total: transferred, percent: 99 });
  }
  try {
    await pipeline(chunks(), createWriteStream(temp, { flags: 'wx', mode: 0o600 }));
    await rename(temp, dest);
    return dest;
  } finally {
    await reader.cancel().catch(() => undefined);
    await rm(temp, { force: true });
  }
}

// Stage on the same filesystem. A failed copy or hash check leaves the running image intact.
export async function replaceAppImage(file: string, target: string, sha256: string) {
  if (!target.endsWith('.AppImage') || !(await lstat(target)).isFile())
    throw new Error('Not an AppImage');
  const staged = `${target}.${randomUUID()}.part`;
  try {
    await copyFile(file, staged, constants.COPYFILE_EXCL);
    await verifyFile(staged, sha256);
    await chmod(staged, 0o755);
    await rename(staged, target);
  } finally {
    await rm(staged, { force: true });
  }
}
