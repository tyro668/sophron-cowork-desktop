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
  vi.unstubAllGlobals();
  localStorage.removeItem(lastTabKey);
});

describe('Settings navigation', () => {
  it('groups all twelve destinations by purpose, in order, and opens General first', () => {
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
      [
        i18n.t('settings.groups.configurationData'),
        i18n.t('settings.configuration'),
        i18n.t('settings.data'),
      ],
      ['安全与诊断', '沙盒', '日志与诊断'],
    ]);
    expectActive('通用');
    expect(screen.getByRole('heading', { name: '外观' })).toBeTruthy();
    expect(screen.queryByTestId('model-settings')).toBeNull();
  });

  it('separates migration from General and shows the active DuckDB location only on Data', async () => {
    const path = '/library/libraries/example/data/workspace.duckdb';
    const data = {
      getDuckDbPath: vi.fn(async () => path),
      showDuckDbInFolder: vi.fn(async () => true),
    };
    vi.stubGlobal('electronAPI', { data });
    render(<SettingsPanel />);
    expect(screen.queryByText(i18n.t('migration.title'))).toBeNull();
    fireEvent.click(navigation().getByRole('button', { name: i18n.t('settings.configuration') }));
    expectActive(i18n.t('settings.configuration'));
    const card = screen.getByText(i18n.t('migration.title')).closest('section')!;
    expect(
      within(card)
        .getAllByRole('button')
        .map((item) => item.textContent?.trim())
    ).toEqual(['import', 'export', 'switch'].map((key) => i18n.t('migration.' + key)));
    expect(data.getDuckDbPath).not.toHaveBeenCalled();
    fireEvent.click(navigation().getByRole('button', { name: i18n.t('settings.data') }));
    expectActive(i18n.t('settings.data'));
    expect(screen.queryByText(i18n.t('migration.title'))).toBeNull();
    expect(screen.getByRole('heading', { name: i18n.t('settings.duckDb.path') })).toBeTruthy();
    const location = await screen.findByText(path);
    expect(location.getAttribute('title')).toBe(path);
    const row = within(location.parentElement!);
    fireEvent.click(row.getByRole('button', { name: i18n.t('settings.duckDb.open') }));
    expect(data.showDuckDbInFolder).toHaveBeenCalledWith();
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
      'Configuration & data',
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
