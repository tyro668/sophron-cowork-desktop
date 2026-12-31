import { app, Menu, Tray } from 'electron';
import * as fs from 'fs';
import { log } from '../utils/logger';
import { appContext } from './context';
import { getRuntimeAppName } from './notifications';
import { createWindow } from './window';
import { getTrayIconPath } from './brand-icons';
import { settingsStore } from '../config/settings-store';
import { configStore } from '../config/config-store';
import en from '../../shared/i18n/locales/en.json';
import zh from '../../shared/i18n/locales/zh.json';

function openMainWindow(): void {
  if (appContext.isQuitting) return;
  const window = appContext.mainWindow;
  if (!window || window.isDestroyed()) {
    createWindow();
    return;
  }
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

let trayMenu: Menu;

export function refreshTrayMenu(locale: string): void {
  const tray = appContext.tray;
  if (!tray || tray.isDestroyed()) return;
  const labels = locale.startsWith('zh') ? zh.tray : en.tray;
  trayMenu = Menu.buildFromTemplate([
    { label: labels.open, click: openMainWindow },
    { label: labels.quit, click: () => app.quit() },
  ]);
  // On macOS setContextMenu consumes the primary click as well as the secondary click.
  if (process.platform !== 'darwin') tray.setContextMenu(trayMenu);
}

export function setupTray() {
  if (appContext.tray) return;

  // macOS tints the monochrome Template image; Windows uses a multi-size ICO.
  const iconPath = getTrayIconPath(configStore.get('logoVariant'));

  // On Windows, fall back to .png if the .ico file has not been created yet
  const resolvedIconPath =
    process.platform === 'win32' && !fs.existsSync(iconPath)
      ? iconPath.replace(/\.ico$/, '.png')
      : iconPath;

  // Gracefully skip the tray if an icon is missing in a dev environment.
  if (!fs.existsSync(resolvedIconPath)) {
    log('[Tray] Icon not found at', resolvedIconPath, '— skipping tray setup');
    return;
  }

  appContext.tray = new Tray(resolvedIconPath);
  appContext.tray.setToolTip(getRuntimeAppName());

  refreshTrayMenu(settingsStore.read('locale') ?? app.getLocale());
  appContext.tray.on('click', openMainWindow);
  if (process.platform === 'darwin') {
    appContext.tray.on('right-click', () => appContext.tray?.popUpContextMenu(trayMenu));
  }
}
