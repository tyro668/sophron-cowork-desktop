import { setImmediate as nextTurn } from 'node:timers/promises';
import { abortAllAiRuns } from '../agent/ai-runs';
import { app, BrowserWindow } from 'electron';
import { closeDatabase } from '../db/database';
import { stopLmbpGateway } from '../config/lmbp-gateway';
import { stopNavServer } from '../nav-server';
import { stopCloudDatasource } from '../features/cloud-datasource/runtime';
import { closeSystemProxyDispatcher } from '../network/system-proxy';
import { remoteManager } from '../remote/remote-manager';
import { shutdownSandbox } from '../sandbox/sandbox-adapter';
import { SandboxSync } from '../sandbox/sandbox-sync';
import { log, logError, closeLogFile } from '../utils/logger';
import { appContext } from './context';
import { backgroundRepairs } from '../automation/script-packages/background-repairs';
import { createWindow } from './window';

export function withTimeout<T>(
  operation: Promise<T>,
  timeoutMs: number,
  label: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${label} timed out after ${timeoutMs}ms`)),
      timeoutMs
    );
  });

  return Promise.race([operation, timeoutPromise]).finally(() => {
    if (timer) {
      clearTimeout(timer);
    }
  }) as Promise<T>;
}

async function cleanupAppResources(): Promise<void> {
  appContext.automationScheduler?.stop();
  stopNavServer();
  backgroundRepairs.stop();
  const aborted = abortAllAiRuns();
  if (aborted > 0) log(`[App] Aborted ${aborted} running AI generation(s)`);
  appContext.skillsManager?.stopStorageMonitoring();
  appContext.tray?.destroy();
  appContext.tray = null;

  // 断开云数据源（本地宝）
  try {
    stopCloudDatasource();
  } catch (error) {
    logError('[App] Error stopping cloud connection:', error);
  }

  // 停止远程控制
  try {
    log('[App] Stopping remote control...');
    await withTimeout(remoteManager.stop(), 5000, 'Remote control shutdown');
    log('[App] Remote control stopped');
  } catch (error) {
    logError('[App] Error stopping remote control:', error);
  }
  await stopLmbpGateway().catch((error) => logError('[LMBP] Shutdown failed:', error));

  // Cleanup all sandbox sessions (sync changes back to host OS first)
  try {
    log('[App] Cleaning up all sandbox sessions...');

    // Cleanup WSL sessions
    await withTimeout(SandboxSync.cleanupAllSessions(), 30000, 'WSL session cleanup');

    // Cleanup Lima sessions
    const { LimaSync } = await import('../sandbox/lima-sync');
    await withTimeout(LimaSync.cleanupAllSessions(), 30000, 'Lima session cleanup');

    log('[App] Sandbox sessions cleanup complete');
  } catch (error) {
    logError('[App] Error cleaning up sandbox sessions:', error);
  }

  // Shutdown sandbox adapter
  try {
    await withTimeout(shutdownSandbox(), 8000, 'Sandbox shutdown');
    log('[App] Sandbox shutdown complete');
  } catch (error) {
    logError('[App] Error shutting down sandbox:', error);
  }

  // Shutdown MCP servers
  try {
    const mcpManager = appContext.sessionManager?.getMCPManager();
    if (mcpManager) {
      log('[App] Shutting down MCP servers...');
      await withTimeout(mcpManager.shutdown(), 5000, 'MCP shutdown');
      log('[App] MCP servers shutdown complete');
    }
  } catch (error) {
    logError('[App] Error shutting down MCP servers:', error);
  }

  // Drain queued memory ingestion so its job state stays consistent —
  // anything still pending after the deadline is replayed on next launch.
  try {
    await withTimeout(appContext.memoryService?.drain() ?? Promise.resolve(), 5000, 'Memory drain');
  } catch (error) {
    logError('[App] Error draining memory ingestion:', error);
  }

  try {
    appContext.dataPipelineStore?.close();
  } catch (error) {
    logError('[App] Error closing DuckDB data store:', error);
  } finally {
    appContext.dataPipelineStore = null;
  }

  try {
    closeDatabase();
  } catch (error) {
    logError('[App] Error closing database:', error);
  } finally {
    appContext.appDatabase = null;
  }

  try {
    await withTimeout(closeSystemProxyDispatcher(), 3000, 'HTTP dispatcher shutdown');
  } catch (error) {
    logError('[App] Error closing HTTP dispatcher:', error);
  }

  closeLogFile();

  // pi-ai doesn't need proxy shutdown
}

export async function prepareForUpdateInstall(): Promise<void> {
  appContext.isInstallingUpdate = true;
  await stopLmbpGateway().catch((error) => logError('[LMBP] Shutdown failed:', error));
  stopNavServer();
  try {
    appContext.dataPipelineStore?.close();
  } catch (error) {
    logError('[Update] Error closing DuckDB data store before install:', error);
  } finally {
    appContext.dataPipelineStore = null;
  }
  try {
    closeDatabase();
  } catch (error) {
    logError('[Update] Error closing database before install:', error);
  } finally {
    appContext.appDatabase = null;
  }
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
      try {
        appContext.dataPipelineStore?.close();
        appContext.dataPipelineStore = null;
      } catch {
        /* best-effort */
      }
      try {
        closeDatabase();
      } catch {
        /* best-effort */
      } finally {
        appContext.appDatabase = null;
      }
      void closeSystemProxyDispatcher().catch(() => {});
      closeLogFile();
      appContext.tray?.destroy();
      appContext.tray = null;
      return;
    }
    event.preventDefault();
    return quitAfterCleanup();
  });
}
