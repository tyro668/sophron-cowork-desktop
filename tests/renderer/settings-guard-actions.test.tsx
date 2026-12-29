// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { vi, expect, it, beforeEach, afterEach } from 'vitest';
import i18n from './i18n-test';
import { SettingsAPI } from '../../src/renderer/components/settings/SettingsAPI';
import { SettingsAnalysisSpace } from '../../src/renderer/components/settings/SettingsAnalysisSpace';
import { CodexAuthCard } from '../../src/renderer/components/settings/CodexAuthCard';
import { ApiConfigSetManager } from '../../src/renderer/components/ApiConfigSetManager';
import { ConfirmDialogProvider } from '../../src/renderer/components/ConfirmDialog';
import { useAppStore } from '../../src/renderer/store';
const { client, state } = vi.hoisted(() => ({
  client: {
    save: vi.fn(),
    codexAuthStatus: vi.fn(),
    codexLogin: vi.fn(),
    codexImportCli: vi.fn(),
    codexLogout: vi.fn(),
    codexSubmitLoginCode: vi.fn(),
  },
  state: vi.fn(),
}));
vi.mock('../../src/renderer/features/config/api/config-client', () => ({ configClient: client }));
vi.mock('../../src/renderer/hooks/useApiConfigState', () => ({ useApiConfigState: state }));
vi.mock('../../src/renderer/utils/toast', () => ({ showToast: vi.fn() }));
const list = vi.fn(),
  promptEvent = vi.fn(),
  navigate = vi.fn();
const init = useAppStore.getState();
const setA = { id: 'a', name: '北区', provider: 'custom' },
  setB = { ...setA, id: 'b', name: '南区' };
const t = (k: string) => String(i18n.t(k));
const button = (k: string) => screen.getByRole('button', { name: t(k) }) as HTMLButtonElement;
const field = (k: string) => document.getElementById(k) as HTMLInputElement;
const change = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el);
  });
};
function setup() {
  return {
    provider: 'custom',
    presets: {},
    customProtocol: 'openai',
    apiKey: '',
    baseUrl: '',
    model: 'a',
    customModel: '',
    useCustomModel: true,
    modelOptions: [],
    contextWindow: '',
    maxTokens: '',
    commonProviderSetups: [],
    configSets: [setA, setB],
    activeConfigSetId: 'a',
    selectedConfigSetId: 'b',
    currentConfigSet: setB,
    requiresApiKey: true,
    setApiKey: vi.fn(),
    setBaseUrl: vi.fn(),
    setContextWindow: vi.fn(),
    setMaxTokens: vi.fn(),
    setCustomModel: vi.fn(),
    toggleCustomModel: vi.fn(),
    setEnableThinking: vi.fn(),
    setThinkingLevel: vi.fn(),
    handleSave: vi.fn(),
    handleDiagnose: vi.fn(),
    changeProtocol: vi.fn(),
    requestSelectConfigSet: vi.fn(),
    requestConfigSetSwitch: vi.fn(),
    requestCreateBlankConfigSet: vi.fn(),
    renameConfigSet: vi.fn(),
    deleteConfigSet: vi.fn(),
    cancelPendingConfigSetAction: vi.fn(),
    saveAndContinuePendingConfigSetAction: vi.fn(),
    discardAndContinuePendingConfigSetAction: vi.fn(),
  };
}
const view = () => (
  <ConfirmDialogProvider>
    <SettingsAPI />
  </ConfirmDialogProvider>
);
beforeEach(async () => {
  vi.resetAllMocks();
  await i18n.changeLanguage('zh');
  useAppStore.setState({ appConfig: null, navigateToCloudSpace: navigate });
  vi.stubGlobal('electronAPI', {
    data: { listCloudSpaces: list },
    config: { onCodexLoginPrompt: promptEvent },
  });
  client.codexAuthStatus.mockResolvedValue({ connected: false });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  useAppStore.setState(init, true);
});
it('W10 模型参数分流，空凭据不能诊断或保存，切换方案恢复遮盖', async () => {
  const s = setup();
  state.mockReturnValue(s);
  const r = render(view());
  for (const k of ['api.testConnection', 'api.saveSettings']) expect(button(k).disabled).toBe(true);
  for (const [id, value, op] of [
    ['key', 'placeholder', s.setApiKey],
    ['base-url', 'https://example.invalid', s.setBaseUrl],
    ['context-window', '48000', s.setContextWindow],
    ['max-tokens', '500', s.setMaxTokens],
  ] as const) {
    change(field(`api-${id}-input`), value);
    expect(op).toHaveBeenCalledWith(value);
  }
  await click(button('api.showApiKey'));
  expect(field('api-key-input').type).toBe('text');
  state.mockReturnValue({
    ...s,
    apiKey: 'placeholder',
    selectedConfigSetId: 'a',
    currentConfigSet: setA,
  });
  r.rerender(view());
  expect(field('api-key-input').type).toBe('password');
  await click(button('api.testConnection'));
  await click(button('api.saveSettings'));
  expect(s.handleDiagnose).toHaveBeenCalledOnce();
  expect(s.handleSave).toHaveBeenCalledOnce();
  const levels = screen.getAllByRole('radio');
  await click(levels[3]);
  expect(s.setThinkingLevel).toHaveBeenCalledWith('high');
  await click(levels[0]);
  expect(s.setEnableThinking).toHaveBeenLastCalledWith(false);
});
it('W11 方案重命名中文组词 Enter / Esc 不能误提交或放弃', async () => {
  const s = setup();
  state.mockReturnValue(s);
  render(view());
  await click(button('api.renameSet'));
  const input = screen.getByLabelText(t('api.currentSetName'));
  change(input, '  新方案  ');
  for (const key of ['Enter', 'Escape']) fireEvent.keyDown(input, { key, isComposing: true });
  expect(s.renameConfigSet).not.toHaveBeenCalled();
  expect(input.isConnected).toBe(true);
  await click(button('api.confirmRename'));
  expect(s.renameConfigSet).toHaveBeenCalledWith('b', '新方案');
});
it('W12 保存中禁止设为默认、新建、改名；保存结束操作指向当前方案', async () => {
  const s = setup();
  state.mockReturnValue({ ...s, isSaving: true });
  const r = render(view());
  const keys = ['api.setAsDefaultSet', 'api.newSet', 'api.renameSet'];
  for (const k of keys) expect(button(k).disabled).toBe(true);
  state.mockReturnValue(s);
  r.rerender(view());
  for (const k of keys) await click(button(k));
  expect(s.requestConfigSetSwitch).toHaveBeenCalledWith('b');
  expect(s.requestCreateBlankConfigSet).toHaveBeenCalledOnce();
  expect(screen.getByLabelText(t('api.currentSetName'))).toBeTruthy();
});
it.each(['common.cancel', 'api.saveAndContinue', 'api.discardAndContinue'])(
  'W13 未保存切换 %s 精确分流',
  async (k) => {
    const s = setup();
    state.mockReturnValue({
      ...s,
      pendingConfigSetAction: { type: 'select', setId: 'a' },
      pendingConfigSet: setA,
    });
    render(view());
    expect(button('api.saveSettings').disabled).toBe(true);
    await click(button(k));
    expect(
      [
        s.cancelPendingConfigSetAction,
        s.saveAndContinuePendingConfigSetAction,
        s.discardAndContinuePendingConfigSetAction,
      ].map((fn) => fn.mock.calls.length)
    ).toEqual(
      ['common.cancel', 'api.saveAndContinue', 'api.discardAndContinue'].map((x) => Number(x === k))
    );
  }
);
it.each(['inline', 'sidebar'] as const)('W14 兼容 %s 选中与新增，保存互锁', async (variant) => {
  const s = setup();
  const panel = (saving: boolean) => (
    <ConfirmDialogProvider>
      <ApiConfigSetManager
        {...(s as never as React.ComponentProps<typeof ApiConfigSetManager>)}
        variant={variant}
        isSaving={saving}
        onSelectSet={s.requestSelectConfigSet}
        onRequestCreateBlankSet={s.requestCreateBlankConfigSet}
      />
    </ConfirmDialogProvider>
  );
  const r = render(panel(false));
  await click(screen.getByText('北区'));
  await click(button('api.newSet'));
  expect(s.requestSelectConfigSet).toHaveBeenCalledWith('a');
  expect(s.requestCreateBlankConfigSet).toHaveBeenCalledOnce();
  r.rerender(panel(true));
  expect(button('api.newSet').disabled).toBe(true);
  expect(screen.getByText('北区').closest('button')?.disabled).toBe(true);
});
it('W14b 取消默认前存在未保存修改时显示取消默认专用提示', () => {
  const s = setup();
  state.mockReturnValue({
    ...s,
    activeConfigSetId: 'b',
    pendingConfigSetAction: { type: 'switch', targetSetId: '' },
    pendingConfigSet: null,
  });
  render(view());
  expect(screen.getByText(t('api.unsavedUnsetDefaultPrompt'))).toBeTruthy();
  expect(button('api.unsetDefaultSet')).toBeTruthy();
});
it('W14c 删除所有方案后显示空态，可直接新建方案', async () => {
  const s = setup();
  state.mockReturnValue({
    ...s,
    configSets: [],
    activeConfigSetId: '',
    selectedConfigSetId: '',
    currentConfigSet: null,
  });
  render(view());
  expect(screen.getByText(t('api.noConfigSets'))).toBeTruthy();
  await click(button('api.newSet'));
  expect(s.requestCreateBlankConfigSet).toHaveBeenCalledOnce();
});
it('W15 分析空间测试不保存，连接失败保留输入，重试、取消、查看、断开分离', async () => {
  const origin = 'https://example.invalid';
  client.save
    .mockRejectedValueOnce(Error('offline'))
    .mockImplementation(async (config) => ({ config }));
  list.mockResolvedValue({ spaces: [] });
  render(<SettingsAnalysisSpace />);
  change(field('analysis-space-api-origin'), origin);
  change(field('analysis-space-api-key'), 'placeholder');
  await click(button('api.showApiKey'));
  expect(field('analysis-space-api-key').type).toBe('text');
  await click(button('api.hideApiKey'));
  await click(button('analysisSpace.testConnection'));
  expect(list).toHaveBeenCalledOnce();
  expect(client.save).not.toHaveBeenCalled();
  await click(button('analysisSpace.connect'));
  expect(field('analysis-space-api-origin').value).toBe(origin);
  await click(button('analysisSpace.connect'));
  expect(field('analysis-space-api-origin')).toBeNull();
  await click(button('analysisSpace.changeConnection'));
  change(field('analysis-space-api-origin'), 'https://other.invalid');
  await click(button('common.cancel'));
  expect(screen.getByText(origin)).toBeTruthy();
  await click(button('analysisSpace.viewAnalysisSpace'));
  expect(navigate).toHaveBeenCalledOnce();
  await click(button('analysisSpace.disconnect'));
  expect(client.save).toHaveBeenCalledTimes(3);
  expect(client.save.mock.calls[2][0].personalAnalysis.apiKey).toBe('');
});
it('W16 分析空间连接测试中锁定地址和凭据，避免迟到结果误指向新输入', async () => {
  let done!: (r: unknown) => void;
  list.mockImplementation(
    () =>
      new Promise((r) => {
        done = r;
      })
  );
  render(<SettingsAnalysisSpace />);
  change(field('analysis-space-api-origin'), 'https://example.invalid');
  change(field('analysis-space-api-key'), 'placeholder');
  await click(button('analysisSpace.testConnection'));
  for (const key of ['origin', 'key'])
    expect(field('analysis-space-api-' + key).disabled).toBe(true);
  expect(button('analysisSpace.connect').disabled).toBe(true);
  await act(async () => done({ spaces: [] }));
  expect(field('analysis-space-api-key').disabled).toBe(false);
  expect(client.save).not.toHaveBeenCalled();
});
it('W17 模拟授权导入后不被旧状态覆盖，退出后不接受过期提示', async () => {
  let done!: (v: unknown) => void;
  client.codexAuthStatus.mockImplementationOnce(
    () =>
      new Promise((r) => {
        done = r;
      })
  );
  client.codexImportCli.mockResolvedValue({
    success: true,
    status: { connected: true, source: 'cli' },
  });
  client.codexLogout.mockResolvedValue({ success: true, status: { connected: false } });
  render(<CodexAuthCard />);
  await click(button('api.codexRedetect'));
  expect(button('api.codexLogout')).toBeTruthy();
  await act(async () => done({ connected: false }));
  await click(button('api.codexLogout'));
  expect(button('api.codexLogin')).toBeTruthy();
  act(() => promptEvent.mock.calls[0][0]({ requestId: 'stale' }));
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(client.codexSubmitLoginCode).not.toHaveBeenCalled();
});
it('W18 模拟授权只把本次非空输入交给本次请求，结束后清除', async () => {
  let done!: (v: unknown) => void;
  client.codexLogin.mockImplementation(
    () =>
      new Promise((r) => {
        done = r;
      })
  );
  client.codexSubmitLoginCode.mockResolvedValue({ success: true });
  render(<CodexAuthCard />);
  await click(button('api.codexLogin'));
  expect(button('api.codexRedetect').disabled).toBe(true);
  act(() => promptEvent.mock.calls[0][0]({ requestId: 'test-only' }));
  const btn = button('api.codexManualCodeSubmit');
  expect(btn.disabled).toBe(true);
  change(screen.getByRole('textbox'), ' sample ');
  await click(btn);
  expect(client.codexSubmitLoginCode).toHaveBeenCalledWith({
    requestId: 'test-only',
    code: 'sample',
  });
  await act(async () => done({ success: false, status: { connected: false } }));
  await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
  expect(client.codexLogin).toHaveBeenCalledOnce();
});
