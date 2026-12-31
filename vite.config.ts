import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import electron from 'vite-plugin-electron';
import { resolve } from 'path';
import { builtinModules } from 'module';
import { piSdkResolve } from './scripts/pi-sdk-resolve';

// Node built-in modules must be external for Electron main process
const nodeBuiltins = builtinModules.flatMap((m) => [m, `node:${m}`]);
const ignoredWatchPaths = [
  '**/release/**',
  '**/dist/**',
  '**/dist-electron/**',
  '**/dist-wsl-agent/**',
  '**/dist-lima-agent/**',
  '**/dist-mcp/**',
];

export default defineConfig({
  plugins: [
    react(),
    electron([
      {
        entry: {
          index: 'src/main/index.ts',
          'session-search-worker': 'src/main/session/session-search-worker.ts',
          'xlsx-worker': 'src/main/data/xlsx-worker.ts',
        },
        onstart(args) {
          args.startup(['.', '--remote-debugging-port=9223']);
        },
        vite: {
          resolve: {
            ...piSdkResolve,
            alias: { '#sophorn-host': resolve(import.meta.dirname, 'src/main/desktop/host.ts') },
          },
          build: {
            outDir: 'dist-electron/main',
            emptyOutDir: true,
            rolldownOptions: {
              external: [
                ...nodeBuiltins,
                'node:sqlite',
                'better-sqlite3',
                'libsodium',
                'libsodium-wrappers',
                // Photon loads its WASM from the directory containing its CommonJS entry.
                '@silvia-odwyer/photon-node',
                '@duckdb/node-api',
                '@duckdb/node-bindings',
                '@duckdb/node-bindings-darwin-arm64',
                '@duckdb/node-bindings-darwin-x64',
                '@duckdb/node-bindings-linux-arm64',
                '@duckdb/node-bindings-linux-arm64-musl',
                '@duckdb/node-bindings-linux-x64',
                '@duckdb/node-bindings-linux-x64-musl',
                '@duckdb/node-bindings-win32-arm64',
                '@duckdb/node-bindings-win32-x64',
                'bufferutil',
                'utf-8-validate',
                'electron',
                // Externalize large CJS-compatible main-process dependencies
                // NOTE: ESM-only packages (@earendil-works/pi-coding-agent, pi-ai, electron-store, uuid)
                // must stay bundled — CJS require() can't load them
                '@anthropic-ai/sdk',
                '@larksuiteoapi/node-sdk',
                'openai',
                '@modelcontextprotocol/sdk',
                'electron-updater',
                'chokidar',
                'archiver',
                'ngrok',
                'ws',
                'glob',
                'dotenv',
              ],
              output: {
                // pi-ai 1.5 modules import each other in a cycle (compat <-> coding-agent
                // radius/config). Split into separate chunks, the cycle runs top-level code
                // before the other chunk's exports exist ("normalizeRadiusGatewayUrl is not a
                // function" at startup). Keep every @earendil-works module in one chunk.
                codeSplitting: {
                  groups: [{ name: 'pi', test: /node_modules[\\/]@earendil-works[\\/]/ }],
                },
              },
            },
          },
        },
      },
      {
        entry: 'src/preload/index.ts',
        onstart(args) {
          args.reload();
        },
        vite: {
          build: {
            outDir: 'dist-electron/preload',
            emptyOutDir: true,
            rolldownOptions: {
              external: ['electron'],
            },
          },
        },
      },
    ]),
  ],
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
      '@main': resolve(__dirname, 'src/main'),
      '@renderer': resolve(__dirname, 'src/renderer'),
    },
  },
  server: {
    watch: {
      ignored: ignoredWatchPaths,
    },
  },
  build: {
    sourcemap: process.env.NODE_ENV !== 'production',
    outDir: 'dist',
    emptyOutDir: true,
  },
});
