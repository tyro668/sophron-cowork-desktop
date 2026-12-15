import { app, type BrowserWindow } from 'electron';
import { configStore } from '../config/config-store';
import { logWarn } from '../utils/logger';
import { appContext } from './context';

/** Keep the renderer alive until the user quits or installs an update. */
export function hideOnClose(window: BrowserWindow): void {
  window.on('close', (event) => {
    if (appContext.isQuitting) return;
    event.preventDefault();
    window.hide();

    // Never remove the Dock entry if the menu bar icon could not be created.
    const tray = appContext.tray;
    if (app.dock && tray && !tray.isDestroyed() && !configStore.get('keepDockIconOnClose')) {
      app.dock.hide();
    }
  });

  // Reopening from a notification or a second launch also restores the Dock.
  window.on('show', () => {
    if (appContext.isQuitting || !app.dock || app.dock.isVisible()) return;
    void app.dock.show().catch((error) => logWarn('[Window] Cannot show Dock icon:', error));
  });
}
