// Launch the *delivered* binaries on disposable CI runners. No account or model is required.
const assert = require('node:assert/strict');
const { execFileSync, spawn } = require('node:child_process');
const { mkdtempSync, readdirSync, chmodSync, readFileSync, statSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');
const { version } = require('../../package.json');
const { artifactName, productName } = require('../sophron-brand.cjs').getBrand();
const tmp = mkdtempSync(join(tmpdir(), 'desktop-smoke-'));
const run = (cmd, ...args) =>
  execFileSync(cmd, args, { cwd: tmp, stdio: 'inherit', timeout: 240000 });

// Ask Chromium for a visible navigation rail and check a real renderer -> preload -> main IPC call.
async function ready(url) {
  const ws = new WebSocket(url);
  try {
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Renderer timeout')), 6000);
      ws.onclose = () => {
        clearTimeout(timer);
        resolve(false);
      };
      ws.onerror = () => reject(new Error('Renderer disconnected'));
      ws.onopen = () =>
        ws.send(
          JSON.stringify({
            id: 1,
            method: 'Runtime.evaluate',
            params: {
              expression: `document.querySelector('[data-testid="sidebar-activity-rail"]')?.offsetWidth > 0 && window.electronAPI?.getVersion()`,
              awaitPromise: true,
              returnByValue: true,
            },
          })
        );
      ws.onmessage = (e) => {
        const msg = JSON.parse(e.data);
        if (msg.id === 1) {
          clearTimeout(timer);
          resolve(msg.result?.result?.value);
        }
      };
    });
  } finally {
    ws.close();
  }
}
async function launch(exe) {
  console.log('Checking GUI:', exe);
  const profile = mkdtempSync(join(tmp, 'profile-'));
  const child = spawn(exe, ['--remote-debugging-port=9345', `--user-data-dir=${profile}`], {
    cwd: tmp,
    stdio: 'inherit',
  });
  const closed = new Promise((resolve) => child.once('close', resolve));
  try {
    const deadline = Date.now() + 90000;
    let lastError;
    while (Date.now() < deadline) {
      await sleep(700);
      assert.equal(child.exitCode, null, 'Application quit before its window loaded');
      assert.equal(child.signalCode, null, 'Application crashed');
      try {
        const tabs = await (
          await fetch('http://127.0.0.1:9345/json/list', { signal: AbortSignal.timeout(2500) })
        ).json();
        for (const tab of tabs) {
          if (
            tab.type === 'page' &&
            tab.url.startsWith('file:') &&
            (await ready(tab.webSocketDebuggerUrl)) === version
          ) {
            console.log(`PASS: GUI and IPC ${version} (${process.platform}-${process.arch})`);
            return;
          }
        }
      } catch (error) {
        lastError = error;
      }
    }
    throw new Error('Timed out waiting for the packaged desktop UI', { cause: lastError });
  } finally {
    child.kill();
    await Promise.race([closed, sleep(4000, {}, { ref: false })]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  }
}
// Check what Finder actually reads, not just the extra icon shipped for the Dock.
function checkMacIcons(mount, app) {
  const contents = join(mount, app, 'Contents');
  const iconFile = execFileSync(
    'plutil',
    ['-extract', 'CFBundleIconFile', 'raw', '-o', '-', join(contents, 'Info.plist')],
    { encoding: 'utf8' }
  ).trim();
  const expected = readFileSync(resolve('resources/icon.icns'));
  for (const file of [join(contents, 'Resources', iconFile), join(mount, '.VolumeIcon.icns')]) {
    assert.ok(readFileSync(file).equals(expected), `Unexpected packaged icon: ${file}`);
  }
  console.log('PASS: Finder app and DMG volume icons match the desktop artwork');
}

async function main() {
  delete process.env.NODE_OPTIONS;
  const allFiles = readdirSync('installers');
  const files = allFiles.filter((file) => /\.(?:dmg|exe|deb|AppImage)$/.test(file));
  assert.equal(files.length, process.platform === 'linux' ? 2 : 1);
  if (process.platform === 'darwin' || process.platform === 'win32') {
    const key = `${process.platform === 'darwin' ? 'mac' : 'win'}-${process.arch}`;
    for (const ext of ['delta.json.gz', 'delta.pack']) {
      const name = `${artifactName}-${version}-${key}.${ext}`;
      assert.ok(allFiles.includes(name), `Missing delta asset: ${name}`);
      assert.ok(statSync(join('installers', name)).size > 0, `Empty delta asset: ${name}`);
    }
  }
  for (const file of files) {
    const pkg = resolve('installers', file);
    console.log('Testing', file);
    if (file.endsWith('.dmg')) {
      const mount = join(tmp, 'mounted');
      const app = `${productName}.app`;
      run('hdiutil', 'attach', '-readonly', '-nobrowse', '-mountpoint', mount, pkg);
      try {
        checkMacIcons(mount, app);
        run('ditto', join(mount, app), join(tmp, app));
      } finally {
        run('hdiutil', 'detach', mount);
      }
      run('codesign', '--verify', '--deep', '--strict', join(tmp, app));
      await launch(join(tmp, app, 'Contents', 'MacOS', productName));
    } else if (file.endsWith('.exe')) {
      const dest = join(tmp, 'installed');
      run(pkg, '/S', `/D=${dest}`);
      await launch(join(dest, productName + '.exe'));
    } else if (file.endsWith('.deb')) {
      run('dpkg-deb', '-x', pkg, 'deb');
      await launch(join(tmp, 'deb', 'opt', productName, 'sophron'));
    } else if (file.endsWith('.AppImage')) {
      chmodSync(pkg, 0o755);
      execFileSync(pkg, ['--appimage-extract'], {
        cwd: tmp,
        stdio: ['ignore', 'ignore', 'inherit'],
      });
      await launch(join(tmp, 'squashfs-root', 'AppRun'));
    } else throw new Error(`Unexpected artifact: ${file}`);
  }
}
main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
