import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { replaceMacBundle, upgradeDeb } from '../main/update/install-release';

let root: string;
let app: string;
let executable: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'release test-'));
  app = join(root, '九思助理.app');
  executable = join(app, 'Contents/MacOS/九思助理');
  await mkdir(app);
  await writeFile(join(app, 'marker'), 'original');
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

it.each(['valid', 'wrong version', 'signature failed', 'copy failed', 'swap failed'])(
  'macOS bundle update: %s',
  async (scenario) => {
    const order: string[] = [];
    let staged = '';
    const command = async (file: string, args: string[]) => {
      order.push(file.endsWith('hdiutil') ? args[0] : file);
      if (file.endsWith('ditto')) {
        if (scenario === 'copy failed') throw new Error('copy');
        staged = args[1];
        await mkdir(staged);
        await writeFile(join(staged, 'marker'), 'new');
      }
      if (file.endsWith('codesign')) {
        if (scenario === 'signature failed') throw new Error('signature');
        if (scenario === 'swap failed') await rm(staged, { recursive: true });
      }
      if (args[1] === 'CFBundleIdentifier') return 'com.sophron.app';
      if (args[1] === 'CFBundleShortVersionString')
        return scenario === 'wrong version' ? '1.0.0' : '2.0.0';
      if (args[1] === 'CFBundleExecutable') return '九思助理';
      return '';
    };
    const change = replaceMacBundle('/test.dmg', executable, '2.0.0', command);
    if (scenario === 'valid') await change;
    else await expect(change).rejects.toThrow();
    expect(order.slice(0, 3)).toEqual(['attach', '/usr/bin/ditto', 'detach']);
    if (scenario === 'valid') expect(order.at(-1)).toBe('/usr/bin/xattr');
    expect(await readFile(join(app, 'marker'), 'utf8')).toBe(
      scenario === 'valid' ? 'new' : 'original'
    );
    expect(await readdir(root)).toEqual(['九思助理.app']);
  }
);

it('rejects a renamed or mounted Mac bundle without starting an installer', async () => {
  const command = vi.fn();
  await expect(
    replaceMacBundle(
      '/test.dmg',
      '/Volumes/X/九思助理.app/Contents/MacOS/九思助理',
      '1.1.0',
      command
    )
  ).rejects.toThrow();
  expect(command).not.toHaveBeenCalled();
});

it('refuses a mismatched DEB package before authorization', async () => {
  const command = vi
    .fn()
    .mockResolvedValueOnce('other: /opt/desktop')
    .mockResolvedValueOnce('sophron');
  await expect(upgradeDeb('/test.deb', '/opt/desktop', '1.1.0', command)).rejects.toThrow(
    'Not the installed package'
  );
  expect(command).toHaveBeenCalledTimes(2);
});
