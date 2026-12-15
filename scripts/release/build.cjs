// Use the normal packaging resources but only prepare runtimes for this native runner.
const { execFileSync } = require('node:child_process');
const { mkdirSync, copyFileSync, statSync, readdirSync, existsSync } = require('node:fs');
const path = require('node:path');
const { build, Platform, Arch } = require('electron-builder');

const { version } = require('../../package.json');
const { artifactName, productName } = require('../sophron-brand.cjs').getBrand();

const targets = {
  darwin: [Platform.MAC, ['dmg'], 'mac', ['dmg']],
  win32: [Platform.WINDOWS, ['nsis'], 'win', ['exe']],
  linux: [Platform.LINUX, ['AppImage', 'deb'], 'linux', ['AppImage', 'deb']],
};
const [platform, formats, label, extensions] = targets[process.platform];
const base = `${artifactName}-${version}-${label}-${process.arch}`;

async function main() {
  // Pin Linux to the same standalone Python release as macOS.
  process.env.SOPHRON_PYTHON_STANDALONE_URL_LINUX_X64 =
    'https://github.com/astral-sh/python-build-standalone/releases/download/20261003/cpython-3.14.8%2B20261003-x86_64-unknown-linux-gnu-install_only.tar.gz';
  for (const name of [
    'prepare:gui-tools',
    'prepare:python',
    'build:wsl-agent',
    'build:lima-agent',
    'build:mcp',
    'typecheck',
  ]) {
    execFileSync('npm', ['run', name], { stdio: 'inherit', shell: process.platform === 'win32' });
  }
  for (const args of [
    ['node_modules/vite/bin/vite.js', 'build', '--config', 'vite.config.ts'],
    ['scripts/pre-build-check.js'],
  ]) {
    execFileSync(process.execPath, args, { stdio: 'inherit' });
  }
  await build({
    targets: platform.createTarget(formats, Arch[process.arch]),
    config: 'scripts/release/config.cjs',
    publish: 'never',
  });
  const dir = path.join('release', artifactName);
  console.log('Build outputs:', readdirSync(dir));
  mkdirSync('installers');
  for (const ext of extensions) {
    const name = `${base}.${ext}`;
    const source = path.join(dir, name);
    if (statSync(source).size < 50_000_000) throw new Error(`Incomplete installer: ${name}`);
    copyFileSync(source, path.join('installers', name));
  }
  if (process.platform === 'darwin' || process.platform === 'win32') {
    const { buildDeltaArtifacts } = loadDeltaBuilder();
    const root =
      process.platform === 'darwin'
        ? path.join(findMacAppDir(dir), `${productName}.app`)
        : path.join(dir, findUnpackedDir(dir));
    const result = buildDeltaArtifacts({
      root,
      platform: process.platform === 'darwin' ? 'darwin' : 'win32',
      arch: process.arch,
      version,
      productName,
      base,
      outDir: 'installers',
    });
    console.log(
      `Delta update: ${result.businessFiles} business files (${result.businessBytes} bytes), ` +
        `${result.runtimeFiles} runtime entries, ${result.chunks} chunks, ` +
        `manifest ${result.manifestBytes} bytes, pack ${result.packBytes} bytes`
    );
  }
}

function findMacAppDir(dir) {
  const match = readdirSync(dir)
    .filter((name) => name.startsWith('mac'))
    .map((name) => path.join(dir, name))
    .find((candidate) => statSync(candidate).isDirectory());
  if (!match) throw new Error('Missing packaged macOS app directory');
  return match;
}

function findUnpackedDir(dir) {
  const match = readdirSync(dir).find((name) => name.endsWith('-unpacked'));
  if (!match) throw new Error('Missing packaged Windows app directory');
  return match;
}

function loadDeltaBuilder() {
  const { buildSync } = require('esbuild');
  const out = path.join(require('node:os').tmpdir(), `sophron-delta-build-${process.pid}.cjs`);
  buildSync({
    entryPoints: [path.join(__dirname, 'delta-build.ts')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    outfile: out,
    logLevel: 'warning',
  });
  return require(out);
}
main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
