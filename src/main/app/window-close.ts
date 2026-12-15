import type { BrowserWindow } from 'electron';
import { appContext } from './context';

/** The window's close button hides it to the tray or Dock; quitting from the menu, tray, Dock or updater lets it close. */
export function hideOnClose(window: BrowserWindow): void {
  window.on('close', (event) => {
    if (appContext.isQuitting) return;
    event.preventDefault();
    window.hide();
  });
}
