// @vitest-environment happy-dom
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, act, fireEvent as f, screen as s } from '@testing-library/react';
import i18n from './i18n-test';
import { useAppStore } from '../../src/renderer/store';
import { ChatToScriptDialog } from '../../src/renderer/components/chat-script/ChatToScriptDialog';
import { ColumnTypeOverridesEditor } from '../../src/renderer/components/data-view/ColumnTypeOverridesEditor';
vi.mock('../../src/renderer/components/GlassSelect', () => ({
  GlassSelect: ({
    value,
    ariaLabel,
    options,
    onValueChange,
    disabled,
  }: {
    value: string;
    ariaLabel: string;
    options: { value: string; label: string }[];
    onValueChange: (v: string) => void;
    disabled?: boolean;
  }) => (
    <select
      aria-label={ariaLabel}
      disabled={disabled}
      value={value}
      onChange={(e) => onValueChange(e.currentTarget.value)}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}));
const proposal = {
  anchorId: 'a',
  sessionId: 's',
  sessionTitle: '清单',
  turn: 1,
  name: '昨天',
  points: '订单\n空数据：报错',
  emptyPolicy: 'fail',
  emptyLines: { fail: '空数据：报错', fallback: '空数据：回退' },
  turns: [
    { anchorId: 'a', label: '1' },
    { anchorId: 'b', label: '2' },
  ],
  references: [],
  existing: { packageId: 'old', name: '原版本', baseVersion: 5, label: '覆盖版本5' },
};
const api = vi.fn();
const store = useAppStore.getState;
const chat = () => store().scriptEditor?.chat;
const id = (k: string) => s.getByTestId('chat-script-' + k);
const submit = () => id('generate') as HTMLButtonElement;
const enter = (el: HTMLElement, value: string) => f.change(el, { target: { value } });
const select = (label: string, value: string) => enter(s.getByLabelText(label), value);
async function show() {
  store().openChatScriptDialog({ sessionId: 's', messageId: 'a' });
  render(<ChatToScriptDialog />);
  await s.findByTestId('chat-script-dialog');
  await act(async () => {});
}
beforeEach(async () => {
  await i18n.changeLanguage('zh');
  api.mockReset().mockResolvedValue(proposal);
  vi.stubGlobal('electronAPI', {
    automation: {
      scripts: { chatProposal: api, cancelChatProposal: vi.fn().mockResolvedValue(undefined) },
    },
  });
});
afterEach(() => {
  cleanup();
  store().closeScriptEditor();
  store().closeChatScriptDialog();
  vi.unstubAllGlobals();
});
it('N201 转为新包不串写已有包，编辑要点后修改空值策略只替换一行', async () => {
  await show();
  select('写入', 'new');
  enter(id('name'), '  ');
  expect(submit().disabled).toBe(true);
  enter(id('name'), ' 今天 ');
  select('运行时', 'node');
  enter(id('points'), '仅线下\n空数据：报错');
  select('空数据', 'fallback');
  select('完成后', 'create_automation');
  f.click(submit());
  expect(chat()).toMatchObject({
    name: '今天',
    runtime: 'node',
    rulePrompt: '仅线下\n空数据：回退',
    afterPublish: 'create_automation',
  });
  expect(chat()?.packageId).toBeUndefined();
  expect(store().chatScriptDialog).toBeNull();
});
it('N202 更新包绑定基准版本与原对话', async () => {
  await show();
  f.click(submit());
  expect(chat()).toMatchObject({
    packageId: 'old',
    baseVersion: 5,
    origin: { messageId: 'a', sessionId: 's' },
  });
});
it('N203 切轮提取失败，不能把上轮草稿重新提交', async () => {
  api.mockResolvedValueOnce(proposal).mockRejectedValueOnce(new Error('missing turn'));
  await show();
  select('取结果', 'b');
  await s.findByText(/missing turn/);
  expect.soft(submit().disabled).toBe(true);
  f.click(submit());
  expect(chat()).toBeFalsy();
});
it('N204 新对话替换目标，不串提取旧锚点或自动化选项', async () => {
  await show();
  select('完成后', 'create_automation');
  api.mockResolvedValue({ ...proposal, anchorId: 'c', sessionId: 'r', existing: undefined });
  await act(async () => store().openChatScriptDialog({ sessionId: 'r', messageId: 'c' }));
  expect.soft(api.mock.calls.slice(1).map((x) => x[0].messageId)).toEqual(['c']);
  f.click(submit());
  expect(chat()).toMatchObject({ afterPublish: 'none', origin: { messageId: 'c' } });
});
it('N205 对话要求登录不可提交', async () => {
  api.mockResolvedValue({ ...proposal, needsAuth: true });
  await show();
  expect(id('auth')).toBeTruthy();
  expect(submit().disabled).toBe(true);
  f.click(s.getByText('取消'));
  expect(store().chatScriptDialog).toBeNull();
  expect(chat()).toBeFalsy();
});
it('N206 关闭后迟到响应不得重新打开', async () => {
  let finish!: (v: unknown) => void;
  api.mockImplementationOnce(
    () =>
      new Promise((r) => {
        finish = r;
      })
  );
  await show();
  f.click(s.getByLabelText('关闭'));
  await act(async () => finish(proposal));
  expect(store().chatScriptDialog).toBeNull();
  expect(chat()).toBeFalsy();
  expect(s.queryByTestId('chat-script-dialog')).toBeNull();
});
it('N207 显式类型只更新指定列', () => {
  const change = vi.fn();
  render(
    <ColumnTypeOverridesEditor
      overrides={[
        { name: 'sku', type: 'text' },
        { name: 'amt', type: 'text' },
      ]}
      loadColumns={async () => []}
      onChange={change}
    />
  );
  enter(s.getAllByRole('combobox')[1], 'integer');
  expect(change).toHaveBeenCalledWith([
    { name: 'sku', type: 'text' },
    { name: 'amt', type: 'integer' },
  ]);
});
