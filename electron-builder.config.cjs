const { getBrand } = require('./scripts/sophron-brand.cjs');

const brand = getBrand();
const macIcon = 'resources/icon.icns';
const winIcon = 'resources/icon.ico';

const artifactPattern = `${brand.artifactName}-\${version}`;
const updatePublishUrl =
  process.env.SOPHRON_UPDATE_PUBLISH_URL || 'https://download.sophron.ai/updates/stable';

module.exports = {
  appId: 'com.sophron.app',
  productName: brand.productName,
  copyright: `Copyright © 2026 ${brand.copyrightOwner}`,

  directories: {
    output: `release/${brand.artifactName}`,
    buildResources: 'resources',
  },

  npmRebuild: true,
  afterPack: './scripts/after-pack.js',
  afterAllArtifactBuild: './scripts/compress-dmg.js',
  publish: [
    {
      provider: 'generic',
      url: updatePublishUrl,
    },
  ],

  files: [
    'dist/**/*',
    'dist-electron/**/*',
    'package.json',
    'node_modules/@img/**/*',
    'node_modules/better-sqlite3/**/*',
    'node_modules/libsodium/**/*',
    'node_modules/libsodium-wrappers/**/*',
    'node_modules/@silvia-odwyer/photon-node/**/*',
    'node_modules/@duckdb/**/*',
    'node_modules/@anthropic-ai/sdk/**/*',
    'node_modules/@larksuiteoapi/**/*',
    'node_modules/openai/**/*',
    'node_modules/@modelcontextprotocol/**/*',
    'node_modules/chokidar/**/*',
    'node_modules/archiver/**/*',
    'node_modules/ngrok/**/*',
    'node_modules/ws/**/*',
    'node_modules/glob/**/*',
    'node_modules/dotenv/**/*',
    'node_modules/electron-updater/**/*',
    'node_modules/builder-util-runtime/**/*',
    'node_modules/fs-extra/**/*',
    'node_modules/js-yaml/**/*',
    'node_modules/lazy-val/**/*',
    'node_modules/lodash.escaperegexp/**/*',
    'node_modules/lodash.isequal/**/*',
    'node_modules/semver/**/*',
    'node_modules/tiny-typed-emitter/**/*',
    'node_modules/bufferutil/**/*',
    'node_modules/utf-8-validate/**/*',
    '!**/*.js.map',
    '!**/*.mjs.map',
    '!**/*.d.ts.map',
    '!**/*.mts.map',
    '!**/*.d.ts',
    '!**/*.ts',
    '!**/README.md',
    '!**/LICENSE',
    '!**/LICENSE.md',
    '!**/.npmignore',
    '!**/.eslintrc*',
    '!**/tsconfig.json',
  ],

  asarUnpack: [
    'node_modules/@img/**/*.node',
    'node_modules/@img/**/*.dll',
    'node_modules/@img/**/*.dylib',
    'node_modules/@img/**/*.so',
    'node_modules/better-sqlite3/**/*.node',
    'node_modules/@duckdb/**/*.node',
    'node_modules/@duckdb/**/*.dll',
    'node_modules/@duckdb/**/*.dylib',
    'node_modules/@duckdb/**/*.so',
    'node_modules/bufferutil/**/*.node',
    'node_modules/utf-8-validate/**/*.node',
  ],

  win: {
    icon: winIcon,
    target: [
      {
        target: 'nsis',
        arch: ['x64'],
      },
    ],
    artifactName: `${artifactPattern}-win-\${arch}.\${ext}`,
    // Skip signing without disabling the executable icon and version resources.
    signExecutable: false,
    extraResources: [
      { from: winIcon, to: 'icon.ico' },
      { from: 'resources/icon-fold.ico', to: 'icon-fold.ico' },
      { from: 'resources/tray-icon.ico', to: 'tray-icon.ico' },
      { from: 'resources/tray-icon-fold.ico', to: 'tray-icon-fold.ico' },
      { from: 'resources/tray-icon.png', to: 'tray-icon.png' },
      { from: 'resources/tray-icon-fold.png', to: 'tray-icon-fold.png' },
      { from: '.bundle-resources/mcp', to: 'mcp' },
      { from: 'resources/node/win32-x64', to: 'node' },
      { from: 'resources/node/win32-x64/node_modules/npm', to: 'node/node_modules/npm' },
      { from: 'dist-wsl-agent', to: 'wsl-agent' },
      { from: 'scripts/release/win-update-helper.cjs', to: 'update-helper.cjs' },
      { from: 'assets/skills', to: 'skills' },
    ],
  },

  mac: {
    minimumSystemVersion: '13.5',
    icon: macIcon,
    target: [
      {
        target: 'dmg',
        arch: ['arm64'],
      },
      {
        target: 'zip',
        arch: ['arm64'],
      },
    ],
    artifactName: `${artifactPattern}-mac-\${arch}.\${ext}`,
    identity: 'auto',
    hardenedRuntime: true,
    gatekeeperAssess: true,
    entitlements: 'resources/entitlements.mac.plist',
    entitlementsInherit: 'resources/entitlements.mac.plist',
    extendInfo: {
      LSApplicationCategoryType: 'public.app-category.developer-tools',
      NSScreenCaptureUsageDescription: `${brand.productName} needs screen recording access for GUI automation.`,
      NSAccessibilityUsageDescription: `${brand.productName} needs accessibility access for GUI automation.`,
    },
    extraResources: [
      { from: macIcon, to: 'icon.icns' },
      { from: 'resources/icon-fold.icns', to: 'icon-fold.icns' },
      { from: 'resources/icon-mac.png', to: 'icon-mac.png' },
      { from: 'resources/icon-fold-mac.png', to: 'icon-fold-mac.png' },
      { from: 'resources/dock-icons', to: 'dock-icons' },
      { from: 'resources/tray-iconTemplate.png', to: 'tray-iconTemplate.png' },
      { from: 'resources/tray-iconTemplate@2x.png', to: 'tray-iconTemplate@2x.png' },
      { from: 'resources/tray-icon-foldTemplate.png', to: 'tray-icon-foldTemplate.png' },
      { from: 'resources/tray-icon-foldTemplate@2x.png', to: 'tray-icon-foldTemplate@2x.png' },
      { from: '.bundle-resources/mcp', to: 'mcp' },
      { from: 'resources/node/darwin-${arch}', to: 'node' },
      {
        from: 'resources/node/darwin-${arch}/lib/node_modules/npm',
        to: 'node/lib/node_modules/npm',
      },
      { from: 'resources/python/darwin-${arch}', to: 'python' },
      { from: 'resources/tools/darwin-${arch}', to: 'tools' },
      { from: 'dist-lima-agent', to: 'lima-agent' },
      { from: 'assets/skills', to: 'skills' },
    ],
  },

  linux: {
    icon: 'resources/icon.png',
    target: [
      {
        target: 'AppImage',
        arch: ['x64'],
      },
    ],
    artifactName: `${artifactPattern}-linux-\${arch}.\${ext}`,
    extraResources: [
      { from: 'resources/icon.png', to: 'icon.png' },
      { from: 'resources/icon-fold.png', to: 'icon-fold.png' },
      { from: 'resources/tray-icon.png', to: 'tray-icon.png' },
      { from: 'resources/tray-icon-fold.png', to: 'tray-icon-fold.png' },
      { from: '.bundle-resources/mcp', to: 'mcp' },
      { from: 'resources/node/linux-x64', to: 'node' },
      { from: 'resources/node/linux-x64/lib/node_modules/npm', to: 'node/lib/node_modules/npm' },
      { from: 'resources/python/linux-${arch}', to: 'python' },
      { from: 'assets/skills', to: 'skills' },
    ],
  },

  nsis: {
    installerIcon: winIcon,
    uninstallerIcon: winIcon,
    oneClick: false,
    perMachine: false,
    allowToChangeInstallationDirectory: true,
    include: 'installer.nsh',
    warningsAsErrors: false,
    deleteAppDataOnUninstall: false,
  },

  dmg: {
    icon: macIcon,
    size: '3g',
    window: {
      width: 600,
      height: 440,
    },
    contents: [
      {
        x: 150,
        y: 220,
        name: `${brand.productName}.app`,
      },
      {
        x: 450,
        y: 220,
        type: 'link',
        path: '/Applications',
        name: 'Applications',
      },
    ],
  },

  extraMetadata: {
    name: 'sophron',
    main: 'dist-electron/main/index.js',
  },
};
