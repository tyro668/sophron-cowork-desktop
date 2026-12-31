import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import type { CoreHost } from '../core/ports';

function unsupported(): never {
  throw new Error('This operation needs an interactive desktop');
}

/** Never guess the Electron profile or attempt to unlock its credential store. */
export const profile = resolve(process.env.SOPHORN_HOME || join(homedir(), '.sophorn'));
export const host: CoreHost = {
  runtime: `Node ${process.versions.node}`,
  autoInstallSandboxTools: false,
  interactive: false,
  runtimePaths: [],
  userData: profile,
  home: homedir(),
  appRoot: resolve(__dirname, '..'),
  packaged: false,
  resources: undefined,
  locale: Intl.DateTimeFormat().resolvedOptions().locale,
  version: __SOPHORN_VERSION__,
  credentials: {
    isEncryptionAvailable: () => false,
    getSelectedStorageBackend: () => 'unavailable',
    encryptString: unsupported,
    decryptString: unsupported,
  },
  systemProxy: null,
  openExternal: unsupported,
  async confirm({ cancelId }) {
    if (cancelId === undefined) return unsupported();
    return { response: cancelId };
  },
};

declare const __SOPHORN_VERSION__: string;
