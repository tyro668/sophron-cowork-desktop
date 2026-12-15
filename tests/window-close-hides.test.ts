import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import type { BrowserWindow } from 'electron';
import { hideOnClose } from '../src/main/app/window-close';
import { appContext } from '../src/main/app/context';

vi.mock('../src/main/app/context', () => ({ appContext: { isQuitting: false } }));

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
});

describe('window close button', () => {
  it('hides the window instead of closing it while the app keeps running', () => {
    const window = new FakeWindow();
    hideOnClose(window as unknown as BrowserWindow);
    const event = close(window);
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(window.hide).toHaveBeenCalledOnce();
  });

  it('lets a real quit from the tray, Dock or menu close the window', () => {
    const window = new FakeWindow();
    hideOnClose(window as unknown as BrowserWindow);
    appContext.isQuitting = true;
    const event = close(window);
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(window.hide).not.toHaveBeenCalled();
  });
});
