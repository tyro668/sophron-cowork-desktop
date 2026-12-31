import { chmodSync, lstatSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { CORE_PROFILE_MARKER as marker } from '../core/profile-marker';
import { profile } from './host';

/** Only use a dedicated, private local profile. Never open/migrate an arbitrary desktop DB. */
export function claimProfile(): () => void {
  mkdirSync(profile, { recursive: true, mode: 0o700 });
  const stat = lstatSync(profile);
  if (!stat.isDirectory() || (process.getuid && stat.uid !== process.getuid())) {
    throw new Error('SOPHORN_HOME must be a directory owned by the current user');
  }
  const entries = readdirSync(profile);
  const dir = join(profile, marker);
  if (!entries.length) {
    try {
      mkdirSync(dir, { mode: 0o700 });
    } catch (error) {
      // A concurrent first launch may have created the marker since readdir.
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
  if ((entries.length && !entries.includes(marker)) || !lstatSync(dir).isDirectory()) {
    throw new Error('SOPHORN_HOME must be empty or a Sophorn Core profile');
  }
  if (process.platform !== 'win32' && stat.mode & 0o077) chmodSync(profile, 0o700);

  // Keep the file; only the OS-backed SQLite transaction denotes ownership.
  // It survives neither a crash nor a power loss, and no PID guessing/unlink race is needed.
  const file = join(dir, 'writer.sqlite');
  if (readdirSync(dir).includes('writer.sqlite') && !lstatSync(file).isFile()) {
    throw new Error('Invalid Core profile lock file');
  }
  const db = new Database(file, { timeout: 0 });
  try {
    // Only reserve the writer slot on this dedicated file. EXCLUSIVE also
    // needs competing readers to leave; two simultaneous opens can both fail
    // that upgrade with timeout 0. We never modify or commit the lock file.
    db.exec('BEGIN IMMEDIATE');
  } catch (error) {
    db.close();
    if (error instanceof Database.SqliteError && error.code === 'SQLITE_BUSY') {
      throw new Error('Profile locked: another Core process is using this profile', {
        cause: error,
      });
    }
    throw error;
  }
  return () => {
    db.close();
  };
}
