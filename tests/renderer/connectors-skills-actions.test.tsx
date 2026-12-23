// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor, act } from '@testing-library/react';
import { beforeEach, afterEach, describe, it, vi, expect } from 'vitest';
import i18n from './i18n-test';
import { McpServerForm } from '../../src/renderer/components/settings/connectors/McpServerForm';
import { ConfirmDialogProvider } from '../../src/renderer/components/ConfirmDialog';
import { useAppStore } from '../../src/renderer/store';
import { showToast } from '../../src/renderer/utils/toast';
vi.mock('../../src/renderer/utils/toast', () => ({ showToast: vi.fn() }));
const save = vi.fn(),
  cancel = vi.fn();
const button = (name: string) => screen.getByRole('button', { name });
const click = (name: string) => fireEvent.click(button(name));
const change = (el: Element, value: string) => fireEvent.change(el, { target: { value } });
const field = (key: string, value: string) =>
  change(document.getElementById('mcp-' + key + '-input')!, value);
const radio = (name: string) => fireEvent.click(screen.getByRole('radio', { name }));
const form = () => render(<McpServerForm isLoading={false} onSave={save} onCancel={cancel} />);
beforeEach(async () => {
  vi.resetAllMocks();
  await i18n.changeLanguage('zh');
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
describe('MCP 本地表单', () => {
  it.each([
    ['HTTP（Streamable）', 'streamable-http'],
    ['SSE（远程）', 'sse'],
  ])('%s 切换类型、保存停用和请求头、重新编辑并移除', async (label, type) => {
    form();
    radio('STDIO（本地）');
    field('command', 'qa');
    radio(label);
    field('name', ' QA ');
    field('url', 'https://qa.invalid/mcp');
    click('添加请求头');
    expect(button('添加').hasAttribute('disabled')).toBe(true);
    change(screen.getByPlaceholderText('Authorization'), 'X-Label');
    change(document.querySelector('input[type=password]')!, 'report');
    click('添加');
    fireEvent.click(screen.getByRole('switch'));
    click('保存设置');
    expect(save).toHaveBeenCalledTimes(1);
    const payload = save.mock.calls[0][0];
    expect(payload).toEqual({
      id: expect.stringMatching(/^mcp-/),
      name: 'QA',
      type,
      enabled: false,
      url: 'https://qa.invalid/mcp',
      headers: { 'X-Label': 'report' },
    });
    cleanup();
    render(<McpServerForm server={payload} isLoading={false} onSave={save} onCancel={cancel} />);
    expect(screen.getByRole('radio', { name: label }).getAttribute('aria-checked')).toBe('true');
    expect((document.querySelector('input[type=password]') as HTMLInputElement).value).toBe(
      'report'
    );
    click('移除');
    click('保存设置');
    expect(save.mock.calls[1][0].id).toBe(payload.id);
    expect(save.mock.calls[1][0]).not.toHaveProperty('headers');
  });
  it('本地参数与环境变量：取消草稿、提交未点添加的非空草稿，不携带远程字段', () => {
    form();
    field('name', '示例');
    field('url', 'https://qa.invalid/mcp');
    radio('STDIO（本地）');
    field('command', ' qa ');
    field('args', ' a   b ');
    click('环境变量');
    change(screen.getByPlaceholderText('API_TOKEN'), 'IGNORE');
    fireEvent.click(screen.getAllByText('取消')[0]);
    expect(cancel).not.toHaveBeenCalled();
    click('环境变量');
    expect((screen.getByPlaceholderText('API_TOKEN') as HTMLInputElement).value).toBe('');
    change(screen.getByPlaceholderText('API_TOKEN'), 'LANG');
    change(document.querySelector('input[type=password]')!, 'zh');
    click('保存设置');
    expect(save).toHaveBeenCalledWith({
      id: expect.any(String),
      name: '示例',
      type: 'stdio',
      command: 'qa',
      enabled: true,
      args: ['a', 'b'],
      env: { LANG: 'zh' },
    });
  });
  it.each([
    ['name', '名称不能为空'],
    ['url', 'URL 不能为空'],
    ['command', '命令不能为空'],
  ])('拒绝空 %s，可取消', (key, msg) => {
    form();
    field('name', 'QA');
    if (key === 'command') radio('STDIO（本地）');
    field(key, '  ');
    fireEvent.submit(screen.getByRole('form'));
    expect(showToast).toHaveBeenCalledWith('error', msg);
    expect(save).not.toHaveBeenCalled();
    click('取消');
    expect(cancel).toHaveBeenCalledOnce();
  });
  it('只重命名时保持原参数的空格、引号、空字符串与边界', () => {
    const args = ['--path', 'C:\\QA Reports\\日报', '', 'say "ok"'];
    render(
      <McpServerForm
        server={{ id: 'demo', name: 'demo', type: 'stdio', command: 'qa', args, enabled: false }}
        isLoading={false}
        onSave={save}
        onCancel={cancel}
      />
    );
    field('name', 'new');
    click('保存设置');
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ args, name: 'new', id: 'demo' }));
  });
  it('保存期间禁用保存、取消和重复提交', () => {
    render(
      <McpServerForm
        server={{ id: 'qa', name: 'qa', type: 'stdio', command: 'qa', enabled: false }}
        isLoading
        onSave={save}
        onCancel={cancel}
      />
    );
    for (const name of ['取消', '保存中...'])
      expect(button(name).hasAttribute('disabled')).toBe(true);
    fireEvent.submit(screen.getByRole('form'));
    expect(save).not.toHaveBeenCalled();
  });
});
describe('本地技能与模拟市场', () => {
  const setEnabled = vi.fn(),
    getAll = vi.fn(),
    listCatalog = vi.fn();
  async function open(more = false) {
    let enabled = true;
    getAll.mockImplementation(async () => [
      {
        id: 'reports',
        type: 'builtin',
        name: 'QA Reports',
        description: '报表',
        enabled,
        createdAt: 123,
      },
      {
        id: 'notes',
        type: 'custom',
        name: 'QA Notes',
        description: '笔记',
        enabled: true,
        createdAt: 124,
      },
      ...Array.from({ length: more ? 9 : 0 }, (_, i) => ({
        id: `extra-${i}`,
        name: `Extra ${i}`,
        type: 'builtin',
        enabled: true,
        description: '测试',
        createdAt: 130 + i,
      })),
    ]);
    setEnabled.mockImplementation(async (_id: string, v: boolean) => {
      enabled = v;
    });
    listCatalog.mockResolvedValue([]);
    vi.stubGlobal('electronAPI', {
      platform: 'linux',
      skills: { getAll, setEnabled, getUsageCounts: async () => ({}) },
      plugins: { listCatalog, listInstalled: async () => [] },
    });
    const { SettingsSkills } =
      await import('../../src/renderer/components/settings/SettingsSkills');
    await i18n.changeLanguage('zh');
    await act(async () => {
      render(
        <ConfirmDialogProvider>
          <SettingsSkills isActive />
        </ConfirmDialogProvider>
      );
    });
    fireEvent.click(screen.getAllByText('QA Reports')[0]);
  }
  it('停用后禁止带入对话，重新启用后只带入提及，不发送消息', async () => {
    await open();
    useAppStore.getState().setPendingSkillMention(null);
    click('停用');
    await screen.findByRole('button', { name: '启用' });
    expect(setEnabled).toHaveBeenCalledWith('reports', false);
    expect(button('在对话中使用').hasAttribute('disabled')).toBe(true);
    click('在对话中使用');
    expect(useAppStore.getState().pendingSkillMention).toBeNull();
    click('启用');
    await waitFor(() => expect(button('在对话中使用').hasAttribute('disabled')).toBe(false));
    click('在对话中使用');
    expect(useAppStore.getState()).toMatchObject({
      pendingSkillMention: 'QA Reports',
      showSettings: false,
      mainView: 'chat',
    });
  });
  it('搜索空态、清除和按描述检索', async () => {
    await open();
    const box = screen.getByPlaceholderText('搜索技能...');
    change(box, 'nothing');
    expect(screen.queryByText('暂无匹配技能')).toBeTruthy();
    click('清除搜索');
    expect(screen.getAllByText('QA Notes').length).toBeGreaterThan(0);
    change(box, '报表');
    expect(screen.queryAllByText('QA Notes')).toHaveLength(0);
    expect(screen.getAllByText('QA Reports').length).toBeGreaterThan(0);
  });
  it('下一页自动选中可见技能，不能操作上一页技能，返回后恢复选中', async () => {
    await open(true);
    const next = () => button('下一页');
    const prev = () => button('上一页');
    expect(prev().hasAttribute('disabled')).toBe(true);
    fireEvent.click(next());
    expect(next().hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('heading', { name: 'Extra 8' })).toBeTruthy();
    click('在对话中使用');
    expect(useAppStore.getState().pendingSkillMention).toBe('Extra 8');
    fireEvent.click(prev());
    expect(screen.getByRole('heading', { name: 'QA Reports' })).toBeTruthy();
  });
});
