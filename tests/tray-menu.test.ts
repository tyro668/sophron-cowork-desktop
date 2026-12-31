import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { app } from 'electron';
import { appContext } from '../src/main/app/context';
import { createWindow } from '../src/main/app/window';
import { refreshTrayMenu, setupTray } from '../src/main/app/tray';

type MenuItem = { label: string; click?: () => void };

const mocks = vi.hoisted(() => ({
  templates: [] as MenuItem[][],
  locale: 'zh-CN',
  savedLocale: null as 'zh' | 'en' | null,
  tray: null as unknown as EventEmitter & { setContextMenu: ReturnType<typeof vi.fn> },
}));

vi.mock('node:fs', () => ({ existsSync: () => true }));
vi.mock('electron', () => ({
  app: { getLocale: () => mocks.locale, quit: vi.fn() },
  Menu: {
    buildFromTemplate: (items: MenuItem[]) => {
      mocks.templates.push(items);
      return { items };
    },
  },
  Tray: class extends EventEmitter {
    setToolTip = vi.fn();
    setContextMenu = vi.fn();
    isDestroyed = () => false;
    constructor() {
      super();
      mocks.tray = this as never;
    }
  },
}));
vi.mock('../src/main/app/context', () => ({ appContext: { tray: null, mainWindow: null } }));
vi.mock('../src/main/app/window', () => ({ createWindow: vi.fn() }));
vi.mock('../src/main/app/brand-icons', () => ({ getTrayIconPath: () => '/tray.png' }));
vi.mock('../src/main/app/notifications', () => ({ getRuntimeAppName: () => '九思助理' }));
vi.mock('../src/main/config/settings-store', () => ({
  settingsStore: { read: () => mocks.savedLocale },
}));
vi.mock('../src/main/config/config-store', () => ({ configStore: { get: () => 'mark' } }));

const menu = () => mocks.templates[mocks.templates.length - 1];

beforeEach(() => {
  vi.clearAllMocks();
  mocks.templates.length = 0;
  mocks.locale = 'zh-CN';
  mocks.savedLocale = null;
  appContext.tray = null;
  appContext.mainWindow = null;
  appContext.isQuitting = false;
});

describe('tray menu', () => {
  it('shows only localized Open and Quit items and follows the app language', () => {
    setupTray();
    expect(menu().map((item) => item.label)).toEqual(['打开', '退出']);
    refreshTrayMenu('en-US');
    expect(menu().map((item) => item.label)).toEqual(['Open', 'Quit']);
    refreshTrayMenu('zh-TW');
    expect(menu().map((item) => item.label)).toEqual(['打开', '退出']);
  });

  it('uses the persisted locale before the renderer starts', () => {
    mocks.savedLocale = 'en';
    setupTray();
    expect(menu().map((item) => item.label)).toEqual(['Open', 'Quit']);
  });

  it('opens the hidden window on a tray click and from the Open item', () => {
    setupTray();
    const window = {
      isDestroyed: () => false,
      isMinimized: vi.fn(() => false),
      restore: vi.fn(),
      show: vi.fn(),
      focus: vi.fn(),
    };
    appContext.mainWindow = window as never;
    mocks.tray.emit('click');
    expect(window.show).toHaveBeenCalledOnce();
    expect(window.focus).toHaveBeenCalledOnce();
    menu()[0].click?.();
    expect(window.show).toHaveBeenCalledTimes(2);
  });

  it('recreates the window when Open is chosen after it was destroyed', () => {
    setupTray();
    menu()[0].click?.();
    expect(createWindow).toHaveBeenCalledOnce();
  });

  it('quits the application from the Quit item', () => {
    setupTray();
    menu()[1].click?.();
    expect(app.quit).toHaveBeenCalledOnce();
  });

  it('does not reopen while a quit is underway', () => {
    setupTray();
    appContext.isQuitting = true;
    mocks.tray.emit('click');
    menu()[0].click?.();
    expect(createWindow).not.toHaveBeenCalled();
  });
});
