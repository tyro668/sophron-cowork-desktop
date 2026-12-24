// @vitest-environment happy-dom
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, act, fireEvent as f, screen as s } from '@testing-library/react';
import i18n from './i18n-test';
import { useAppStore } from '../../src/renderer/store';
import { ChatToScriptDialog } from '../../src/renderer/components/chat-script/ChatToScriptDialog';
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
it('T11 按轮次而非请求次序响应：旧轮成功，新轮失败，不得提交前一轮', async () => {
  api.mockImplementation(async ({ messageId }) => {
    if (messageId === 'b') throw new Error('turn b unavailable');
    return proposal;
  });
  await show();
  expect(submit().disabled).toBe(false);
  select('取结果', 'b');
  await s.findByText(/turn b unavailable/);
  const blocked = submit().disabled;
  f.click(submit());
  await act(async () => {});
  const result = {
    requests: api.mock.calls.map(([x]) => x.messageId ?? 'latest'),
    blocked,
    editor: chat()?.origin ?? null,
  };
  console.log('TURN', JSON.stringify(result));
  expect.soft(result.requests.at(-1)).toBe('b');
  expect.soft(blocked).toBe(true);
  expect(chat()).toBeFalsy();
});
it('T09 脚本对话退出不产生编辑目标', async () => {
  await show();
  f.keyDown(id('dialog'), { key: 'Escape' });
  await act(async () => {});
  expect(store().chatScriptDialog).toBeNull();
  expect(chat()).toBeFalsy();
});
