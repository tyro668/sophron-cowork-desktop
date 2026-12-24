import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { registerLogsIpc } from '../src/main/features/logs/ipc';

const fx = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
  dir: '',
  files: [] as { name: string; path: string; size: number }[],
  openPath: vi.fn(),
  save: vi.fn(),
  set: vi.fn(),
  toggle: vi.fn(),
}));
vi.mock('electron', () => ({
  app: { getVersion: () => 'test' },
  dialog: { showSaveDialog: fx.save },
  shell: { openPath: fx.openPath },
}));
vi.mock('../src/main/ipc-handle', () => ({
  handleIpc: (key: string, fn: (...args: unknown[]) => unknown) => fx.handlers.set(key, fn),
}));
vi.mock('../src/main/app/context', () => ({ appContext: {} }));
vi.mock('../src/main/app/notifications', () => ({ getRuntimeAppName: () => 'test' }));
vi.mock('../src/main/config/config-store', () => ({ configStore: { get: vi.fn(), set: fx.set } }));
vi.mock('../src/main/sandbox/sandbox-adapter', () => ({ getSandboxAdapter: () => ({}) }));
vi.mock('../src/main/utils/diagnostics-summary', () => ({ buildDiagnosticsSummary: () => ({}) }));
vi.mock('../src/main/utils/logger', () => ({
  getAllLogFiles: () => fx.files,
  getLogsDirectory: () => fx.dir,
  log: vi.fn(),
  logError: vi.fn(),
  logWarn: vi.fn(),
  closeLogFile: vi.fn(),
  setDevLogsEnabled: fx.toggle,
  isDevLogsEnabled: () => false,
}));
const invoke = (id: string, ...args: unknown[]) => fx.handlers.get('logs.' + id)!(null, ...args);
beforeEach(() => {
  vi.clearAllMocks();
  fx.dir = mkdtempSync(path.join(tmpdir(), 'jiusi-logs-'));
  fx.files = [];
  registerLogsIpc();
});
afterEach(() => {
  rmSync(fx.dir, { recursive: true, force: true });
});
describe('log action outcomes', () => {
  it('rejects a resolved OS error string from openPath', async () => {
    fx.openPath.mockResolvedValueOnce('No handler');
    expect(await invoke('open')).toMatchObject({ success: false, error: 'No handler' });
    expect(fx.openPath).toHaveBeenCalledWith(fx.dir);
  });
  it('accepts the empty success result and surfaces a rejection', async () => {
    fx.openPath.mockResolvedValueOnce('').mockRejectedValueOnce(Error('Denied'));
    expect(await invoke('open')).toEqual({ success: true });
    expect(await invoke('open')).toMatchObject({ success: false, error: 'Denied' });
  });
  it.each([0, 1, 2])('counts only successful removals with %i locked entries', async (n) => {
    for (let i = 0; i < 2; i++) {
      const name = `test-${i}.log`,
        p = path.join(fx.dir, name);
      fx.files.push({ name, path: p, size: 1 });
      if (i < n) mkdirSync(p);
      else writeFileSync(p, '1');
    }
    const outcome = await invoke('clear');
    expect(fx.files.filter((f) => existsSync(f.path))).toHaveLength(n);
    expect(outcome).toMatchObject({ success: n === 0, deletedCount: 2 - n });
    if (n) expect(outcome).toMatchObject({ failedCount: n });
  });
  it('distinguishes cancelled export from write failure', async () => {
    fx.save.mockResolvedValueOnce({ canceled: true });
    expect(await invoke('export')).toEqual({ success: false, canceled: true });
  });
  it('does not change runtime logging on persistence failure', async () => {
    fx.set.mockImplementationOnce(() => {
      throw Error('read-only');
    });
    expect(await invoke('setEnabled', true)).toEqual({ success: false, error: 'read-only' });
    expect(fx.toggle).not.toHaveBeenCalled();
  });
  it.each([true, false])('persists then applies enabled=%s', async (v) => {
    expect(await invoke('setEnabled', v)).toEqual({ success: true, enabled: v });
    expect(fx.set).toHaveBeenCalledWith('enableDevLogs', v);
    expect(fx.toggle).toHaveBeenCalledWith(v);
  });
});
