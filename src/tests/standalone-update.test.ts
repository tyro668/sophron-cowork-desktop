import { afterEach, expect, it, vi } from 'vitest';
import { autoUpdater } from 'electron-updater';
import { UpdateService } from '../main/update/update-service';

vi.mock('electron', () => ({ app: { isPackaged: true, getVersion: () => '1.0.0' } }));
vi.mock('electron-updater', () => ({
  autoUpdater: { on: vi.fn(), setFeedURL: vi.fn(), checkForUpdates: vi.fn() },
}));
const service = () =>
  new UpdateService({ getWindow: () => null, log: vi.fn(), warn: vi.fn(), error: vi.fn() });
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
it('skips update requests on standalone builds without a feed', async () => {
  vi.stubEnv('SOPHRON_UPDATE_URL', '');
  const original = Object.getOwnPropertyDescriptor(process, 'resourcesPath');
  Object.defineProperty(process, 'resourcesPath', { value: __dirname, configurable: true });
  try {
    const instance = service();
    instance.initialize();
    expect((await instance.checkForUpdate()).status).toBe('unsupported');
    expect((await instance.checkAndInstall()).status).toBe('unsupported');
    expect(autoUpdater.checkForUpdates).not.toHaveBeenCalled();
  } finally {
    if (original) Object.defineProperty(process, 'resourcesPath', original);
    else Reflect.deleteProperty(process, 'resourcesPath');
  }
});
it('still checks explicit HTTPS feeds', async () => {
  vi.stubEnv('SOPHRON_UPDATE_URL', 'https://example.com/updates/');
  expect((await service().checkForUpdate()).status).toBe('not-available');
  expect(autoUpdater.checkForUpdates).toHaveBeenCalledOnce();
});
