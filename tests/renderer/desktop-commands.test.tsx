// @vitest-environment happy-dom
import { act, cleanup, render, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Titlebar } from '../../src/renderer/components/Titlebar';
import { SidebarActivityRail } from '../../src/renderer/components/sidebar/SidebarActivityRail';
import { SidebarUpdate } from '../../src/renderer/components/sidebar/SidebarUpdate';
import {
  ApiConfigSetManager,
  PendingConfigSetBanner,
  type ApiConfigSetManagerProps,
} from '../../src/renderer/components/ApiConfigSetManager';
import { ConfirmDialogProvider } from '../../src/renderer/components/ConfirmDialog';
import type { ApiConfigSet } from '../../src/renderer/types';
import i18n from './i18n-test';
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
const press = async (el: Element) => {
  await act(async () => {
    fireEvent.click(el);
  });
};
const click = (name: string) => press(button(name));
const menu = async (el: Element) => {
  await act(async () => {
    fireEvent.pointerDown(el, { button: 0, ctrlKey: false, pointerType: 'mouse' });
  });
};
const key = async (el: Element, k: string) => {
  await act(async () => {
    fireEvent.keyDown(el, { key: k });
  });
};
beforeEach(async () => {
  vi.clearAllMocks();
  await i18n.changeLanguage('zh');
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
it.each(['linux', 'win32', 'darwin'])(
  '%s 窗口：最小化、最大化、还原、关闭；macOS 不重复绘制原生按钮',
  async (platform) => {
    const controls = { minimize: vi.fn(), maximize: vi.fn(), close: vi.fn() };
    vi.stubGlobal('electronAPI', { platform, window: controls });
    render(<Titlebar />);
    if (platform === 'darwin') {
      expect(screen.queryAllByRole('button')).toHaveLength(0);
      return;
    }
    for (const label of ['最小化', '最大化', '还原', '关闭']) await press(screen.getByTitle(label));
    expect(controls.minimize).toHaveBeenCalledOnce();
    expect(controls.maximize).toHaveBeenCalledTimes(2);
    expect(controls.close).toHaveBeenCalledOnce();
    expect(screen.getByTitle('最大化')).toBeTruthy();
  }
);
it.each([true, false])(
  '导航栏 (mac=%s) 任务/自动化/数据/设置只触发各自命令，退出中禁止个人菜单',
  async (isMac) => {
    const actions = {
      onTasksClick: vi.fn(),
      onAutomationClick: vi.fn(),
      onDataClick: vi.fn(),
      onSettingsClick: vi.fn(),
      onPersonalMenuOpenChange: vi.fn(),
    };
    const rail = (busy: boolean) => (
      <SidebarActivityRail
        {...actions}
        isMac={isMac}
        settingsActive={false}
        isTasksActive
        isAutomationActive={false}
        isDataActive={false}
        authenticated
        isDisconnected={false}
        isLogoutBusy={busy}
        isConfigured
        personalMenuOpen={false}
        renderAuthAvatar={() => null}
        personalMenu={null}
      />
    );
    const view = render(rail(true));
    for (const id of ['nav-tasks', 'nav-automation', 'nav-data', 'settings'])
      await press(screen.getByTestId('rail-' + id));
    const avatar = () => screen.getByTestId('rail-personal-settings-trigger');
    expect(avatar().hasAttribute('disabled')).toBe(true);
    await menu(avatar());
    expect(actions.onPersonalMenuOpenChange).not.toHaveBeenCalled();
    view.rerender(rail(false));
    await menu(avatar());
    expect(actions.onPersonalMenuOpenChange).toHaveBeenCalledWith(true);
    for (const spy of Object.values(actions)) expect(spy).toHaveBeenCalledOnce();
  }
);
describe('更新按钮：仅在内存模拟状态和下载接口', () => {
  async function mount(status: string) {
    const ready = {
      currentVersion: '1.0.0',
      availableVersion: '2.0.0',
      status: 'downloaded',
      installer: 'AppImage',
    };
    const update = {
      getState: async () => ({ ...ready, status, percent: 42 }),
      onState: vi.fn(),
      checkAndInstall: vi.fn().mockResolvedValue(ready),
      installDownloaded: vi.fn().mockResolvedValue({ ...ready, status: 'installing' }),
    };
    vi.stubGlobal('electronAPI', { update });
    await act(async () => {
      render(<SidebarUpdate showTooltip={vi.fn()} hideTooltip={vi.fn()} />);
    });
    expect(update.installDownloaded).not.toHaveBeenCalled();
    expect(update.checkAndInstall).not.toHaveBeenCalled();
    return update;
  }
  it('下载中展示进度，退至后台不发第二条命令', async () => {
    const api = await mount('downloading');
    await press(screen.getByTestId('rail-update'));
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('42');
    expect(screen.queryByText('下载更新')).toBeNull();
    await click('后台下载');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(api.checkAndInstall).not.toHaveBeenCalled();
    expect(api.installDownloaded).not.toHaveBeenCalled();
  });
  it('模拟失败后稍后关闭，显式重试才继续', async () => {
    const api = await mount('available');
    api.checkAndInstall.mockRejectedValueOnce(new Error('offline'));
    await press(screen.getByTestId('rail-update'));
    expect(button('重新下载')).toBeTruthy();
    await click('稍后');
    expect(api.installDownloaded).not.toHaveBeenCalled();
    await press(screen.getByTestId('rail-update'));
    expect(api.checkAndInstall).toHaveBeenCalledTimes(2);
    expect(api.installDownloaded).toHaveBeenCalledOnce();
  });
  it('下载已就绪，有其它对话框时拦截重启，解除后再次确认', async () => {
    const api = await mount('downloaded');
    const busy = render(<div role="alertdialog">editing</div>);
    await press(screen.getByTestId('rail-update'));
    expect(api.installDownloaded).not.toHaveBeenCalled();
    busy.unmount();
    await click('安装并重启');
    expect(api.checkAndInstall).not.toHaveBeenCalled();
    expect(api.installDownloaded).toHaveBeenCalledOnce();
  });
});
describe('方案工具栏', () => {
  const a: ApiConfigSet = {
    id: 'a',
    name: '甲',
    provider: '',
    customProtocol: 'openai',
    activeProfileKey: 'anthropic',
    profiles: {},
    enableThinking: false,
    thinkingLevel: 'medium',
    updatedAt: '2026-01-01',
  };
  const b = { ...a, id: 'b', name: '乙' };
  const actions = {
    onSelectSet: vi.fn(),
    onSwitchSet: vi.fn(),
    onRenameSet: vi.fn(),
    onDeleteSet: vi.fn(),
    onRequestCreateBlankSet: vi.fn(),
    onCancelPendingAction: vi.fn(),
    onSaveAndContinuePendingAction: vi.fn(),
    onDiscardAndContinuePendingAction: vi.fn(),
  };
  function toolbar(props: Partial<ApiConfigSetManagerProps> = {}) {
    return (
      <ConfirmDialogProvider>
        <ApiConfigSetManager
          variant="toolbar"
          configSets={[a, b]}
          activeConfigSetId="a"
          selectedConfigSetId="b"
          currentConfigSet={b}
          pendingConfigSetAction={null}
          pendingConfigSet={null}
          hasUnsavedChanges={false}
          isMutatingConfigSet={false}
          isSaving={false}
          {...actions}
          {...props}
        />
      </ConfirmDialogProvider>
    );
  }
  const field = () => screen.getByLabelText('方案名称') as HTMLInputElement;
  it('新建、设为默认、取消默认', async () => {
    const v = render(toolbar());
    await click('新建方案');
    expect(actions.onRequestCreateBlankSet).toHaveBeenCalledOnce();
    await click('设为默认');
    expect(actions.onSwitchSet).toHaveBeenCalledWith('b');
    v.rerender(toolbar({ activeConfigSetId: 'b' }));
    expect(button('取消默认').disabled).toBe(false);
    await click('取消默认');
    expect(actions.onSwitchSet).toHaveBeenLastCalledWith('');
    v.rerender(toolbar({ activeConfigSetId: '' }));
    expect(button('设为默认').disabled).toBe(false);
  });
  it('Esc 取消、空白不提交、失败不丢草稿、勾选确认去空格', async () => {
    render(toolbar());
    await click('重命名');
    expect(field().value).toBe('乙');
    expect(button('设为默认').disabled).toBe(true);
    expect(button('新建方案').disabled).toBe(true);
    await key(field(), 'Escape');
    await click('重命名');
    fireEvent.change(field(), { target: { value: '  ' } });
    await key(field(), 'Enter');
    expect(actions.onRenameSet).not.toHaveBeenCalled();
    await click('重命名');
    fireEvent.change(field(), { target: { value: ' 新乙 ' } });
    actions.onRenameSet.mockResolvedValueOnce(false);
    await key(field(), 'Enter');
    expect(field().value).toBe(' 新乙 ');
    await click('确认重命名');
    expect(actions.onRenameSet.mock.calls).toEqual([
      ['b', '新乙'],
      ['b', '新乙'],
    ]);
    expect(screen.queryByLabelText('方案名称')).toBeNull();
  });
  it('忙时不能用 Enter 越过禁用的确认键', async () => {
    const v = render(toolbar());
    await click('重命名');
    fireEvent.change(field(), { target: { value: '新乙' } });
    v.rerender(toolbar({ isSaving: true }));
    expect(button('确认重命名').disabled).toBe(true);
    await key(field(), 'Enter');
    expect(actions.onRenameSet).not.toHaveBeenCalled();
  });
  it.each([true, false])('删除方案：当前默认=%s；默认禁用，非默认需确认', async (active) => {
    render(toolbar({ activeConfigSetId: active ? 'b' : 'a' }));
    const open = async () => {
      await menu(button('方案操作'));
      return screen.findByRole('menuitem', { name: '删除方案' });
    };
    const item = await open();
    if (active) {
      expect(item.getAttribute('aria-disabled')).toBe('true');
      return;
    }
    await press(item);
    await click('取消');
    expect(actions.onDeleteSet).not.toHaveBeenCalled();
    await press(await open());
    await press(within(screen.getByRole('dialog')).getByRole('button', { name: '删除方案' }));
    expect(actions.onDeleteSet).toHaveBeenCalledWith('b');
  });
  it('取消默认后最后一个方案也可删除', async () => {
    render(toolbar({ configSets: [b], activeConfigSetId: '', selectedConfigSetId: 'b' }));
    await menu(button('方案操作'));
    const item = await screen.findByRole('menuitem', { name: '删除方案' });
    expect(item.getAttribute('aria-disabled')).not.toBe('true');
    await press(item);
    await press(within(screen.getByRole('dialog')).getByRole('button', { name: '删除方案' }));
    expect(actions.onDeleteSet).toHaveBeenCalledWith('b');
  });
  it('切换有未保存编辑的方案时三种分支互斥，保存中全部禁用', async () => {
    const callbacks = [vi.fn(), vi.fn(), vi.fn()];
    const banner = (busy: boolean) => (
      <PendingConfigSetBanner
        pendingConfigSet={b}
        isMutatingConfigSet={false}
        isSaving={busy}
        onCancel={callbacks[0]}
        onDiscardAndContinue={callbacks[1]}
        onSaveAndContinue={callbacks[2]}
      />
    );
    const v = render(banner(true));
    const labels = ['取消', '放弃并继续', '保存并继续'];
    for (const name of labels) expect(button(name).disabled).toBe(true);
    v.rerender(banner(false));
    for (const [i, name] of labels.entries()) {
      await click(name);
      expect(callbacks.map((x) => x.mock.calls.length)).toEqual(
        callbacks.map((_, j) => (j <= i ? 1 : 0))
      );
    }
  });
});
