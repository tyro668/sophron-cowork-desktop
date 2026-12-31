import { afterAll, expect, it, vi } from 'vitest';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { ConfigStore } from '../src/main/config/config-store';
import { closeDatabase } from '../src/main/db/database';
import type { GatewayConfig, RemoteConfig, TunnelConfig } from '../src/shared/contracts/remote';

// Only the Electron host and the logger are replaced. No controller, provider,
// connector or process is started: these are storage tests with inert data.
const dir = await vi.hoisted(async () => {
  const { mkdtempSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  return mkdtempSync(join(tmpdir(), 'jiusi-field-test-'));
});
vi.mock('electron', () => {
  const app = { name: 'QA', getPath: () => dir, getVersion: () => '1.0.0' };
  const ipcMain = { on: vi.fn() };
  return { app, ipcMain, default: { app, ipcMain } };
});
vi.mock('../src/main/utils/logger', () => ({ log: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }));
afterAll(async () => {
  closeDatabase();
  (await import('../src/main/db/database')).closeDatabase();
  rmSync(dir, { recursive: true, force: true });
});
const placeholder = '(not a credential)';
const url = 'https://qa.invalid';
it('MemoryRuntimeConfig: reopens both model records and evaluation options independently', () => {
  const llm = {
    inheritFromActive: false,
    provider: 'custom',
    customProtocol: 'openai',
    apiKey: placeholder,
    baseUrl: url,
    model: 'qa-chat',
    timeoutMs: 16000,
  } as const;
  const memoryRuntime = {
    llm,
    embedding: { ...llm, model: 'qa-embedding', timeoutMs: 26000 },
    useEmbedding: true,
    maxNavSteps: 3,
    ingestionConcurrency: 4,
    storageRoot: join(dir, 'm'),
    evalEnabled: true,
    evalWorkspaces: ['local'],
    evalMaxRounds: 7,
    evalArtifactsRoot: join(dir, 'eval'),
    promptIterationRounds: 2,
  };
  new ConfigStore().update({ memoryEnabled: true, memoryRuntime });
  expect(new ConfigStore().getAll()).toMatchObject({ memoryEnabled: true, memoryRuntime });
  new ConfigStore().update({ memoryEnabled: false });
  expect(new ConfigStore().getAll()).toMatchObject({ memoryEnabled: false, memoryRuntime });
});
it('MemoryRuntimeConfig: clamps navigation, concurrency, rounds and model timeout on disk', () => {
  const store = new ConfigStore();
  const original = store.get('memoryRuntime');
  store.update({
    memoryRuntime: {
      ...original,
      llm: { ...original.llm, timeoutMs: 1 },
      maxNavSteps: 20,
      ingestionConcurrency: 0,
      evalMaxRounds: 101,
    },
  });
  expect(new ConfigStore().get('memoryRuntime')).toMatchObject({
    maxNavSteps: 4,
    ingestionConcurrency: 1,
    evalMaxRounds: 100,
    llm: { timeoutMs: 5000 },
  });
});
it('ProviderProfile: restores selected custom protocol, independent limits and thinking effort', () => {
  const profile = {
    apiKey: placeholder,
    baseUrl: url,
    model: 'qa-chat',
    contextWindow: 64000,
    maxTokens: 4096,
  };
  const selection = {
    provider: 'custom',
    customProtocol: 'openai',
    enableThinking: true,
    thinkingLevel: 'high',
    activeProfileKey: 'custom:openai',
    profiles: { 'custom:openai': profile },
  } as const;
  const store = new ConfigStore();
  store.update(selection);
  const reloaded = new ConfigStore().getAll();
  expect(reloaded).toMatchObject({ ...selection, ...profile });
  const active = reloaded.configSets.find((s) => s.id === reloaded.activeConfigSetId);
  expect(active).toMatchObject({
    ...selection,
    id: store.get('activeConfigSetId'),
    name: expect.any(String),
    updatedAt: expect.any(String),
  });
});
it('AppConfig: keeps workspace, skill path, built-in model and disconnected analysis without contacting a service', () => {
  const opts = {
    globalSkillsPath: join(dir, 'skills'),
    defaultWorkdir: dir,
    builtinLlmModel: 'qa-built-in',
    sandboxEnabled: true,
    personalAnalysis: {
      apiOrigin: url,
      apiKey: placeholder,
      connectionStatus: 'disconnected' as const,
    },
  };
  new ConfigStore().update(opts);
  const reloaded = new ConfigStore().getAll();
  expect(reloaded).toMatchObject(opts);
  expect(reloaded.personalAnalysis.updatedAt).toBeGreaterThan(0);
});
async function reopenMcp() {
  (await import('../src/main/db/database')).closeDatabase();
  vi.resetModules();
  return (await import('../src/main/mcp/mcp-config-store')).mcpConfigStore;
}
it.each(['stdio', 'sse', 'streamable-http'] as const)(
  'McpServerConfig: reopen, rename and delete %s without starting it',
  async (type) => {
    const config = {
      name: 'first',
      id: 'qa-' + type,
      type,
      enabled: false,
      ...(type === 'stdio'
        ? {
            args: ['two words', '', '"quoted"'],
            command: 'local-qa',
            env: { QA: 'true' },
            cwd: dir,
          }
        : { url, headers: { 'X-QA': 'demo' } }),
    };
    (await reopenMcp()).saveServer(config);
    expect(existsSync(join(dir, 'data', 'cowork.db'))).toBe(true);
    const store = await reopenMcp();
    expect(store.getServer(config.id)).toStrictEqual(config);
    const renamed = { ...config, name: 'renamed' };
    store.saveServer(renamed);
    const next = await reopenMcp();
    expect(next.getServers()).toEqual([renamed]);
    next.deleteServer(config.id);
    expect((await reopenMcp()).getServer(config.id)).toBeUndefined();
  }
);
async function reopenRemote() {
  (await import('../src/main/db/database')).closeDatabase();
  vi.resetModules();
  return (await import('../src/main/remote/remote-config-store')).remoteConfigStore;
}
const tunnels: TunnelConfig[] = [
  {
    enabled: false,
    type: 'frp',
    frp: { serverAddr: '127.0.0.1', serverPort: 8080, token: placeholder, subdomain: 'qa' },
  },
  { enabled: false, type: 'ngrok', ngrok: { authToken: placeholder, region: 'eu' } },
  { enabled: false, type: 'cloudflare', cloudflare: { tunnelToken: placeholder } },
];
it.each(tunnels)(
  'GatewayConfig: preserves $type tunnel, auth policy and local binding on partial edits',
  async (tunnel) => {
    const gateway: GatewayConfig = {
      enabled: false,
      bind: '127.0.0.1',
      port: 38080,
      auth: {
        mode: 'allowlist',
        token: placeholder,
        allowlist: ['feishu:local'],
        requirePairing: true,
      },
      autoApproveSafeTools: false,
      defaultWorkingDirectory: dir,
      tunnel,
    };
    const store = await reopenRemote();
    store.setGatewayConfig(gateway);
    expect(store.getPath()).toBe(join(dir, 'data', 'cowork.db'));
    const next = await reopenRemote();
    expect(next.getGatewayConfig()).toEqual(gateway);
    next.setGatewayConfig({ port: 38081 });
    expect((await reopenRemote()).getAll().gateway).toEqual({ ...gateway, port: 38081 });
  }
);
const policy = {
  dm: { policy: 'allowlist' as const, allowFrom: ['member'] },
  groups: { room: { requireMention: true, allowFrom: ['leader'] } },
};
const bot = { ...policy, enabled: false, defaultGroupSettings: { requireMention: true } };
const feishu = {
  ...bot,
  appId: 'qa',
  appSecret: placeholder,
  verificationToken: placeholder,
  encryptKey: placeholder,
  useWebSocket: true,
};
const channels = {
  feishu: { ...feishu, type: 'feishu' },
  lark: { ...feishu, type: 'lark', appId: 'other' },
  dingtalk: {
    ...bot,
    type: 'dingtalk',
    receiveMode: 'stream',
    appKey: 'qa',
    appSecret: placeholder,
    robotCode: 'local',
  },
  wecom: {
    ...bot,
    type: 'wecom',
    receiveMode: 'websocket',
    botId: 'qa',
    secret: placeholder,
    wsUrl: 'wss://qa.invalid',
    webhookToken: placeholder,
    webhookEncodingAESKey: placeholder,
  },
  wechat: {
    ...policy,
    type: 'wechat',
    enabled: false,
    botId: 'qa',
    baseUrl: url,
    botToken: placeholder,
    userId: 'qa',
    puppet: 'wechaty-puppet-wechat',
    puppetToken: placeholder,
  },
  telegram: { ...policy, type: 'telegram', botToken: placeholder, webhookUrl: url },
  websocket: { type: 'websocket', allowedClients: ['local'], allowAnonymous: false },
} satisfies RemoteConfig['channels'];
it('RemoteConfig: reopens seven channel records, preserving identity, delivery modes and per-room policy', async () => {
  const store = await reopenRemote();
  const gateway = store.getGatewayConfig();
  store.setFeishuConfig(channels.feishu);
  store.setFeishuConfig(channels.lark);
  store.setDingtalkConfig(channels.dingtalk);
  store.setWechatConfig(channels.wechat);
  store.setWecomConfig(channels.wecom);
  store.setTelegramConfig(channels.telegram);
  store.setWebSocketConfig(channels.websocket);
  const next = await reopenRemote();
  expect(next.getAll()).toMatchObject({ gateway, channels });
  next.setChannelEnabled('feishu', true);
  expect((await reopenRemote()).getAll()).toMatchObject({
    gateway,
    channels: { ...channels, feishu: { ...channels.feishu, enabled: true } },
  });
});
it('ProviderProfile: direct token limit edits only affect their target, never leak across switches', () => {
  const store = new ConfigStore();
  const id = store.get('activeConfigSetId');
  const limits = { contextWindow: 36000, maxTokens: 2300 };
  store.update(limits);
  expect(new ConfigStore().getRuntimeConfigForSet(id)).toMatchObject(limits);
  const another = store
    .createSet({ name: 'Other', mode: 'blank' })
    .configSets.find((s) => s.name === 'Other')!;
  expect(another.isSystem).toBe(false);
  store.updateSet({
    id: another.id,
    updates: { provider: 'custom', customProtocol: 'openai', maxTokens: 7100 },
  });
  expect(new ConfigStore().getAll()).toMatchObject(limits);
  const switched = store.switchSet({ id: another.id });
  expect(switched.maxTokens).toBe(7100);
  expect(switched.contextWindow).toBeUndefined();
  expect(new ConfigStore().getRuntimeConfigForSet(another.id)?.maxTokens).toBe(7100);
  store.set('contextWindow', 48000);
  expect(new ConfigStore().get('contextWindow')).toBe(48000);
  expect(store.switchSet({ id })).toMatchObject(limits);
  expect(new ConfigStore().getAll()).toMatchObject({ ...limits, activeConfigSetId: id });
});
