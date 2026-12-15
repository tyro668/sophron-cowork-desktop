import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import type { BrowserWindow } from 'electron';
import { hideOnClose } from '../src/main/app/window-close';
import { appContext } from '../src/main/app/context';

const mocks = vi.hoisted(() => ({
  keepDock: true,
  dock: { hidden: false, hide: vi.fn(), show: vi.fn(), isVisible: vi.fn() },
}));

vi.mock('electron', () => ({ app: { dock: mocks.dock } }));
vi.mock('../src/main/app/context', () => ({
  appContext: { isQuitting: false, tray: null as { isDestroyed(): boolean } | null },
}));
vi.mock('../src/main/config/config-store', () => ({
  configStore: { get: () => mocks.keepDock },
}));
vi.mock('../src/main/utils/logger', () => ({ logWarn: vi.fn() }));

class FakeWindow extends EventEmitter {
  hide = vi.fn();
}

function close(window: FakeWindow) {
  const event = { preventDefault: vi.fn() };
  window.emit('close', event);
  return event;
}

beforeEach(() => {
  appContext.isQuitting = false;
  appContext.tray = { isDestroyed: () => false } as never;
  mocks.keepDock = true;
  mocks.dock.hidden = false;
  mocks.dock.hide.mockReset();
  mocks.dock.show.mockReset();
  mocks.dock.show.mockResolvedValue(undefined);
  mocks.dock.isVisible.mockImplementation(() => !mocks.dock.hidden);
});

describe('window close button', () => {
  it('hides the window and keeps the Dock icon when the setting is on', () => {
    const window = new FakeWindow();
    hideOnClose(window as unknown as BrowserWindow);
    const event = close(window);
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(window.hide).toHaveBeenCalledOnce();
    expect(mocks.dock.hide).not.toHaveBeenCalled();
  });

  it('hides the Dock icon when the setting is off and a tray is available', () => {
    mocks.keepDock = false;
    const window = new FakeWindow();
    hideOnClose(window as unknown as BrowserWindow);
    close(window);
    expect(window.hide).toHaveBeenCalledOnce();
    expect(mocks.dock.hide).toHaveBeenCalledOnce();
  });

  it('keeps the Dock icon if the tray could not be created', () => {
    mocks.keepDock = false;
    appContext.tray = null;
    const window = new FakeWindow();
    hideOnClose(window as unknown as BrowserWindow);
    close(window);
    expect(window.hide).toHaveBeenCalledOnce();
    expect(mocks.dock.hide).not.toHaveBeenCalled();
  });

  it('restores the Dock icon whenever the hidden window is shown again', () => {
    mocks.dock.hidden = true;
    const window = new FakeWindow();
    hideOnClose(window as unknown as BrowserWindow);
    window.emit('show');
    expect(mocks.dock.show).toHaveBeenCalledOnce();
  });

  it('lets a real quit close the window', () => {
    const window = new FakeWindow();
    hideOnClose(window as unknown as BrowserWindow);
    appContext.isQuitting = true;
    const event = close(window);
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(window.hide).not.toHaveBeenCalled();
    expect(mocks.dock.hide).not.toHaveBeenCalled();
  });
});
