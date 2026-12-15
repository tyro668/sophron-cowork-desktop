import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  downloadRelease,
  installerSuffix,
  latestRelease,
  newerStable,
  replaceAppImage,
  verifyFile,
  type ReleaseFetch,
} from '../main/update/github-release';

const base = 'https://github.com/tyro668/sophron-cowork-desktop/releases';
const payload = 'installer';
const asset = {
  version: '1.10.0',
  name: 'sophron-cn-1.10.0-linux-x64.deb',
  sha256: createHash('sha256').update(payload).digest('hex'),
};
const redirect = (location: string) => new Response(null, { status: 302, headers: { location } });
const request = vi.fn();
let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'release-test-'));
  vi.stubGlobal('fetch', request.mockReset());
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await rm(dir, { recursive: true, force: true });
});

it('orders stable tags by number and ignores pre-releases, malformed versions and downgrades', () => {
  expect(newerStable('1.10.0', '1.9.18')).toBe(true);
  for (const v of ['1.9.0', '1.9.18', '1.10.0-beta.1', '2.0.0/../', '2.0.0?x', '02.0.0'])
    expect(newerStable(v, '1.9.18')).toBe(false);
});
it('matches only the five available platform packages', () => {
  expect(installerSuffix('linux', 'x64', true)).toBe('linux-x64.AppImage');
  expect(installerSuffix('linux', 'x64', false)).toBe('linux-x64.deb');
  expect(installerSuffix('darwin', 'arm64', false)).toBe('mac-arm64.dmg');
  expect(installerSuffix('darwin', 'x64', false)).toBe('mac-x64.dmg');
  expect(installerSuffix('win32', 'x64', false)).toBe('win-x64.exe');
  expect(installerSuffix('linux', 'arm64', true)).toBeNull();
});
it('only loads a checksummed matching asset from the exact release', async () => {
  request
    .mockResolvedValueOnce(redirect(`${base}/tag/v1.10.0`))
    .mockResolvedValueOnce(redirect('https://release-assets.githubusercontent.com/path'))
    .mockResolvedValueOnce(new Response(`${asset.sha256}  ${asset.name}\r\n`));
  await expect(latestRelease('1.9.0', 'linux-x64.deb')).resolves.toEqual(asset);
  expect(request.mock.calls[1][0]).toBe(`${base}/download/v1.10.0/SHA256SUMS.txt`);
  expect(request).toHaveBeenCalledTimes(3);
});
it('does not request a manifest at the current version', async () => {
  request.mockResolvedValueOnce(redirect(`${base}/tag/v1.10.0`));
  await expect(latestRelease('1.10.0', 'linux-x64.deb')).resolves.toBeNull();
  expect(request).toHaveBeenCalledTimes(1);
});
it('rejects missing, duplicate and wrong-platform checksums and unexpected redirects', async () => {
  const line = `${asset.sha256}  ${asset.name}`;
  for (const res of [
    new Response(''),
    new Response(line + '\n' + line),
    new Response(line + '.sig'),
    redirect('https://release-assets.githubusercontent.com.invalid/file'),
  ]) {
    request.mockResolvedValueOnce(redirect(`${base}/tag/v1.10.0`)).mockResolvedValueOnce(res);
    await expect(latestRelease('1.9.0', 'linux-x64.deb')).rejects.toThrow();
  }
  expect(request).toHaveBeenCalledTimes(8);
});
it('removes incomplete and corrupted files and allows a clean retry; revalidates cached downloads', async () => {
  const progress = vi.fn();
  request
    .mockResolvedValueOnce(new Response(payload, { headers: { 'content-length': '300' } }))
    .mockResolvedValueOnce(new Response('corrupted'))
    .mockResolvedValueOnce(new Response(payload));
  for (let i = 0; i < 2; i++) {
    await expect(downloadRelease(asset, dir, progress)).rejects.toThrow();
    expect(await readdir(dir)).toEqual([]);
  }
  const file = await downloadRelease(asset, dir, progress);
  expect(progress).toHaveBeenCalled();
  expect(await downloadRelease(asset, dir, progress)).toBe(file);
  expect(request).toHaveBeenCalledTimes(3);
  await writeFile(file, 'changed after download');
  await expect(verifyFile(file, asset.sha256)).rejects.toThrow();
});
it('uses the supplied transport for checks and downloads', async () => {
  const transport = vi.fn<ReleaseFetch>();
  transport
    .mockResolvedValueOnce(redirect(`${base}/tag/v1.10.0`))
    .mockResolvedValueOnce(redirect('https://release-assets.githubusercontent.com/path'))
    .mockResolvedValueOnce(new Response(`${asset.sha256}  ${asset.name}\r\n`))
    .mockResolvedValueOnce(redirect('https://release-assets.githubusercontent.com/installer'))
    .mockResolvedValueOnce(
      new Response(payload, { headers: { 'content-length': String(payload.length) } })
    );
  await expect(latestRelease('1.9.0', 'linux-x64.deb', transport)).resolves.toEqual(asset);
  const file = await downloadRelease(asset, dir, vi.fn(), transport);
  expect(await readFile(file, 'utf8')).toBe(payload);
  expect(transport.mock.calls.map(([url, init]) => [url, init.redirect])).toEqual([
    [`${base}/latest`, 'manual'],
    [`${base}/download/v1.10.0/SHA256SUMS.txt`, 'manual'],
    ['https://release-assets.githubusercontent.com/path', 'error'],
    [`${base}/download/v1.10.0/${asset.name}`, 'manual'],
    ['https://release-assets.githubusercontent.com/installer', 'error'],
  ]);
  expect(request).not.toHaveBeenCalled();
});
it('only replaces an AppImage after verifying the staged copy', async () => {
  const target = join(dir, 'Original.AppImage');
  const file = join(dir, 'New.AppImage');
  await writeFile(target, 'old');
  await writeFile(file, payload);
  await expect(replaceAppImage(file, target, 'bad')).rejects.toThrow();
  expect(await readFile(target, 'utf8')).toBe('old');
  await replaceAppImage(file, target, asset.sha256);
  expect(await readFile(target, 'utf8')).toBe(payload);
  if (process.platform !== 'win32') expect((await stat(target)).mode & 0o777).toBe(0o755);
});
