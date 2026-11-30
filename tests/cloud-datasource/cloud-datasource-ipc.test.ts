import { beforeEach, describe, expect, it, vi } from 'vitest';

const handlers = new Map<string, (...args: unknown[]) => Promise<unknown>>();
const dialogResult = { canceled: false, filePaths: [] as string[] };

vi.mock('electron', () => ({
  app: { isPackaged: false, getPath: () => '/tmp', getVersion: () => '0.0.0-test' },
  ipcMain: {
    handle: (channel: string, fn: (...args: unknown[]) => Promise<unknown>) =>
      handlers.set(channel, fn),
  },
  dialog: { showOpenDialog: vi.fn(async () => dialogResult) },
}));

vi.mock('../../src/main/app/context', () => ({ appContext: { mainWindow: null } }));
vi.mock('../../src/main/utils/logger', () => ({
  logError: vi.fn(),
  logWarn: vi.fn(),
  log: vi.fn(),
}));

const { MemoryCloudDatasourceStore, CloudDatasourceService } =
  await import('../../src/main/features/cloud-datasource/service');
const { silentLocalAgentLogger } = await import('../../src/main/local-agent/logger');
const service = new CloudDatasourceService({
  store: new MemoryCloudDatasourceStore(),
  logger: silentLocalAgentLogger,
});
const importFile = vi.fn(async (_path: string) => {});
vi.mock('../../src/main/features/cloud-datasource/runtime', () => ({
  getCloudDatasourceService: () => service,
  importCloudDatasourceConfigFile: (p: string) => importFile(p),
}));

const { registerCloudDatasourceIpc } = await import('../../src/main/features/cloud-datasource/ipc');
const { IPC_INPUT_SCHEMAS } = await import('../../src/shared/contracts/ipc/schemas');

const invoke = (channel: string, ...args: unknown[]) => handlers.get(channel)!({}, ...args);

describe('cloudDatasource IPC', () => {
  beforeEach(() => {
    handlers.clear();
    registerCloudDatasourceIpc();
  });

  it('registers every channel with an input schema', () => {
    const channels = [...handlers.keys()];
    expect(channels.sort()).toEqual(
      Object.keys(IPC_INPUT_SCHEMAS)
        .filter((c) => c.startsWith('cloudDatasource.'))
        .sort()
    );
  });

  it('returns state and wraps failures as { success: false }', async () => {
    expect(await invoke('cloudDatasource.getState')).toMatchObject({
      configured: false,
      status: 'idle',
    });
    const result = (await invoke('cloudDatasource.connect')) as {
      success: boolean;
      error?: string;
    };
    expect(result.success).toBe(false);
    expect(result.error).toContain('config.yaml');
  });

  it('validates arguments', async () => {
    await expect(invoke('cloudDatasource.setAutoConnect', 'yes')).rejects.toThrow();
    await expect(invoke('cloudDatasource.previewTable', 'g', 42)).rejects.toThrow();
    await expect(invoke('cloudDatasource.addGroup', { sourceName: 1 })).rejects.toThrow();
    await expect(
      invoke('cloudDatasource.addTableRefs', 'g', [{ kind: 'nope', tableId: 'x' }])
    ).rejects.toThrow();
    expect(await invoke('cloudDatasource.addGroup', { sourceName: 'a&b' })).toMatchObject({
      success: false,
      error: '分组名称不能出现&',
    });
    expect(await invoke('cloudDatasource.setAutoConnect', true)).toMatchObject({
      success: true,
      state: { autoConnect: true },
    });
  });

  it('imports the config file picked in the dialog', async () => {
    dialogResult.filePaths = ['/tmp/config.yaml'];
    expect(await invoke('cloudDatasource.importConfig')).toMatchObject({ success: true });
    expect(importFile).toHaveBeenCalledWith('/tmp/config.yaml');
  });
});
