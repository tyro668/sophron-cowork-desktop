import { coreContext } from '../core/context';
import {
  isMigrationPaused,
  isSwitchingLibraries,
  finishLibraryStartup,
} from '../migration/libraries';
import { app, BrowserWindow, dialog, nativeTheme } from 'electron';
import * as fs from 'fs';
import { randomBytes } from 'node:crypto';
import { join } from 'path';
import { applyRuntimeLogo } from './brand-icons';
import { configStore } from '../config/config-store';
import { startLmbpGateway } from '../config/lmbp-gateway';
import { LmbpStorage } from '../config/lmbp-storage';
import { createSecretCipher } from '../config/settings-encryption';
import { openDatabase } from '../db/database';
import { registerAllIpc } from '../features';
import { startNavServer } from '../nav-server';
import { UpdateService } from '../update/update-service';
import { log, logWarn, logError } from '../utils/logger';
import { appContext } from './context';
import { routeEvent } from '../core/events';
import { hasActiveAiRuns } from '../agent/ai-runs';
import { prepareForUpdateInstall } from './lifecycle';
import { buildMacMenu, setupDockMenu } from './menu';
import { getRuntimeAppName } from './notifications';
import { DARK_BG, LIGHT_BG, getSavedThemePreference } from './theme';
import { setupTray } from './tray';
import { createWindow } from './window';
import { startCore } from '../core/start';
import { attachDesktopOutputs } from '../desktop/outputs';

export async function bootstrap(): Promise<void> {
  if (process.platform === 'win32') {
    app.setAppUserModelId('com.sophron.app');
  }
  // Smoke test mode: verify the app can start, then exit cleanly
  if (process.argv.includes('--smoke-test')) {
    log('[SmokeTest] App launched successfully in smoke test mode');
    log('[SmokeTest] Platform:', process.platform, 'Arch:', process.arch);
    log('[SmokeTest] Electron:', process.versions.electron, 'Node:', process.versions.node);
    try {
      // Verify critical native modules load
      await import('better-sqlite3');
      log('[SmokeTest] better-sqlite3: OK');
    } catch (e) {
      log('[SmokeTest] FAIL: better-sqlite3 failed to load:', e);
      return app.exit(1);
    }
    try {
      await import('@duckdb/node-api');
      log('[SmokeTest] @duckdb/node-api: OK');
    } catch (e) {
      log('[SmokeTest] FAIL: @duckdb/node-api failed to load:', e);
      return app.exit(1);
    }
    const gatewayDir = fs.mkdtempSync(join(app.getPath('temp'), 'sophron-lmbp-smoke-'));
    try {
      const smokeDb = openDatabase(join(gatewayDir, 'cowork.db'));
      try {
        const storage = new LmbpStorage(
          smokeDb.raw,
          createSecretCipher(randomBytes(32)),
          gatewayDir
        );
        const gateway = await startLmbpGateway(storage);
        await gateway.close();
      } finally {
        smokeDb.close();
      }
      log('[SmokeTest] LMBP gateway: OK');
    } catch (error) {
      log('[SmokeTest] FAIL: LMBP gateway failed to start:', error);
      process.exitCode = 1;
    } finally {
      fs.rmSync(gatewayDir, { recursive: true, force: true });
    }
    if (process.exitCode) return app.exit(1);
    log('[SmokeTest] PASSED');
    return app.exit(0);
  }

  attachDesktopOutputs();
  await startCore({ paused: isMigrationPaused, switchingLibraries: isSwitchingLibraries() });
  registerAllIpc();
  applyRuntimeLogo({
    logoVariant: configStore.get('logoVariant'),
    accentTheme: configStore.get('accentTheme'),
  });

  appContext.updateService = new UpdateService({
    getWindow: () => appContext.mainWindow,
    isBusy: () =>
      Boolean(
        hasActiveAiRuns() ||
        coreContext.sessionManager?.hasPendingPrompts() ||
        coreContext.automationStore
          ?.list()
          .automations.some((item) => item.status === 'running' || item.lockedRunId)
      ),
    beforeInstall: prepareForUpdateInstall,
    log,
    warn: logWarn,
    error: logError,
  });
  appContext.updateService.initialize();
  // macOS: application menu, dock menu, tray icon
  buildMacMenu();
  setupTray();

  // Show window after core managers are ready so first-load actions can be handled.
  createWindow();

  // macOS: dock menu
  setupDockMenu();

  // macOS: send initial system theme to renderer
  if (appContext.mainWindow && !appContext.mainWindow.isDestroyed()) {
    appContext.mainWindow.webContents.on('did-finish-load', () => {
      routeEvent({
        type: 'native-theme.changed',
        payload: { shouldUseDarkColors: nativeTheme.shouldUseDarkColors },
      });
    });
  }

  // Listen for system theme changes
  nativeTheme.on('updated', () => {
    routeEvent({
      type: 'native-theme.changed',
      payload: { shouldUseDarkColors: nativeTheme.shouldUseDarkColors },
    });
    if (
      getSavedThemePreference() === 'system' &&
      appContext.mainWindow &&
      !appContext.mainWindow.isDestroyed()
    ) {
      appContext.mainWindow.setBackgroundColor(
        nativeTheme.shouldUseDarkColors ? DARK_BG : LIGHT_BG
      );
    }
  });

  startNavServer(() => appContext.mainWindow);

  finishLibraryStartup(true);
  app.on('activate', () => {
    const existingWindow =
      appContext.mainWindow && !appContext.mainWindow.isDestroyed()
        ? appContext.mainWindow
        : BrowserWindow.getAllWindows().find((window) => !window.isDestroyed());
    if (!existingWindow) {
      createWindow();
      return;
    }
    appContext.mainWindow = existingWindow;
    if (existingWindow.isMinimized()) existingWindow.restore();
    existingWindow.show();
    existingWindow.focus();
  });
}

export function handleBootstrapFailure(error: unknown) {
  logError('[App] Startup failed:', error);
  try {
    finishLibraryStartup(false);
  } catch (recoveryError) {
    logError('[App] Library rollback failed:', recoveryError);
  }
  const message = error instanceof Error ? error.message : 'Unknown startup error';
  dialog.showErrorBox(`${getRuntimeAppName()} 启动失败`, `${message}\n\n请查看日志获取更多信息。`);
  app.quit();
}
