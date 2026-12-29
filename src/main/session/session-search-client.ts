import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import type { SessionSearchMatch } from '../../shared/contracts';
import type { DatabaseInstance } from '../db/database';
import { searchSessionsInDatabase } from './session-search';

/** At most one scan per session manager. Superseded typing must not build
 * an unbounded queue of stale workers or hold read transactions open. */
export class SessionSearch {
  private active?: Worker;
  private stopping?: Promise<number>;
  private revision = 0;
  async find(db: DatabaseInstance, query: string, limit?: number): Promise<SessionSearchMatch[]> {
    const revision = ++this.revision;
    const previous = this.active;
    this.active = undefined;
    if (previous) this.stopping = previous.terminate();
    if (this.stopping) {
      await this.stopping;
      if (revision !== this.revision) return [];
      this.stopping = undefined;
    }
    if (!query.trim()) return [];
    if (db.raw.memory) return searchSessionsInDatabase(db, query, limit);
    const worker = new Worker(join(__dirname, 'session-search-worker.js'), {
      workerData: { file: db.raw.name, query, limit },
    });
    this.active = worker;
    try {
      return await new Promise<SessionSearchMatch[]>((resolve, reject) => {
        worker.once('message', (rows) => resolve(revision === this.revision ? rows : []));
        worker.once('error', (cause) => (revision === this.revision ? reject(cause) : resolve([])));
        worker.once('exit', (code) => {
          if (this.active !== worker) resolve([]);
          else reject(new Error(`Search worker exited without a result (${code})`));
        });
      });
    } finally {
      if (this.active === worker) this.active = undefined;
    }
  }
}
