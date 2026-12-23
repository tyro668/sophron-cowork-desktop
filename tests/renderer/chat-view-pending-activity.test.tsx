// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import './i18n-test';
import { ChatView } from '../../src/renderer/components/ChatView';
import { ipcCommands } from '../../src/renderer/hooks/useIPC';
import { useAppStore } from '../../src/renderer/store';
import type { Session } from '../../src/renderer/types';
import type { ContentBlock } from '../../src/shared/contracts';

beforeAll(() => {
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(window, { ResizeObserver: ResizeObserverStub });
  window.HTMLElement.prototype.scrollIntoView = vi.fn();
  window.HTMLElement.prototype.scrollTo = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function seedRunningTurn() {
  const session: Session = {
    id: 's1',
    title: 'Chat',
    status: 'running',
    mountedPaths: [],
    allowedTools: [],
    memoryEnabled: false,
    createdAt: 1,
    updatedAt: 1,
  };
  useAppStore.setState({
    sessions: [session],
    activeSessionId: 's1',
    sessionStates: {},
  });
  const store = useAppStore.getState();
  store.addMessage('s1', {
    id: 'u1',
    sessionId: 's1',
    role: 'user',
    content: [],
    timestamp: 1,
    localStatus: 'queued',
  });
  store.activateNextTurn('s1', 'step-1');
  return store;
}

it('renders the waiting indicator inside the pending assistant reply row', () => {
  seedRunningTurn();
  render(<ChatView />);

  const status = screen.getByRole('status');
  expect(status.textContent).toContain('Waiting for model response');

  // The indicator lives inside a message row directly after the user message —
  // not as a standalone block appended after the conversation list.
  const replyRow = status.closest('.chat-message-row');
  expect(replyRow).not.toBeNull();
  expect(replyRow!.querySelector('.message-user')).toBeNull();

  const userRow = replyRow!.previousElementSibling;
  expect(userRow?.classList.contains('chat-message-row')).toBe(true);
  expect(userRow?.querySelector('.message-user')).not.toBeNull();

  const rows = document.querySelectorAll('.chat-message-row');
  expect(rows[rows.length - 1]).toBe(replyRow);
});

it('keeps the activity indicator inside the reply while streaming', async () => {
  const store = seedRunningTurn();
  render(<ChatView />);

  await act(async () => {
    store.setPartialMessage('s1', 'Hel');
  });

  const status = screen.getByRole('status');
  expect(status.textContent).toContain('Generating a response');

  const replyRow = status.closest('.chat-message-row');
  expect(replyRow).not.toBeNull();
  expect(await screen.findByText('Hel')).toBeTruthy();
});

it('resends the image bytes when retrying or regenerating an image-only turn', () => {
  const continueSession = vi.spyOn(ipcCommands, 'continueSession').mockResolvedValue();
  const store = seedRunningTurn();
  store.clearActiveTurn('s1', 'step-1');
  store.updateSession('s1', { status: 'idle' });
  const content: ContentBlock[] = [
    { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'YWFh' } },
  ];
  store.addMessage('s1', { id: 'u2', sessionId: 's1', role: 'user', content, timestamp: 2 });
  store.addMessage('s1', {
    id: 'a2',
    sessionId: 's1',
    role: 'assistant',
    content: [{ type: 'text', text: 'Try again' }],
    timestamp: 3,
  });
  render(<ChatView />);

  fireEvent.click(screen.getByTitle('Resend'));
  fireEvent.click(screen.getByRole('button', { name: 'Regenerate' }));
  expect(continueSession.mock.calls).toEqual([
    ['s1', content, {}],
    ['s1', content, {}],
  ]);
});
import { ChatToScriptDialog } from '../../src/renderer/components/chat-script/ChatToScriptDialog';
it.each([true, false])(
  'N211 完成对话主入口 → 对话提案 → 新建编辑目标（结果成功=%s）',
  async (ok) => {
    const id = 'orders';
    const state = useAppStore.getState();
    state.closeChatScriptDialog();
    state.closeScriptEditor();
    useAppStore.setState({
      activeSessionId: id,
      sessions: [
        {
          id,
          title: '台账',
          status: 'completed',
          mountedPaths: [],
          allowedTools: [],
          memoryEnabled: false,
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      sessionStates: {},
    });
    // Static transcript only: no fetch, execution or model.
    const transcript: ContentBlock[] = [
      { type: 'text', text: '输出订单表' },
      {
        type: 'tool_use',
        id: 'req',
        name: 'bash',
        input: { command: 'curl https://orders.invalid/today' },
      },
      { type: 'tool_result', toolUseId: 'req', content: '[{"ticket":"001"}]', isError: !ok },
      {
        type: 'text',
        text: '清单\n\n| ticket | amount |\n| --- | --- |\n| 001 | 10 |\n| 002 | 15 |',
      },
    ];
    transcript.forEach((block, i) =>
      state.addMessage(id, {
        id: `m${i}`,
        sessionId: id,
        role: i === 0 ? 'user' : 'assistant',
        timestamp: i + 1,
        content: [block],
      })
    );
    const chatProposal = vi
      .fn()
      .mockResolvedValue({
        sessionId: id,
        anchorId: 'm3',
        turn: 1,
        sessionTitle: '台账',
        turns: [{ anchorId: 'm3', label: '1' }],
        name: '订单',
        points: '按票号整理',
        references: [],
        emptyLines: { fail: '空' },
        emptyPolicy: 'fail',
      });
    const generate = vi.fn();
    vi.stubGlobal('electronAPI', {
      automation: {
        scripts: {
          list: async () => [],
          chatProposal,
          cancelChatProposal: async () => {},
          generateDraft: generate,
        },
      },
    });
    try {
      await act(async () => {
        render(
          <>
            <ChatView />
            <ChatToScriptDialog />
          </>
        );
      });
      if (ok) {
        fireEvent.click(screen.getByTestId('chat-script-entry'));
        const submit = await screen.findByTestId('chat-script-generate');
        expect(chatProposal.mock.calls[0][0]).toMatchObject({ sessionId: id, messageId: 'm3' });
        fireEvent.click(submit);
        expect(useAppStore.getState().scriptEditor?.chat).toMatchObject({
          origin: { messageId: 'm3', sessionId: id },
          name: '订单',
          rulePrompt: '按票号整理',
        });
      } else {
        expect(screen.queryByTestId('chat-script-entry')).toBeNull();
        expect(chatProposal).not.toHaveBeenCalled();
      }
      expect(generate).not.toHaveBeenCalled();
    } finally {
      cleanup();
      state.closeChatScriptDialog();
      state.closeScriptEditor();
      vi.unstubAllGlobals();
    }
  }
);
