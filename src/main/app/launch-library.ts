import { app } from 'electron';
import { initializeLibraries } from '../migration/libraries';

// Keep the single-instance lock in the original userData directory across switches.
// This module must run before imports that cache credentials or profile-relative paths.
export const hasSingleInstanceLock =
  !!process.env.VITE_DEV_SERVER_URL || app.requestSingleInstanceLock();

if (hasSingleInstanceLock) {
  const base = app.getPath('userData');
  const libraries = initializeLibraries(base);
  if (libraries.path !== base) {
    app.setPath('userData', libraries.path);
    app.setPath('sessionData', libraries.path);
  }
}
