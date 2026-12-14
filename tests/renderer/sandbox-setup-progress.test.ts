// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  handleSandboxProgress,
  isSandboxSetupRunning,
} from '../../src/renderer/features/sandbox/setup-progress';
import { useAppStore } from '../../src/renderer/store';
import type { AppConfig } from '../../src/renderer/types';

const state = useAppStore.getState;
const starting = { phase: 'starting', progress: 40, message: 'Starting Lima VM...' } as const;
const ready = { phase: 'ready', progress: 100, message: 'Lima sandbox ready' } as const;

describe('background sandbox setup', () => {
  beforeEach(() =>
    useAppStore.setState({
      appConfig: null,
      sandboxSetupProgress: null,
      globalNotice: null,
      showSettings: false,
      settingsTab: null,
    })
  );

  it('keeps progress off the active screen and sends a single notice when ready', () => {
    state().setMainView('data');
    for (const phase of [
      'checking',
      'creating',
      'starting',
      'installing_node',
      'installing_python',
      'installing_pip',
      'installing_deps',
    ] as const) {
      handleSandboxProgress({ ...starting, phase });
      expect(isSandboxSetupRunning(state().sandboxSetupProgress)).toBe(true);
      expect(state().globalNotice).toBeNull();
      expect(state().showSettings).toBe(false);
    }
    handleSandboxProgress(ready);
    expect(isSandboxSetupRunning(state().sandboxSetupProgress)).toBe(false);
    expect(state().globalNotice?.type).toBe('success');
    expect(state().mainView).toBe('data');
    state().clearGlobalNotice();
    handleSandboxProgress(ready);
    expect(state().globalNotice).toBeNull();
  });

  it('opens settings only on request and notifies again after a retry', () => {
    handleSandboxProgress(starting);
    handleSandboxProgress({ phase: 'error', message: 'Lima VM startup failed' });
    expect(state().globalNotice?.type).toBe('error');
    expect(state().showSettings).toBe(false);
    state().globalNotice?.onAction?.();
    expect(state().settingsTab).toBe('sandbox');
    expect(state().showSettings).toBe(true);
    state().setShowSettings(false);
    handleSandboxProgress(starting);
    handleSandboxProgress(ready);
    expect(state().globalNotice?.type).toBe('success');
    expect(state().showSettings).toBe(false);
  });

  it('does not claim native mode is a successful sandbox download', () => {
    handleSandboxProgress({ phase: 'skipped', message: 'Using native execution mode' });
    expect(state().globalNotice).toBeNull();
    handleSandboxProgress({ phase: 'checking', message: 'Checking WSL2 environment...' });
    handleSandboxProgress({ phase: 'skipped', message: 'WSL2 not detected, using native mode' });
    expect(state().globalNotice?.type).toBe('warning');
  });

  it('ignores late events after disabling the sandbox', () => {
    state().setAppConfig({ sandboxEnabled: false } as AppConfig);
    handleSandboxProgress(ready);
    expect(state().globalNotice).toBeNull();
    expect(state().sandboxSetupProgress).toBeNull();
  });
});
