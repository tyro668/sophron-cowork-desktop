import { setImmediate as nextTurn } from 'node:timers/promises';
import { app, BrowserWindow } from 'electron';
import { stopNavServer } from '../nav-server';
import { appContext } from './context';
import { createWindow } from './window';
import { log, logError } from '../utils/logger';
import { stopCore, stopForInstall, stopForDevRestart, withTimeout } from '../core/stop';
export { withTimeout };

async function cleanupAppResources(): Promise<void> {
  stopNavServer();
  appContext.tray?.destroy();
  appContext.tray = null;
  await stopCore();
}

export async function prepareForUpdateInstall(): Promise<void> {
  appContext.isInstallingUpdate = true;
  stopNavServer();
  await stopForInstall();
}

export function registerAppLifecycle(): void {
  // Second-instance focus (single-instance lock is acquired in index.ts;
  // skipped in dev mode so vite-plugin-electron can restart freely)
  if (!process.env.VITE_DEV_SERVER_URL) {
    app.on('second-instance', () => {
      const existingWindow =
        appContext.mainWindow && !appContext.mainWindow.isDestroyed()
          ? appContext.mainWindow
          : BrowserWindow.getAllWindows().find((window) => !window.isDestroyed());

      if (!existingWindow) {
        log('[App] No existing window found, creating new one');
        createWindow();
        return;
      }

      if (!appContext.mainWindow || appContext.mainWindow.isDestroyed()) {
        appContext.mainWindow = existingWindow;
      }
      if (existingWindow.isMinimized()) {
        existingWindow.restore();
      }
      existingWindow.show();
      existingWindow.focus();
      log('[App] Blocked second instance and focused existing window');
    });
  }

  let pendingQuit: Promise<void> | undefined;
  let readyToQuit = false;

  function quitAfterCleanup(): Promise<void> {
    pendingQuit ??= Promise.resolve()
      .then(cleanupAppResources)
      .catch((error) => logError('[App] Quit cleanup failed:', error))
      .then(async () => {
        // Electron can drain microtasks inside native before-quit. Re-entering quit there
        // lets the cancelled outer quit overwrite the inner one, leaving a windowless process.
        await nextTurn();
        readyToQuit = true;
        app.quit();
      });
    return pendingQuit;
  }

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' || process.env.VITE_DEV_SERVER_URL) {
      return quitAfterCleanup();
    }
  });

  // Handle SIGTERM/SIGINT (e.g. pkill) — route through app.quit() for clean shutdown
  for (const sig of ['SIGTERM', 'SIGINT'] as const) {
    process.on(sig, () => app.quit());
  }

  // Handle app quit - before-quit (for macOS Cmd+Q and other quit methods)
  app.on('before-quit', (event) => {
    if (readyToQuit || appContext.isInstallingUpdate || appContext.updateService?.isInstalling()) {
      appContext.isQuitting = true;
      return;
    }
    if (process.env.VITE_DEV_SERVER_URL && !pendingQuit) {
      appContext.isQuitting = true;
      stopNavServer();
      stopForDevRestart();
      appContext.tray?.destroy();
      appContext.tray = null;
      return;
    }
    event.preventDefault();
    return quitAfterCleanup();
  });
}
