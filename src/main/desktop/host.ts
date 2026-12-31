import { dirname, resolve } from 'node:path';
import electron, { app, BrowserWindow, dialog, session, shell } from 'electron';
import type { CoreHost } from '../core/ports';

// Resolve lazily: launch-library can change the profile before the first DB open.
export const host: CoreHost = {
  runtime: `Electron ${process.versions.electron}`,
  autoInstallSandboxTools: true,
  interactive: true,
  nodeEnv: process.versions.electron ? { ELECTRON_RUN_AS_NODE: '1' } : undefined,
  runtimePaths:
    process.platform === 'darwin' && process.versions.electron
      ? [resolve(dirname(process.execPath), '../Frameworks')]
      : [],
  get userData() {
    return app.getPath('userData');
  },
  get home() {
    return app.getPath('home');
  },
  get resources() {
    return process.resourcesPath;
  },
  get packaged() {
    return app.isPackaged;
  },
  get appRoot() {
    return app.getAppPath();
  },
  get version() {
    return app.getVersion();
  },
  get locale() {
    return app.getLocale();
  },
  get credentials() {
    return electron.safeStorage;
  },
  get systemProxy() {
    if (!app?.isReady?.()) return null;
    const active = session?.defaultSession;
    return active?.resolveProxy ? (url: string) => active.resolveProxy(url) : null;
  },
  openExternal: (url) => shell.openExternal(url),
  confirm(prompt) {
    const parent = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    return parent ? dialog.showMessageBox(parent, prompt) : dialog.showMessageBox(prompt);
  },
};
