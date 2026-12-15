import * as defaultFs from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

function loadRawFs(): typeof defaultFs {
  if (!process.versions.electron) return defaultFs;
  try {
    // original-fs is Electron's unpatched Node fs module. Accessing it through createRequire
    // keeps it external in the bundled main process.
    return createRequire(join(process.cwd(), 'package.json'))('original-fs') as typeof defaultFs;
  } catch {
    return defaultFs;
  }
}

// Electron maps *.asar paths into archives. The updater chunks and stages app.asar as
// ordinary bytes, so every update file operation bypasses that mapping.
export const rawFs = loadRawFs();
export const rawFsPromises = rawFs.promises;
