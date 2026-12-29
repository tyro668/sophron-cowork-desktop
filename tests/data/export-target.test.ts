import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { registerRawTablesIpc } from '../../src/main/data/ipc/raw-tables-ipc';
import type { DataIpcContext } from '../../src/main/data/ipc/types';
import { writeTableFile } from '../../src/main/data/store/services/table-file-writer';
const { save, handlers } = vi.hoisted(() => ({
  save: vi.fn(),
  handlers: new Map<string, (event: unknown, payload: unknown) => Promise<unknown>>(),
}));
vi.mock('../../src/main/ipc-handle', () => ({
  handleIpc: (channel: string, fn: (e: unknown, p: unknown) => Promise<unknown>) =>
    handlers.set(channel, fn),
}));
vi.mock('electron', () => ({ dialog: { showSaveDialog: save } }));
vi.mock('../../src/main/app/context', () => ({ appContext: { mainWindow: {} } }));
vi.mock('../../src/main/agent/ai-runs', () => ({}));

it('does not read or serialize rows when a save is cancelled', async () => {
  const db = {
    getExportFileName: vi.fn(async () => 'out.csv'),
    buildTableExport: vi.fn(),
    exportTableToFile: vi.fn(),
  };
  registerRawTablesIpc({
    requireDataPipelineStore: () => db,
    logError: vi.fn(),
  } as unknown as DataIpcContext);
  const payload = { id: 'abc', tableKind: 'raw', format: 'csv' };
  const handler = handlers.get('data.exportTable')!;
  save.mockResolvedValueOnce({ canceled: true });
  expect(await handler(null, payload)).toEqual({ success: false, error: 'cancelled' });
  expect(db.getExportFileName).toHaveBeenCalledOnce();
  expect(db.buildTableExport).not.toHaveBeenCalled();
  expect(db.exportTableToFile).not.toHaveBeenCalled();
  save.mockResolvedValueOnce({ canceled: false, filePath: 'chosen.csv' });
  expect(await handler(null, payload)).toEqual({ success: true, path: 'chosen.csv' });
  expect(db.exportTableToFile).toHaveBeenCalledWith(payload, 'chosen.csv');
});

it('streams escaped fields, preserving the chosen file and cleaning up on mid-stream failure', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'output-'));
  const dest = join(dir, 'out.csv');
  try {
    writeFileSync(dest, 'previous');
    async function* rows(fail = false) {
      yield [['a,b', 'x"y']];
      if (fail) throw Error('broken batch');
      yield [['end', null]];
    }
    const schema = { columns: ['name', 'value'], types: ['VARCHAR', 'VARCHAR'] };
    await expect(writeTableFile(dest, 'csv', { ...schema, batches: rows(true) })).rejects.toThrow(
      'broken batch'
    );
    expect(readFileSync(dest, 'utf8')).toBe('previous');
    expect(readdirSync(dir)).toEqual(['out.csv']);
    await writeTableFile(dest, 'csv', { ...schema, batches: rows() });
    expect(readFileSync(dest, 'utf8')).toBe('name,value\n"a,b","x""y"\nend,\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
