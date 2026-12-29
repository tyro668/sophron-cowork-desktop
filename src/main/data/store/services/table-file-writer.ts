import { randomUUID } from 'node:crypto';
import { open, rename, rm } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { Worker } from 'node:worker_threads';
import { csvCell } from '../input-source';

export interface TableStream {
  columns: string[];
  types: string[];
  batches: AsyncIterable<unknown[][]>;
}

async function writeCSV(target: string, { columns, batches }: TableStream) {
  const file = await open(target, 'wx', 0o600);
  try {
    await file.writeFile(columns.map(csvCell).join(',') + '\n');
    for await (const batch of batches) {
      await file.writeFile(batch.map((row) => row.map(csvCell).join(',')).join('\n') + '\n');
    }
  } finally {
    await file.close();
  }
}

async function writeExcel(target: string, { columns, types, batches }: TableStream) {
  const worker = new Worker(join(__dirname, 'xlsx-worker.js'), {
    workerData: { target, columns, types },
  });
  // One in-flight batch; an early exit must release the workspace lock
  // even when no 'error' arrives, or DuckDB is between batches.
  let pending: { resolve: () => void; reject: (err: Error) => void } | undefined;
  let failure: Error | undefined;
  function fail(cause: unknown) {
    failure ??= cause instanceof Error ? cause : new Error(String(cause));
    pending?.reject(failure);
    pending = undefined;
  }
  worker.on('error', fail);
  worker.on('exit', (code) =>
    fail(new Error(`Spreadsheet writer exited before acknowledging output (${code})`))
  );
  worker.on('message', () => {
    pending?.resolve();
    pending = undefined;
  });
  function send(batch: unknown[][] | null) {
    if (failure) throw failure;
    return new Promise<void>((resolve, reject) => {
      pending = { resolve, reject };
      worker.postMessage(batch);
    });
  }
  try {
    for await (const batch of batches) await send(batch);
    await send(null);
  } finally {
    await worker.terminate();
  }
}

/** Never truncate a user's existing file on a cancelled or failed export. */
export async function writeTableFile(
  destination: string,
  format: 'csv' | 'xlsx',
  stream: TableStream
) {
  const temporary = join(dirname(destination), `.${randomUUID()}.part`);
  try {
    if (format === 'csv') await writeCSV(temporary, stream);
    else await writeExcel(temporary, stream);
    await rename(temporary, destination);
  } finally {
    await rm(temporary, { force: true });
  }
}
