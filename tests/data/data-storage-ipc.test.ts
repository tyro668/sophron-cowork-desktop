import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { ipcMain, shell } from 'electron';
import { registerDataStorageIpc } from '../../src/main/data/ipc/data-storage-ipc';
import type { DataPipelineStore } from '../../src/main/data/data-pipeline-store';
import { createDataApi } from '../../src/preload/api/data';

vi.mock('electron', () => ({
  ipcMain: { handle: vi.fn() },
  ipcRenderer: {
    invoke: async (channel: string) => {
      const handler = vi.mocked(ipcMain.handle).mock.calls.find(([key]) => key === channel)?.[1];
      if (!handler) throw new Error('Missing storage handler');
      return handler({} as Electron.IpcMainInvokeEvent);
    },
  },
  shell: { showItemInFolder: vi.fn(), openPath: vi.fn(async () => '') },
}));

let root: string;
let dbPath: string;
const api = createDataApi();

beforeEach(() => {
  vi.clearAllMocks();
  root = mkdtempSync(join(tmpdir(), 'settings-duckdb-'));
  dbPath = join(root, 'libraries', 'current', 'data', 'workspace.duckdb');
  mkdirSync(dirname(dbPath), { recursive: true });
  registerDataStorageIpc({ requireDataPipelineStore: () => ({ dbPath }) as DataPipelineStore });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

it('reveals the active database without opening the database itself', async () => {
  writeFileSync(dbPath, 'test');
  expect(await api.getDuckDbPath()).toBe(dbPath);
  expect(await api.showDuckDbInFolder()).toBe(true);
  expect(shell.showItemInFolder).toHaveBeenCalledWith(dbPath);
  expect(shell.openPath).not.toHaveBeenCalled();
});

it('opens only the active directory for a metadata-only library and never creates a database', async () => {
  writeFileSync(join(root, 'workspace.duckdb'), 'other library');
  expect(await api.getDuckDbPath()).toBe(dbPath);
  expect(await api.showDuckDbInFolder()).toBe(true);
  expect(shell.showItemInFolder).not.toHaveBeenCalled();
  expect(shell.openPath).toHaveBeenCalledWith(dirname(dbPath));
  expect(existsSync(dbPath)).toBe(false);
  vi.mocked(shell.openPath).mockResolvedValueOnce('Folder unavailable');
  expect(await api.showDuckDbInFolder()).toBe(false);
});
