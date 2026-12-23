// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, act } from '@testing-library/react';
import { beforeEach, afterEach, describe, it, vi, expect } from 'vitest';
import i18n from './i18n-test';
import { SettingsGeneral } from '../../src/renderer/components/settings/SettingsGeneral';
import { SettingsShortcuts } from '../../src/renderer/components/settings/SettingsShortcuts';
import { ConfirmDialogProvider } from '../../src/renderer/components/ConfirmDialog';
import { useAppStore } from '../../src/renderer/store';
import { showToast } from '../../src/renderer/utils/toast';
vi.mock('../../src/renderer/utils/toast', () => ({ showToast: vi.fn() }));
const send = vi.fn();
const getStatus = vi.fn();
const logs = {
  isEnabled: vi.fn(),
  setEnabled: vi.fn(),
  getDirectory: vi.fn(),
  getAll: vi.fn(),
  open: vi.fn(),
  export: vi.fn(),
  clear: vi.fn(),
};
const button = (name: string) => screen.getByRole('button', { name });
const click = (name: string) => fireEvent.click(button(name));
const file = { name: 'qa.log', path: '/qa/qa.log', size: 2048, mtime: new Date() };
beforeEach(async () => {
  vi.resetAllMocks();
  vi.stubGlobal('electronAPI', { platform: 'linux', send, auth: { getStatus }, logs });
  getStatus.mockResolvedValue({ connectionStatus: 'disconnected' });
  logs.isEnabled.mockResolvedValue({ success: true, enabled: false });
  logs.getDirectory.mockResolvedValue('/qa');
  logs.getAll.mockResolvedValue([file]);
  await i18n.changeLanguage('zh');
  useAppStore
    .getState()
    .setSettings({
      theme: 'light',
      accentTheme: 'mint',
      logoVariant: 'mark',
      keepDockIconOnClose: true,
    });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
async function openLogs() {
  const { SettingsLogs } = await import('../../src/renderer/components/settings/SettingsLogs');
  render(
    <ConfirmDialogProvider>
      <SettingsLogs isActive />
    </ConfirmDialogProvider>
  );
  await screen.findByText('qa.log');
}
describe('日志与诊断', () => {
  it.each(['打开文件夹', '/qa'])('显示 %s 的 IPC 失败，不误报导出错误', async (label) => {
    logs.open.mockResolvedValue({ success: false, error: '权限不足' });
    await openLogs();
    fireEvent.click(document.querySelector('summary')!);
    click(label);
    await waitFor(() =>
      expect(showToast).toHaveBeenCalledWith('error', expect.stringContaining('权限不足'))
    );
    expect(logs.open).toHaveBeenCalledTimes(1);
  });
  it('取消导出不弹失败；重试成功给出目标路径', async () => {
    logs.export
      .mockResolvedValueOnce({ success: false, canceled: true })
      .mockResolvedValueOnce({ success: true, path: '/qa/test.zip' });
    await openLogs();
    await act(async () => {
      click('导出诊断包');
    });
    expect(showToast).not.toHaveBeenCalled();
    click('导出诊断包');
    await waitFor(() =>
      expect(showToast).toHaveBeenCalledWith('success', expect.stringContaining('/qa/test.zip'))
    );
  });
  it('取消清除不调接口；仅报告实际数量并刷新残留', async () => {
    logs.clear.mockResolvedValue({ success: false, deletedCount: 1, failedCount: 1 });
    logs.getAll.mockResolvedValueOnce([file, { ...file, name: 'old.log', path: '/qa/old.log' }]);
    await openLogs();
    click('清除所有');
    click('取消');
    expect(logs.clear).not.toHaveBeenCalled();
    click('清除所有');
    click('删除');
    await waitFor(() => expect(screen.queryByText('old.log')).toBeNull());
    expect(screen.getByText('qa.log')).toBeTruthy();
    expect(showToast).toHaveBeenCalledWith('error', expect.stringMatching(/1.*1/));
  });
  it('清除成功后空列表不允许再清除', async () => {
    logs.clear.mockResolvedValue({ success: true, deletedCount: 1 });
    await openLogs();
    logs.getAll.mockResolvedValue([]);
    click('清除所有');
    click('删除');
    await screen.findByText('未找到日志文件');
    expect(button('清除所有').hasAttribute('disabled')).toBe(true);
    fireEvent.click(button('清除所有'));
    expect(logs.clear).toHaveBeenCalledTimes(1);
  });
  it('开关保存失败不翻转，成功后重载读取', async () => {
    logs.setEnabled
      .mockResolvedValueOnce({ success: false, error: '只读' })
      .mockResolvedValueOnce({ success: true, enabled: true });
    await openLogs();
    const sw = () => screen.getByRole('switch');
    await act(async () => {
      fireEvent.click(sw());
    });
    expect(sw().getAttribute('aria-checked')).toBe('false');
    expect(showToast).toHaveBeenCalledWith('error', '只读');
    await act(async () => {
      fireEvent.click(sw());
    });
    expect(sw().getAttribute('aria-checked')).toBe('true');
    expect(logs.setEnabled).toHaveBeenLastCalledWith(true);
    cleanup();
    logs.isEnabled.mockResolvedValue({ success: true, enabled: true });
    await openLogs();
    expect(sw().getAttribute('aria-checked')).toBe('true');
  });
  it('复制目录失败可见，重试成功只复制目录', async () => {
    const write = vi
      .spyOn(navigator.clipboard, 'writeText')
      .mockRejectedValueOnce(Error('denied'))
      .mockResolvedValueOnce();
    await openLogs();
    fireEvent.click(document.querySelector('summary')!);
    await act(async () => {
      click('复制');
    });
    expect(showToast).toHaveBeenCalledWith('error', expect.stringContaining('复制'));
    await act(async () => {
      click('复制');
    });
    expect(write).toHaveBeenLastCalledWith('/qa');
    expect(showToast).toHaveBeenCalledWith('success', expect.stringContaining('复制'));
  });
});
describe('快捷键检索', () => {
  it.each([
    ['Ctrl+Y+Ctrl', '未找到匹配的快捷键'],
    ['Shift + Enter', '输入框内换行'],
    ['ctrl+shift+z', '重做'],
    ['F2', '重命名任务'],
    ['Ctrl + K', '搜索任务与对话'],
    ['加工画布', '撤销'],
    ['不存在xyz', '未找到匹配的快捷键'],
  ])('%s → %s', (q, label) => {
    render(<SettingsShortcuts />);
    const box = screen.getByRole('searchbox');
    fireEvent.change(box, { target: { value: q } });
    expect(screen.queryByText(label)).not.toBeNull();
    fireEvent.change(box, { target: { value: '' } });
    expect(screen.getByText('发送消息')).toBeTruthy();
  });
});
describe('通用', () => {
  it.each([
    ['浅色', 'theme', 'light'],
    ['深色', 'theme', 'dark'],
    ['跟随系统', 'theme', 'system'],
    ['湖蓝', 'accentTheme', 'lake'],
    ['薰衣草', 'accentTheme', 'lavender'],
    ['暖橙', 'accentTheme', 'orange'],
    ['玫瑰', 'accentTheme', 'rose'],
    ['薄荷绿', 'accentTheme', 'mint'],
    ['协作折页', 'logoVariant', 'fold'],
    ['FineBI Cloud', 'logoVariant', 'mark'],
  ])('%s 发送保存并在重新挂载后选中', async (label, k, value) => {
    if (value === 'mark') useAppStore.getState().setSettings({ logoVariant: 'fold' });
    render(<SettingsGeneral />);
    const control = () =>
      screen.getByRole(k === 'accentTheme' ? 'button' : 'radio', { name: label });
    fireEvent.click(control());
    expect(send).toHaveBeenCalledWith({ type: 'settings.update', payload: { [k]: value } });
    expect(useAppStore.getState().settings).toMatchObject({ [k]: value });
    cleanup();
    await act(async () => {
      render(<SettingsGeneral />);
    });
    if (k === 'logoVariant') expect((control() as HTMLInputElement).checked).toBe(true);
    else
      expect(control().getAttribute(k === 'theme' ? 'aria-checked' : 'aria-pressed')).toBe('true');
  });
  it('连接检测：等待禁用，异常可重试，成功恢复', async () => {
    let reject!: (e: Error) => void;
    getStatus
      .mockReturnValueOnce(
        new Promise((_, r) => {
          reject = r;
        })
      )
      .mockResolvedValueOnce({ connectionStatus: 'connected' });
    render(<SettingsGeneral />);
    expect(button('测试连接').hasAttribute('disabled')).toBe(true);
    fireEvent.click(button('测试连接'));
    expect(getStatus).toHaveBeenCalledTimes(1);
    reject(Error('offline'));
    await screen.findByText('当前无法连接登录服务');
    click('测试连接');
    await screen.findByText('服务可连接');
    expect(getStatus).toHaveBeenCalledTimes(2);
  });
  it('非 Mac 不显示 Dock；Mac 模拟点击发送 false', async () => {
    render(<SettingsGeneral />);
    expect(screen.queryByRole('switch')).toBeNull();
    cleanup();
    vi.stubGlobal('electronAPI', { platform: 'darwin', send, auth: { getStatus } });
    await act(async () => {
      render(<SettingsGeneral />);
    });
    fireEvent.click(screen.getByRole('switch'));
    expect(send).toHaveBeenCalledWith({
      type: 'settings.update',
      payload: { keepDockIconOnClose: false },
    });
  });
});
