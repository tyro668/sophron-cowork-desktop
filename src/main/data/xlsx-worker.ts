import { writeFileSync } from 'node:fs';
import { parentPort, workerData } from 'node:worker_threads';
import { createWorkbook } from './xlsx-table';

const { columns, types, target } = workerData;
const workbook = createWorkbook(columns, types);
parentPort!.on('message', (rows: unknown[][] | null) => {
  if (rows === null) {
    writeFileSync(target, workbook.finish(), { flag: 'wx', mode: 0o600 });
    parentPort!.postMessage('written');
    parentPort!.close();
  } else {
    workbook.append(rows);
    parentPort!.postMessage('ready');
  }
});
