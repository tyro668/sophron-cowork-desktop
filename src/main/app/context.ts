import type { BrowserWindow, Tray } from 'electron';
import type { UpdateService } from '../update/update-service';

export interface DesktopContext {
  mainWindow: BrowserWindow | null;
  updateService: UpdateService | null;
  isInstallingUpdate: boolean;
  isQuitting: boolean;
  startupUpdateCheckScheduled: boolean;
  tray: Tray | null;
}

export const appContext: DesktopContext = {
  mainWindow: null,
  updateService: null,
  isInstallingUpdate: false,
  isQuitting: false,
  startupUpdateCheckScheduled: false,
  tray: null,
};
