import { build } from 'esbuild';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { isBuiltin } from 'node:module';

const { version, engines, dependencies } = JSON.parse(readFileSync('package.json', 'utf8'));
const withCli = process.argv.includes('--cli');
const outdir = 'dist-sophorn';
const runtime = {};
const artifacts = [];
// Remove only managed outputs, never a separate Node installation or user files.
const entries = [
  'cli.mjs',
  'core.mjs',
  'engine.mjs',
  'session-search-worker.js',
  'xlsx-worker.js',
  'package.json',
];
for (const file of entries) rmSync(`${outdir}/${file}`, { force: true });

// Verify the actual bundled graph, not just imports in the entry point. Keep the
// Node install independent of the desktop postinstall, UI and native Electron ABI.
async function compile(part, options) {
  const { metafile, outputFiles } = await build({
    write: false,
    bundle: true,
    platform: 'node',
    target: 'node22',
    packages: 'external',
    tsconfig: 'tsconfig.core.json',
    outdir,
    metafile: true,
    define: { __SOPHORN_VERSION__: JSON.stringify(version) },
    ...options,
  });
  for (const source of Object.keys(metafile.inputs)) {
    if (
      /^src\/(renderer|preload|main\/(app|desktop|update|features))\//.test(source) ||
      (part === 'cli' ? /^src\/main\/(?!cli\/)/ : /^src\/main\/cli\//).test(source)
    ) {
      throw new Error(`Forbidden dependency in Sophorn ${part}: ${source}`);
    }
  }
  for (const [source, entry] of Object.entries(metafile.outputs)) {
    for (const { path, external } of entry.imports) {
      if (!external || isBuiltin(path) || path === './core.mjs') continue;
      const name = path
        .split('/')
        .slice(0, path.startsWith('@') ? 2 : 1)
        .join('/');
      if (/^(?:@electron\/|(?:electron|react)(?:$|-))/.test(name) || !dependencies[name]) {
        throw new Error(`Unexpected ${part} dependency in ${source}: ${path}`);
      }
      runtime[name] = dependencies[name];
    }
  }
  artifacts.push(...outputFiles);
}

await compile('core', {
  format: 'esm',
  entryPoints: { core: 'src/main/headless/index.ts', engine: 'src/main/headless/stdio.ts' },
  outExtension: { '.js': '.mjs' },
  banner: {
    js: "import {createRequire as __sophornRequire} from 'node:module'; const require = __sophornRequire(import.meta.url), __dirname = import.meta.dirname, __filename = import.meta.filename;",
  },
  plugins: [
    {
      name: 'core-api',
      setup(builder) {
        builder.onResolve({ filter: /^\.\/index$/ }, (args) =>
          args.importer.endsWith('stdio.ts') ? { path: './core.mjs', external: true } : undefined
        );
      },
    },
  ],
});
await compile('workers', {
  format: 'cjs',
  entryPoints: {
    'session-search-worker': 'src/main/session/session-search-worker.ts',
    'xlsx-worker': 'src/main/data/xlsx-worker.ts',
  },
});
if (withCli)
  await compile('cli', {
    format: 'esm',
    entryPoints: { cli: 'src/main/cli/index.ts' },
    outExtension: { '.js': '.mjs' },
  });
mkdirSync(outdir, { recursive: true });
for (const { path, contents } of artifacts)
  writeFileSync(path, contents, { mode: path.endsWith('cli.mjs') ? 0o755 : 0o644 });
writeFileSync(
  `${outdir}/package.json`,
  JSON.stringify(
    {
      name: 'sophorn-core',
      version,
      private: true,
      engines,
      main: './core.mjs',
      bin: withCli ? { sophorn: './cli.mjs' } : undefined,
      dependencies: Object.fromEntries(Object.entries(runtime).sort()),
    },
    null,
    2
  ) + '\n'
);
