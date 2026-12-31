// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeAll, beforeEach, afterEach, afterAll, it, expect, vi } from 'vitest';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import i18n from './i18n-test';
import { createRemoteApi } from '../../src/preload/api/remote';
import { settingsStore } from '../../src/main/config/settings-store';
import { closeDatabase } from '../../src/main/db/database';
import { remoteConfigStore as store } from '../../src/main/remote/remote-config-store';
import { registerRemoteIpc } from '../../src/main/features/remote/ipc';
import { RemoteControlPanel } from '../../src/renderer/components/RemoteControlPanel';
import { showToast } from '../../src/renderer/utils/toast';
import type { ControllableChannelType } from '../../src/shared/contracts/remote';

// Run the actual preload, validation, handlers, manager and SQLite store in-process.
// No gateway is started: only the panel sees a simulated running status.
const host = await vi.hoisted(async () => {
  vi.stubGlobal('electronAPI', { remote: {}, platform: 'linux' });
  const { mkdtempSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const dir = mkdtempSync(join(tmpdir(), 'jiusi-offline-remote-'));
  const handlers = new Map<string, (ev: unknown, ...args: unknown[]) => Promise<unknown>>();
  const sender = { id: 7, on: () => {}, once: () => {} };
  return {
    dir,
    handlers,
    invoke: (key: string, ...args: unknown[]) =>
      handlers.get(key)!({ sender }, ...structuredClone(args)),
  };
});
vi.mock('electron', () => {
  const app = { name: 'QA', getPath: () => host.dir, getVersion: () => '1.0.0' };
  const ipcMain = { on: vi.fn(), handle: host.handlers.set.bind(host.handlers) };
  const ipcRenderer = { invoke: host.invoke };
  return { app, ipcMain, ipcRenderer, default: { app, ipcMain, ipcRenderer } };
});
vi.mock('../../src/main/utils/logger', () => ({
  log: vi.fn(),
  logWarn: vi.fn(),
  logError: vi.fn(),
}));
vi.mock('../../src/renderer/utils/toast', () => ({ showToast: vi.fn() }));
vi.mock('../../src/main/remote/channels/feishu/feishu-registration', () => ({
  registerFeishuApp: async () => ({ client_id: 'replacement', client_secret: 'offline fixture' }),
}));
vi.mock('../../src/main/remote/channels/dingtalk/dingtalk-registration', () => ({
  registerDingtalk: async () => ({
    type: 'dingtalk',
    enabled: true,
    appKey: 'replacement',
    appSecret: 'offline fixture',
    dm: { policy: 'pairing' },
  }),
}));
vi.mock('../../src/main/remote/channels/wecom/wecom-registration', () => ({
  registerWecom: async () => ({
    type: 'wecom',
    enabled: true,
    botId: 'replacement',
    secret: 'offline fixture',
    dm: { policy: 'pairing' },
  }),
}));
vi.mock('../../src/main/remote/channels/wechat/wechat-registration', () => ({
  registerWechat: async () => ({
    type: 'wechat',
    enabled: true,
    botId: 'replacement',
    botToken: 'offline fixture',
    dm: { policy: 'pairing' },
  }),
}));
const api = createRemoteApi();
const placeholder = 'offline fixture';
const base = {
  dm: { policy: 'allowlist' as const, allowFrom: ['local'] },
  groups: { room: { requireMention: true } },
  enabled: true,
};
const channels = {
  feishu: { ...base, type: 'feishu', appId: 'fs', appSecret: placeholder },
  lark: { ...base, type: 'lark', appId: 'lk', appSecret: placeholder },
  wechat: { ...base, type: 'wechat', botId: 'wx', botToken: placeholder },
  wecom: { ...base, type: 'wecom', botId: 'wc', secret: placeholder },
  dingtalk: { ...base, type: 'dingtalk', appKey: 'dt', appSecret: placeholder },
} as const;
const types = Object.keys(channels) as ControllableChannelType[];
const names = { feishu: '飞书', lark: 'Lark', wechat: '微信', wecom: '企业微信', dingtalk: '钉钉' };
const renderPanel = async () => {
  await act(async () => {
    render(<RemoteControlPanel isActive />);
  });
};
const press = async (el: Element) => {
  await act(async () => {
    fireEvent.click(el);
  });
};
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
const click = (name: string) => press(button(name));
const manage = (t: ControllableChannelType, label = '管理') =>
  press(
    within(screen.getByRole('heading', { name: names[t] }).parentElement!.parentElement!).getByRole(
      'button',
      { name: label }
    )
  );
const field = (id: string) => document.getElementById(id) as HTMLInputElement;
const change = (id: string, value: string) => fireEvent.change(field(id), { target: { value } });
const toggle = (action: string) =>
  screen.getByRole('switch', { name: action }) as HTMLButtonElement;
async function reopen() {
  (await import('../../src/main/db/database')).closeDatabase();
  vi.resetModules();
  const next = (await import('../../src/main/remote/remote-config-store')).remoteConfigStore;
  expect(next).not.toBe(store);
  expect(next.getPath()).toBe(join(host.dir, 'data', 'cowork.db'));
  return next;
}
beforeAll(async () => {
  registerRemoteIpc();
  await i18n.changeLanguage('zh');
  expect(store.getPath()).toBe(join(host.dir, 'data', 'cowork.db'));
});
beforeEach(() => {
  vi.clearAllMocks();
  store.reset();
  store.setFeishuConfig(channels.feishu);
  store.setFeishuConfig(channels.lark);
  store.setWechatConfig(channels.wechat);
  store.setWecomConfig(channels.wecom);
  store.setDingtalkConfig(channels.dingtalk);
  vi.stubGlobal('electronAPI', {
    platform: 'linux',
    remote: { ...api, getStatus: async () => ({ ...(await api.getStatus()), running: true }) },
  });
});
afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  expect((await api.getStatus()).running).toBe(false);
});
afterAll(async () => {
  closeDatabase();
  (await import('../../src/main/db/database')).closeDatabase();
  rmSync(host.dir, { recursive: true, force: true });
});
it.each(types)('%s: switch off, reopen with no other change, switch back on', async (type) => {
  await renderPanel();
  await manage(type);
  await press(toggle('停用'));
  expect(toggle('启用').getAttribute('aria-checked')).toBe('false');
  expect((await reopen()).getAll().channels).toEqual({
    ...channels,
    [type]: { ...channels[type], enabled: false },
  });
  cleanup();
  await renderPanel();
  await manage(type);
  await press(toggle('启用'));
  expect((await reopen()).getAll().channels).toEqual(channels);
});
it.each(types)(
  '%s: replacing registration must not turn a disabled channel back on',
  async (type) => {
    await api.setChannelEnabled(type, false);
    const id = crypto.randomUUID();
    await api.beginQrSetup(id, type);
    await vi.waitFor(async () => expect((await api.getQrSetup(id)).status).toBe('completed'));
    const row = (await reopen()).getAll().channels[type]!;
    expect(Object.values(row)).toContain('replacement');
    expect(row.enabled).toBe(false);
  }
);
it('wechat: credentials with no toggle retain the stored disabled state', async () => {
  await api.setChannelEnabled('wechat', false);
  store.setWechatConfig({ ...channels.wechat, enabled: undefined, botId: 'replacement' });
  expect((await reopen()).getWechatConfig()).toMatchObject({
    enabled: false,
    botId: 'replacement',
  });
});
const editors = [
  ['feishu', 'feishu-app-id', 'feishu-app-secret', 'appId'],
  ['lark', 'lark-app-id', 'lark-app-secret', 'appId'],
  ['dingtalk', 'dingtalk-client-id', 'dingtalk-client-secret', 'appKey'],
  ['wecom', 'wecom-bot-id', 'wecom-bot-secret', 'botId'],
] as const;
it.each(editors)(
  '%s: editing credentials in a stale panel cannot undo a newer disable',
  async (type, id, secret, key) => {
    await renderPanel();
    await manage(type);
    change(id, 'replacement');
    change(secret, 'updated fixture');
    if (type === 'dingtalk') change('dingtalk-robot-code', 'local-robot');
    expect((await api.setChannelEnabled(type, false)).success).toBe(true);
    await click(type === 'lark' ? '保存' : '保存配置');
    const row = (await reopen()).getAll().channels[type]!;
    expect(row).toMatchObject({
      [key]: 'replacement',
      [type === 'wecom' ? 'secret' : 'appSecret']: 'updated fixture',
      enabled: false,
    });
    if (type === 'dingtalk') expect(row).toMatchObject({ robotCode: 'local-robot' });
    cleanup();
    await renderPanel();
    await manage(type);
    expect(field(id).value).toBe('replacement');
    expect(toggle('启用').getAttribute('aria-checked')).toBe('false');
  }
);
it.each(editors)(
  '%s: blank credentials never replace a saved configuration',
  async (type, id, secret) => {
    await renderPanel();
    await manage(type);
    change(id, '   ');
    change(secret, '   ');
    if (type === 'lark') expect(button('保存').disabled).toBe(true);
    else {
      await click('保存配置');
      expect(showToast).toHaveBeenCalledWith('error', expect.any(String));
    }
    expect(screen.queryByRole('dialog')).not.toBeNull();
    expect((await reopen()).getAll().channels).toEqual(channels);
  }
);
it('lark: switching app identity discards the old room and user grants', async () => {
  await renderPanel();
  await manage('lark');
  change('lark-app-id', 'different');
  await click('保存');
  const row = (await reopen()).getAll().channels.lark!;
  expect(row.appId).toBe('different');
  expect(row.groups).toBeUndefined();
  expect(row.dm).toEqual({ policy: 'pairing' });
});
it('lark: invalid submit does not run even when submitted by the form', async () => {
  await renderPanel();
  await manage('lark');
  change('lark-app-secret', '');
  expect(button('保存').disabled).toBe(true);
  await act(async () => {
    fireEvent.submit(button('保存').closest('form')!);
  });
  expect((await reopen()).getAll().channels).toEqual(channels);
});
it('wecom: invalid webhook is rejected, correction retains the disabled state on disk', async () => {
  await api.setChannelEnabled('wecom', false);
  await renderPanel();
  await manage('wecom');
  await press(screen.getByText('Webhook 模式'));
  change('wecom-webhook-token', 'local');
  change('wecom-webhook-aes-key', 'too-short');
  await click('保存配置');
  expect(showToast).toHaveBeenCalledWith('error', expect.any(String));
  expect((await reopen()).getWecomConfig()).toEqual({ ...channels.wecom, enabled: false });
  change('wecom-webhook-aes-key', 'x'.repeat(43));
  await click('保存配置');
  expect((await reopen()).getWecomConfig()).toMatchObject({
    enabled: false,
    receiveMode: 'webhook',
    webhookToken: 'local',
    webhookEncodingAESKey: 'x'.repeat(43),
  });
});
it.each([
  ['remote.setChannelEnabled', 'unknown', true],
  ['remote.setChannelEnabled', 'wechat', 'false'],
  ['remote.updateFeishuConfig', channels.dingtalk],
  ['remote.updateDingtalkConfig', { ...channels.dingtalk, dm: { policy: 'bad' } }],
  ['remote.updateWecomConfig', { ...channels.wecom, enabled: 1 }],
] as const)('invalid IPC %s rejects without touching any channel', async (key, ...args) => {
  await expect(host.invoke(key, ...args)).rejects.toThrow();
  expect((await reopen()).getAll().channels).toEqual(channels);
});
it('lark: same application retains user and room permissions; failed write keeps the edit', async () => {
  await api.setChannelEnabled('lark', false);
  await renderPanel();
  await manage('lark');
  change('lark-app-secret', 'new fixture');
  vi.spyOn(store, 'setFeishuConfig').mockImplementationOnce(() => {
    throw new Error('disk unavailable');
  });
  await click('保存');
  expect(showToast).toHaveBeenCalledWith('error', '保存失败');
  expect(field('lark-app-secret').value).toBe('new fixture');
  expect(store.getAll().channels.lark?.appSecret).toBe(placeholder);
  await click('保存');
  expect((await reopen()).getAll().channels.lark).toMatchObject({
    ...channels.lark,
    appSecret: 'new fixture',
    enabled: false,
  });
});
it.each(types)('%s: failed toggle reverts to authoritative state, retry persists', async (type) => {
  await renderPanel();
  await manage(type);
  vi.spyOn(store, 'setChannelEnabled').mockImplementationOnce(() => {
    throw new Error('disk unavailable');
  });
  await press(toggle('停用'));
  expect(showToast).toHaveBeenCalledWith('error', 'disk unavailable');
  expect(toggle('停用').getAttribute('aria-checked')).toBe('true');
  expect(store.getAll().channels[type]?.enabled).toBe(true);
  await press(toggle('停用'));
  expect((await reopen()).getAll().channels[type]?.enabled).toBe(false);
});
it.each(['feishu', 'dingtalk', 'wecom'] as const)(
  '%s: change connection mode, toggle tunnel, discard tunnel change on returning to long connection',
  async (type) => {
    await renderPanel();
    await manage(type);
    await press(screen.getByText('Webhook 模式'));
    await press(toggle('使用内置 ngrok'));
    fireEvent.change(screen.getByPlaceholderText('ngrok authtoken'), {
      target: { value: placeholder },
    });
    await press(screen.getByText(type === 'dingtalk' ? 'Stream 长连接' : '长连接模式'));
    expect(screen.queryByPlaceholderText('ngrok authtoken')).toBeNull();
    await click('保存配置');
    const latest = (await reopen()).getAll();
    expect(latest.gateway.tunnel).toBeUndefined();
    expect(latest.channels[type]).toMatchObject(
      type === 'feishu'
        ? { useWebSocket: true }
        : { receiveMode: type === 'dingtalk' ? 'stream' : 'websocket' }
    );
  }
);
it('wechat: scan from management, expired retry, close cleans up both sessions without writing', async () => {
  const remote = (window as unknown as { electronAPI: { remote: typeof api } }).electronAPI.remote;
  const begin = vi
    .spyOn(remote, 'beginQrSetup')
    .mockImplementation(async (id) => ({ id, status: 'expired' as const }));
  const cancel = vi.spyOn(remote, 'cancelQrSetup').mockResolvedValue(undefined);
  await renderPanel();
  await manage('wechat');
  await click('扫码配置');
  expect(screen.getByRole('status').textContent).toContain('过期');
  expect(screen.queryByText('手动配置已有应用')).toBeNull();
  await click('刷新二维码');
  await click('关闭');
  expect(begin.mock.calls.map((c) => c[1])).toEqual(['wechat', 'wechat']);
  expect(new Set(begin.mock.calls.map((c) => c[0])).size).toBe(2);
  expect(cancel.mock.calls.map((c) => c[0])).toEqual(begin.mock.calls.map((c) => c[0]));
  expect((await reopen()).getAll().channels).toEqual(channels);
});
it('lark: new setup from list, manual fallback and required fields', async () => {
  store.reset();
  const remote = (window as unknown as { electronAPI: { remote: typeof api } }).electronAPI.remote;
  vi.spyOn(remote, 'beginQrSetup').mockImplementation(async (id) => ({
    id,
    status: 'denied' as const,
  }));
  await renderPanel();
  await manage('lark', '配置');
  expect(screen.getByRole('status').textContent).toContain('授权未完成');
  await click('手动配置已有应用');
  expect(button('保存').disabled).toBe(true);
  change('lark-app-id', 'created');
  expect(button('保存').disabled).toBe(true);
  change('lark-app-secret', placeholder);
  await click('保存');
  expect((await reopen()).getAll().channels).toEqual({
    lark: {
      type: 'lark',
      enabled: true,
      appId: 'created',
      appSecret: placeholder,
      useWebSocket: true,
      dm: { policy: 'pairing' },
    },
  });
});
it.each(['feishu', 'wecom', 'dingtalk'] as const)(
  '%s: save edited tunnel from Webhook without overwriting unrelated gateway fields',
  async (type) => {
    await renderPanel();
    await manage(type);
    await press(screen.getByText('Webhook 模式'));
    await press(toggle('使用内置 ngrok'));
    fireEvent.change(screen.getByPlaceholderText('ngrok authtoken'), {
      target: { value: placeholder },
    });
    if (type === 'wecom') {
      change('wecom-webhook-token', 'local');
      change('wecom-webhook-aes-key', 'x'.repeat(43));
    }
    store.setGatewayConfig({ defaultWorkingDirectory: '/changed' });
    await click('保存配置');
    const saved = (await reopen()).getAll();
    expect(saved.gateway).toMatchObject({
      enabled: false,
      defaultWorkingDirectory: '/changed',
      tunnel: { enabled: true, type: 'ngrok', ngrok: { authToken: placeholder } },
    });
    expect(saved.channels[type]).toMatchObject(
      type === 'feishu' ? { useWebSocket: false } : { receiveMode: 'webhook' }
    );
  }
);
it.each(['feishu', 'wecom', 'dingtalk'] as const)(
  '%s: invalid empty tunnel token blocks the entire channel save',
  async (type) => {
    await renderPanel();
    await manage(type);
    await press(screen.getByText('Webhook 模式'));
    await press(toggle('使用内置 ngrok'));
    if (type === 'wecom') {
      change('wecom-webhook-token', 'local');
      change('wecom-webhook-aes-key', 'x'.repeat(43));
    }
    const before = store.getAll();
    await click('保存配置');
    expect((await reopen()).getAll()).toEqual(before);
    expect(showToast).toHaveBeenCalledWith('error', expect.any(String));
  }
);
it.each([
  ['remote.updateFeishuConfig', { ...channels.lark, appSecret: ' ' }],
  ['remote.updateDingtalkConfig', { ...channels.dingtalk, appKey: '' }],
  ['remote.updateWecomConfig', { ...channels.wecom, botId: ' ' }],
  [
    'remote.updateWecomConfig',
    {
      ...channels.wecom,
      receiveMode: 'webhook',
      webhookToken: 'local',
      webhookEncodingAESKey: 'short',
    },
  ],
] as const)('incomplete credentials in %s fail before writing', async (key, payload) => {
  await expect(host.invoke(key, payload)).rejects.toThrow('Invalid IPC input');
  expect((await reopen()).getAll().channels).toEqual(channels);
});
it.each(types)(
  '%s: envelope type selects exactly one persisted slot; enabled is independent of the credentials',
  async (type) => {
    const first = store.getChannelConfig(type)!;
    expect(first).toEqual({ type, enabled: true, config: channels[type] });
    store.saveChannelConfig({ ...first, enabled: false });
    const second = await reopen();
    expect(second.getChannelConfig(type)).toEqual({
      type,
      enabled: false,
      config: { ...channels[type], enabled: false },
    });
    expect(second.getAll().channels).toEqual({
      ...channels,
      [type]: { ...channels[type], enabled: false },
    });
    const changed = { ...channels[type], dm: { policy: 'pairing' as const } };
    second.saveChannelConfig({ type, enabled: false, config: changed });
    const third = await reopen();
    expect(third.getChannelConfig(type)).toEqual({
      type,
      enabled: false,
      config: { ...changed, enabled: false },
    });
    expect(third.getAll().channels).toEqual({
      ...channels,
      [type]: { ...changed, enabled: false },
    });
  }
);
it.each(types)(
  '%s: envelope mismatch, invalid flag, missing payload and absent slot cannot switch or overwrite other slots',
  async (type) => {
    const first = store.getChannelConfig(type)!;
    expect(() =>
      store.saveChannelConfig({ ...first, type: type === 'lark' ? 'feishu' : 'lark' })
    ).toThrow('Invalid channel');
    expect(() => store.saveChannelConfig({ ...first, enabled: 'false' as never })).toThrow(
      'Invalid channel'
    );
    expect(() => store.saveChannelConfig({ ...first, config: undefined as never })).toThrow(
      'Invalid channel'
    );
    expect((await reopen()).getAll().channels).toEqual(channels);
    store.reset();
    expect(store.getChannelConfig(type)).toBeUndefined();
    expect((await api.setChannelEnabled(type, true)).success).toBe(false);
    expect((await reopen()).getAll().channels).toEqual({});
  }
);
it('discarding a Webhook edit cannot configure a tunnel for another channel, even when saving a different Webhook', async () => {
  await renderPanel();
  await manage('feishu');
  await press(screen.getByText('Webhook 模式'));
  await press(toggle('使用内置 ngrok'));
  fireEvent.change(screen.getByPlaceholderText('ngrok authtoken'), {
    target: { value: placeholder },
  });
  await click('关闭');
  await manage('dingtalk');
  await press(screen.getByText('Webhook 模式'));
  expect(toggle('使用内置 ngrok').getAttribute('aria-checked')).toBe('false');
  await click('保存配置');
  const after = (await reopen()).getAll();
  expect(after.gateway.tunnel).toBeUndefined();
  expect(after.channels.dingtalk?.receiveMode).toBe('webhook');
});
it.each(types)(
  '%s: corrupt persisted type or flag fails closed on toggle without replacing a neighboring channel',
  async (type) => {
    for (const patch of [{ enabled: 'false' }, { type: type === 'feishu' ? 'lark' : 'feishu' }]) {
      const remote = settingsStore.read('remote');
      Object.assign(remote.channels[type]!, patch);
      settingsStore.write('remote', remote);
      const before = store.getAll();
      expect((await api.setChannelEnabled(type, false)).success).toBe(false);
      const next = await reopen();
      expect(() => next.getChannelConfig(type)).toThrow('Invalid stored');
      expect(next.getAll()).toEqual(before);
    }
  }
);
it('combined channel and tunnel edit fails as one write, then retries once and preserves paired users', async () => {
  const paired = {
    userId: 'local-only',
    channelType: 'lark' as const,
    pairedAt: 1,
    lastActiveAt: 2,
  };
  store.addPairedUser(paired);
  const before = store.getAll();
  const write = vi.spyOn(settingsStore, 'write').mockImplementationOnce(() => {
    throw new Error('offline disk failure');
  });
  const edit = () =>
    api.updateFeishuConfig(
      { ...channels.feishu, appId: 'replacement', useWebSocket: false },
      { tunnel: { type: 'ngrok', enabled: true, ngrok: { authToken: placeholder, region: 'us' } } }
    );
  expect((await edit()).success).toBe(false);
  expect(write).toHaveBeenCalledTimes(1);
  expect((await reopen()).getAll()).toEqual(before);
  expect((await edit()).success).toBe(true);
  expect(write).toHaveBeenCalledTimes(2);
  const next = await reopen();
  expect(next.getPairedUsers()).toEqual([paired]);
  expect(next.getAll().channels).toEqual({
    ...channels,
    feishu: { ...channels.feishu, appId: 'replacement', useWebSocket: false },
  });
  expect(next.getAll().gateway).toEqual({
    ...before.gateway,
    tunnel: { type: 'ngrok', enabled: true, ngrok: { authToken: placeholder, region: 'us' } },
  });
});
