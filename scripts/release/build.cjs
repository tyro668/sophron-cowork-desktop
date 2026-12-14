// Use the normal packaging resources but only prepare runtimes for this native runner.
const { execFileSync } = require('node:child_process');
const { mkdirSync, copyFileSync, statSync, readdirSync } = require('node:fs');
const path = require('node:path');
const { build, Platform, Arch } = require('electron-builder');
const config = require('../../electron-builder.config.cjs');
const { version } = require('../../package.json');
const { artifactName } = require('../sophron-brand.cjs').getBrand();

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
  // Keep the developer signing/update configuration out of public, ad-hoc builds.
  delete config.afterAllArtifactBuild;
  config.publish = null;
  config.mac.identity = '-';
  config.mac.gatekeeperAssess = false;
  config.mac.notarize = false;
  config.linux.maintainer = 'Sophron contributors';
  config.linux.category = 'Office';
  config.linux.artifactName = base + '.${ext}';
  config.extraMetadata.homepage = `https://github.com/${process.env.GITHUB_REPOSITORY}`;
  config.extraMetadata.repository = config.extraMetadata.homepage;
  config.compression = 'normal';
  await build({
    targets: platform.createTarget(formats, Arch[process.arch]),
    config,
    publish: 'never',
  });
  const dir = config.directories.output;
  console.log('Build outputs:', readdirSync(dir));
  mkdirSync('installers');
  for (const ext of extensions) {
    const name = `${base}.${ext}`;
    const source = path.join(dir, name);
    if (statSync(source).size < 50_000_000) throw new Error(`Incomplete installer: ${name}`);
    copyFileSync(source, path.join('installers', name));
  }
}
main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
