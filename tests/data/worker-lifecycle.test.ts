import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it, expect, vi } from 'vitest';
import { writeTableFile } from '../../src/main/data/store/services/table-file-writer';
import { SessionSearch } from '../../src/main/session/session-search-client';
import type { DatabaseInstance } from '../../src/main/db/database';
const workers: FakeWorker[] = [];
class FakeWorker extends EventEmitter {
  constructor() {
    super();
    workers.push(this);
  }
  postMessage() {
    queueMicrotask(() => this.emit('exit', 0));
  }
  terminate() {
    return new Promise<number>((resolve) =>
      setImmediate(() => {
        this.emit('exit', 1);
        resolve(1);
      })
    );
  }
}
vi.mock('node:worker_threads', () => ({
  get Worker() {
    return FakeWorker;
  },
}));
it('rejects an unacknowledged spreadsheet export even on a clean worker exit', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'excel-'));
  try {
    const dest = join(dir, 'a.xlsx');
    writeFileSync(dest, 'original');
    async function* rows() {
      yield [['x']];
    }
    await expect(
      writeTableFile(dest, 'xlsx', { columns: ['code'], types: ['VARCHAR'], batches: rows() })
    ).rejects.toThrow(/exited/);
    expect(readFileSync(dest, 'utf8')).toBe('original');
    expect(readdirSync(dir)).toEqual(['a.xlsx']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
it('coalesces keystrokes during shutdown, ignoring late replies', async () => {
  workers.length = 0;
  const service = new SessionSearch();
  const db = { raw: { memory: false, name: 'test' } } as DatabaseInstance;
  const first = service.find(db, 'one');
  const second = service.find(db, 'two');
  const latest = service.find(db, 'three');
  expect(workers).toHaveLength(1);
  workers[0].emit('message', [{ sessionId: 'late' }]);
  await new Promise((resolve) => setImmediate(resolve));
  expect(workers).toHaveLength(2);
  workers[1].emit('message', [{ sessionId: 'current' }]);
  expect(await Promise.all([first, second, latest])).toEqual([[], [], [{ sessionId: 'current' }]]);
});
