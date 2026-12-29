import { parentPort, workerData } from 'node:worker_threads';
import { DatabaseSync } from 'node:sqlite';
import { searchSessionsInDatabase } from './session-search';

// The writer belongs to Electron and stays on its own thread. No second
// application bootstrap, migrations or writable handles here.
const { file, query, limit } = workerData;
const reader = new DatabaseSync(file, { readOnly: true });
try {
  reader.exec('PRAGMA busy_timeout=3000; BEGIN');
  const results = searchSessionsInDatabase(reader, query, limit);
  reader.exec('COMMIT');
  parentPort!.postMessage(results);
} finally {
  reader.close();
}
