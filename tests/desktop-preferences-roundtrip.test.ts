import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { ConfigStore, configStore } from '../src/main/config/config-store';
import { closeDatabase } from '../src/main/db/database';
import { registerSessionIpc } from '../src/main/features/session/ipc';
import { buildMacMenu, setupDockMenu } from '../src/main/app/menu';

type Item = { label?: string; role?: string; click?: () => void; submenu?: Item[] };
const fx = await vi.hoisted(async () => {
  const { mkdtempSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const dir = mkdtempSync(join(tmpdir(), 'jiusi-qa-'));
  return {
    dir,
    send: vi.fn(),
    background: vi.fn(),
    logo: vi.fn(),
    rules: vi.fn(),
    nativeTheme: { themeSource: 'system', shouldUseDarkColors: true },
    appMenu: [] as Item[],
    dockMenu: [] as Item[],
    receive: undefined as unknown as (event: null, m: unknown) => Promise<void>,
  };
});
vi.mock('electron', () => {
  const app = {
    name: '九思助理',
    getPath: () => fx.dir,
    getVersion: () => '1.0.0',
    dock: {
      setMenu: (v: Item[]) => {
        fx.dockMenu = v;
      },
    },
  };
  const ipcMain = {
    on: (name: string, fn: typeof fx.receive) => {
      if (name === 'client-event') fx.receive = fn;
    },
  };
  const Menu = {
    buildFromTemplate: (x: Item[]) => x,
    setApplicationMenu: (v: Item[]) => {
      fx.appMenu = v;
    },
  };
  return { default: { app, ipcMain }, app, ipcMain, Menu, dialog: {}, nativeTheme: fx.nativeTheme };
});
vi.mock('../src/main/app/context', () => ({
  appContext: { mainWindow: { webContents: { send: fx.send } } },
}));
vi.mock('../src/main/core/events', () => ({ routeEvent: fx.send }));
vi.mock('../src/main/app/brand-icons', () => ({ applyRuntimeLogo: fx.logo }));
vi.mock('../src/main/core/workdir', () => ({ createProjectWorkspace: vi.fn() }));
vi.mock('../src/main/core/projects', () => ({ listProjects: vi.fn() }));
vi.mock('../src/main/ipc-handle', () => ({ handleIpc: vi.fn() }));
vi.mock('../src/main/config/permission-rules-store', () => ({ setPermissionRules: fx.rules }));
vi.mock('../src/main/utils/logger', () => ({ log: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }));
const send = (payload: Record<string, unknown>) =>
  fx.receive(null, { type: 'settings.update', payload });
beforeEach(() => {
  registerSessionIpc({
    mainWindow: { isDestroyed: () => false, setBackgroundColor: fx.background },
  } as unknown as Parameters<typeof registerSessionIpc>[0]);
});
afterAll(() => {
  closeDatabase();
  rmSync(fx.dir, { recursive: true, force: true });
});

it.each([
  ['dark', '#111515'],
  ['system', '#111515'],
  ['light', '#f7f8f8'],
])('persists %s through IPC and applies the effective native background', async (theme, bg) => {
  await send({ theme });
  expect(fx.nativeTheme.themeSource).toBe(theme);
  expect(fx.background).toHaveBeenCalledWith(bg);
  expect(existsSync(join(fx.dir, 'data', 'cowork.db'))).toBe(true);
  expect(new ConfigStore().get('theme')).toBe(theme);
});
it.each(['lake', 'lavender', 'orange', 'rose', 'mint'])(
  'persists %s independently of theme, logo and Dock',
  async (accentTheme) => {
    await send({ theme: 'dark', logoVariant: 'fold', keepDockIconOnClose: false });
    await send({ accentTheme });
    const expected = {
      theme: 'dark',
      accentTheme,
      logoVariant: 'fold',
      keepDockIconOnClose: false,
    };
    expect(fx.logo).toHaveBeenLastCalledWith(
      expect.objectContaining(expected),
      expect.objectContaining({ logoVariant: 'fold' })
    );
    expect(new ConfigStore().getAll()).toMatchObject(expected);
    await send({ keepDockIconOnClose: true, logoVariant: 'mark' });
    expect(new ConfigStore().getAll()).toMatchObject({
      ...expected,
      keepDockIconOnClose: true,
      logoVariant: 'mark',
    });
  }
);
it('rejects unsupported preferences without applying a runtime side effect', async () => {
  const before = configStore.getAll();
  await send({
    theme: 'sepia',
    accentTheme: '?',
    logoVariant: '?',
    keepDockIconOnClose: 'false',
    permissionPolicy: '?',
  });
  expect(fx.logo).not.toHaveBeenCalled();
  expect(fx.background).not.toHaveBeenCalled();
  expect(fx.rules).not.toHaveBeenCalled();
  expect(new ConfigStore().getAll()).toMatchObject({
    theme: before.theme,
    accentTheme: before.accentTheme,
    logoVariant: before.logoVariant,
    keepDockIconOnClose: before.keepDockIconOnClose,
    permissionPolicy: before.permissionPolicy,
  });
});
it.each([true, false])('persists logging=%s without overwriting unrelated settings', (v) => {
  configStore.set('accentTheme', 'rose');
  configStore.set('enableDevLogs', v);
  expect(new ConfigStore().getAll()).toMatchObject({ accentTheme: 'rose', enableDevLogs: v });
});
it('creates, renames, selects and deletes an inactive profile across disk reloads', () => {
  const previous = configStore.getAll().activeConfigSetId;
  const result = configStore.createSet({ name: 'QA', mode: 'blank' });
  const set = result.configSets.find((s) => s.name === 'QA')!;
  expect(set.id).toBeTruthy();
  const one = new ConfigStore();
  expect(one.getAll().activeConfigSetId).toBe(previous);
  one.renameSet({ id: set.id, name: 'QA-2' });
  one.switchSet({ id: set.id });
  const two = new ConfigStore();
  expect(two.getAll().activeConfigSetId).toBe(set.id);
  expect(two.getAll().configSets.find((s) => s.id === set.id)?.name).toBe('QA-2');
  two.switchSet({ id: previous });
  two.deleteSet({ id: set.id });
  expect(new ConfigStore().getAll().configSets.some((s) => s.id === set.id)).toBe(false);
});
it.each(['linux', 'darwin'])(
  'installs mac-only menus and invokes each custom action (%s)',
  (platform) => {
    const saved = Object.getOwnPropertyDescriptor(process, 'platform')!;
    fx.appMenu = [];
    fx.dockMenu = [];
    try {
      Object.defineProperty(process, 'platform', { ...saved, value: platform });
      buildMacMenu();
      setupDockMenu();
    } finally {
      Object.defineProperty(process, 'platform', saved);
    }
    if (platform !== 'darwin') {
      expect(fx.appMenu).toEqual([]);
      expect(fx.dockMenu).toEqual([]);
      return;
    }
    expect(fx.appMenu.map((m) => m.label)).toEqual(['九思助理', 'Edit', 'View', 'Window']);
    expect(fx.dockMenu.map((m) => m.label)).toEqual(['New Session', 'Settings']);
    fx.appMenu[0].submenu!.find((a) => a.label === 'Preferences…')!.click!();
    fx.dockMenu[0].click!();
    fx.dockMenu[1].click!();
    expect(fx.send.mock.calls).toEqual([
      ['server-event', { type: 'navigate', payload: 'settings' }],
      ['server-event', { type: 'new-session' }],
      ['server-event', { type: 'navigate', payload: 'settings' }],
    ]);
  }
);
