// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsPanel } from '../../src/renderer/components/SettingsPanel';
import { useAppStore } from '../../src/renderer/store';
import i18n from './i18n-test';

vi.mock('../../src/renderer/components/settings/SettingsAPI', () => ({
  SettingsAPI: () => <div data-testid="model-settings" />,
}));
vi.mock('../../src/renderer/components/settings/SettingsSandbox', () => ({
  SettingsSandbox: () => <div data-testid="sandbox-settings" />,
}));

const lastTabKey = 'sophron.settings.lastTab.v1';
function navigation() {
  return within(screen.getByRole('navigation', { name: i18n.t('settings.title') }));
}
function expectActive(label: string) {
  const current = navigation().getByRole('button', { current: 'page' });
  expect(current.textContent).toBe(label);
  expect(screen.getByRole('heading', { level: 2, name: label }).className).toContain('sr-only');
}

beforeEach(async () => {
  localStorage.removeItem(lastTabKey);
  useAppStore.setState({ settingsTab: null, showSettings: false });
  await i18n.changeLanguage('zh');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.removeItem(lastTabKey);
});

describe('Settings navigation', () => {
  it('groups all ten destinations by purpose, in order, and opens General first', () => {
    render(<SettingsPanel />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('设置');
    const groups = navigation().getAllByRole('group');
    expect(
      groups.map((group) => [
        within(group).getByRole('heading').textContent,
        ...within(group)
          .getAllByRole('button')
          .map((button) => button.textContent),
      ])
    ).toEqual([
      ['应用偏好', '通用', '快捷键'],
      ['助理能力', '模型配置', '记忆', '技能'],
      ['连接与访问', '云空间', 'MCP 连接器', '远程控制'],
      ['安全与诊断', '沙盒', '日志与诊断'],
    ]);
    expectActive('通用');
    expect(screen.getByRole('heading', { name: '外观' })).toBeTruthy();
    expect(screen.queryByTestId('model-settings')).toBeNull();
  });

  it('restores the last page after unmount by id, even when language changes', async () => {
    const panel = render(<SettingsPanel />);
    fireEvent.click(navigation().getByRole('button', { name: '快捷键' }));
    expectActive('快捷键');
    panel.unmount();
    await i18n.changeLanguage('en');
    render(<SettingsPanel />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Settings');
    expect(
      navigation()
        .getAllByRole('heading')
        .map((h) => h.textContent)
    ).toEqual([
      'App preferences',
      'Assistant capabilities',
      'Connections & access',
      'Security & diagnostics',
    ]);
    expectActive('Shortcuts');
    expect(screen.getByRole('searchbox', { name: 'Search shortcuts' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Appearance' })).toBeNull();
  });

  it('prioritizes explicit routes before and after mount without mounting the stored page', () => {
    localStorage.setItem(lastTabKey, 'shortcuts');
    useAppStore.getState().setSettingsTab('api');
    const panel = render(<SettingsPanel initialTab="general" />);
    expectActive('模型配置');
    expect(screen.getByTestId('model-settings')).toBeTruthy();
    expect(screen.queryByRole('searchbox', { hidden: true })).toBeNull();
    expect(useAppStore.getState().settingsTab).toBeNull();
    act(() => useAppStore.getState().setSettingsTab('sandbox'));
    expectActive('沙盒');
    expect(screen.getByTestId('sandbox-settings')).toBeTruthy();
    expect(useAppStore.getState().settingsTab).toBeNull();
    panel.unmount();
    render(<SettingsPanel initialTab="shortcuts" />);
    expectActive('快捷键');
    expect(screen.queryByTestId('sandbox-settings')).toBeNull();
  });

  it('honors ordinary open and explicit links through the navigation bridge', () => {
    const { __navigate } = window as unknown as {
      __navigate: (page: string, tab?: string) => void;
    };
    localStorage.setItem(lastTabKey, 'shortcuts');
    __navigate('settings');
    render(<SettingsPanel />);
    expectActive('快捷键');
    act(() => __navigate('settings', 'api'));
    expectActive('模型配置');
  });

  it('ignores obsolete ids, consumes stale requests and never stores an unknown destination', () => {
    localStorage.setItem(lastTabKey, 'obsolete');
    useAppStore.getState().setSettingsTab('missing');
    render(<SettingsPanel />);
    expectActive('通用');
    expect(useAppStore.getState().settingsTab).toBeNull();
    expect(localStorage.getItem(lastTabKey)).toBe('general');
  });

  it('still opens and changes tabs if storage is unavailable', () => {
    const unavailable = () => {
      throw new Error('storage unavailable');
    };
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(unavailable);
    render(<SettingsPanel />);
    expectActive('通用');
    fireEvent.click(navigation().getByRole('button', { name: '快捷键' }));
    expectActive('快捷键');
  });
});
