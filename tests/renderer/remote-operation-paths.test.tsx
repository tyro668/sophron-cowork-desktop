// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import i18n from './i18n-test';
import { IPC_INPUT_SCHEMAS } from '../../src/shared/contracts/ipc/schemas';
import { showToast } from '../../src/renderer/utils/toast';
vi.mock('../../src/renderer/utils/toast', () => ({ showToast: vi.fn() }));
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
const press = async (el: Element) => {
  await act(async () => {
    fireEvent.click(el);
  });
};
const click = (name: string) => press(button(name));
const tab = (name: string) => press(screen.getByRole('tab', { name }));
const port = () => document.getElementById('remote-gateway-port') as HTMLInputElement;
const change = (el: Element, value: string) => fireEvent.change(el, { target: { value } });
const error = (text: string) => {
  expect(showToast).toHaveBeenCalledWith('error', text);
  expect(showToast).not.toHaveBeenCalledWith('success', expect.anything());
};
const ok = { success: true };
const manage = (name: string) =>
  press(
    within(screen.getByRole('heading', { name }).parentElement!.parentElement!).getByRole(
      'button',
      { name: '管理' }
    )
  );
function fixture() {
  let running = false;
  const policy = {
    dm: { policy: 'pairing', allowFrom: ['member'] },
    groups: { room: { requireMention: true, allowFrom: ['owner'] } },
    defaultGroupSettings: { requireMention: true },
  };
  const config = {
    gateway: { port: 18789, defaultWorkingDirectory: '/qa', autoApproveSafeTools: true },
    channels: {
      feishu: { ...policy, type: 'feishu', appId: 'demo', appSecret: 'fixture' },
      dingtalk: { ...policy, type: 'dingtalk', appKey: 'demo', appSecret: 'fixture' },
      wecom: { ...policy, type: 'wecom', botId: 'demo', secret: 'fixture' },
    },
  };
  const user = {
    channelType: 'feishu',
    userId: 'qa-member',
    userName: '测试用户',
    lastActiveAt: Date.now(),
  };
  return {
    getConfig: vi.fn(async () => config),
    getStatus: async () => ({ running, channels: [] }),
    getTunnelStatus: async () => null,
    getWebhookUrl: async () => null,
    getPairedUsers: async () => [user],
    getPendingPairings: async () => [{ ...user, userId: 'pending', expiresAt: Date.now() + 60000 }],
    setEnabled: vi.fn(async (value: boolean) => {
      running = value;
      return ok;
    }),
    updateGatewayConfig: vi.fn(async (patch: Partial<typeof config.gateway>) => {
      Object.assign(config.gateway, patch);
      return ok;
    }),
    approvePairing: vi.fn().mockResolvedValue(ok),
    rejectPairing: vi.fn().mockResolvedValue(ok),
    revokePairing: vi.fn().mockResolvedValue(ok),
    updateFeishuConfig: vi.fn().mockResolvedValue(ok),
    updateDingtalkConfig: vi.fn().mockResolvedValue(ok),
    updateWecomConfig: vi.fn().mockResolvedValue(ok),
  };
}
let remote: ReturnType<typeof fixture>;
beforeEach(async () => {
  vi.clearAllMocks();
  remote = fixture();
  vi.stubGlobal('electronAPI', { remote, platform: 'linux' });
  const { RemoteControlPanel } = await import('../../src/renderer/components/RemoteControlPanel');
  await i18n.changeLanguage('zh');
  await act(async () => {
    render(<RemoteControlPanel isActive />);
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
describe('远程控制：仅本地 UI 与模拟 IPC', () => {
  it('启停、拒绝操作、切换四个分区', async () => {
    remote.setEnabled.mockResolvedValueOnce({ success: false });
    await click('启动服务');
    error('操作失败');
    await click('启动服务');
    await click('停止服务');
    expect(remote.setEnabled.mock.calls).toEqual([[true], [true], [false]]);
    for (const [label, id] of [
      ['运行日志', 'logs'],
      ['授权用户', 'users'],
      ['全局设置', 'global'],
      ['接入渠道', 'channels'],
    ]) {
      await press(screen.getByRole('tab', { name: new RegExp(label) }));
      expect(document.getElementById('remote-panel-' + id)).toBeTruthy();
    }
  });
  it.each([
    ['批准', 'approvePairing', '批准失败', 'pending'],
    ['拒绝', 'rejectPairing', '拒绝失败', 'pending'],
    ['移除授权', 'revokePairing', '移除失败', 'qa-member'],
  ] as const)('%s：失败不能报成功，重试以正确用户为目标并刷新', async (label, key, msg, id) => {
    await click('前往授权用户');
    remote[key].mockResolvedValueOnce({ success: false });
    await click(label);
    error(msg);
    expect(remote.getConfig).toHaveBeenCalledTimes(1);
    await click(label);
    expect(remote[key].mock.calls).toEqual([
      ['feishu', id],
      ['feishu', id],
    ]);
    expect(remote.getConfig).toHaveBeenCalledTimes(2);
    expect(showToast).toHaveBeenCalledWith('success', expect.any(String));
  });
  it('全局保存失败保留编辑，重试成功重新加载服务端配置', async () => {
    await tab('全局设置');
    change(port(), '53000');
    change(document.getElementById('remote-working-dir')!, '/qa/新目录');
    await press(screen.getByRole('switch', { name: '自动批准安全工具' }));
    remote.updateGatewayConfig.mockResolvedValueOnce({ success: false });
    await click('保存全局设置');
    error('保存失败');
    expect(port().value).toBe('53000');
    expect(remote.getConfig).toHaveBeenCalledTimes(1);
    await click('保存全局设置');
    expect(remote.updateGatewayConfig).toHaveBeenLastCalledWith(
      expect.objectContaining({
        port: 53000,
        defaultWorkingDirectory: '/qa/新目录',
        autoApproveSafeTools: false,
      })
    );
    expect(showToast).toHaveBeenCalledWith('success', '配置已保存');
    expect(remote.getConfig).toHaveBeenCalledTimes(2);
    expect(port().value).toBe('53000');
  });
  it.each(['', '0', '-1', '65536', '2.5'])(
    '非法端口 [%s] 保留草稿、禁用保存，修改后可提交',
    async (value) => {
      await tab('全局设置');
      change(port(), value);
      expect(port().value).toBe(value);
      expect(button('保存全局设置').disabled).toBe(true);
      await click('保存全局设置');
      expect(remote.updateGatewayConfig).not.toHaveBeenCalled();
      change(port(), '65535');
      await click('保存全局设置');
      expect(remote.updateGatewayConfig).toHaveBeenCalledWith(
        expect.objectContaining({ port: 65535 })
      );
    }
  );
  it('三条 IPC 路径均拒绝越界和小数端口，不影响其它字段或两端合法值', () => {
    for (const schema of [
      IPC_INPUT_SCHEMAS['remote.updateGatewayConfig'][0],
      IPC_INPUT_SCHEMAS['remote.updateDingtalkConfig'][1],
      IPC_INPUT_SCHEMAS['remote.updateWecomConfig'][1],
    ]) {
      for (const n of [-1, 0, 1.5, 65536])
        expect(schema.safeParse({ port: n }).success).toBe(false);
      for (const cfg of [{ enabled: true }, { port: 1 }, { port: 65535 }])
        expect(schema.safeParse(cfg).success).toBe(true);
    }
  });
  it.each([
    ['飞书', 'updateFeishuConfig'],
    ['钉钉', 'updateDingtalkConfig'],
    ['企业微信', 'updateWecomConfig'],
  ] as const)(
    '%s 管理：基本、说明、访问权限，保存提及开关不丢失既有名单与群例外',
    async (name, key) => {
      await manage(name);
      const dialog = within(screen.getByRole('dialog'));
      expect(dialog.getAllByText(new RegExp(name)).length).toBeGreaterThan(0);
      await tab('接入说明');
      await tab('基本配置');
      await tab('访问权限');
      await press(dialog.getByText('白名单'));
      await press(dialog.getByRole('switch', { name: '群聊中需要 @机器人' }));
      await click('保存配置');
      expect(remote[key].mock.calls[0][0]).toMatchObject({
        dm: { policy: 'allowlist', allowFrom: ['member'] },
        groups: { room: { requireMention: true, allowFrom: ['owner'] } },
        defaultGroupSettings: { requireMention: false },
      });
    }
  );
  it('复制 Webhook 地址被拒绝时不提示成功，重试只复制本地地址', async () => {
    const writeText = vi
      .fn()
      .mockImplementationOnce(() => {
        throw new Error('permission denied');
      })
      .mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    await manage('飞书');
    await press(screen.getByText('Webhook 模式'));
    const copy = () => document.querySelector('button:has(svg.lucide-copy)')!;
    await press(copy());
    error('复制失败');
    await press(copy());
    expect(writeText).toHaveBeenLastCalledWith('http://127.0.0.1:18789/webhook/feishu');
    expect(showToast).toHaveBeenCalledWith('success', '已复制');
    await click('关闭');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
