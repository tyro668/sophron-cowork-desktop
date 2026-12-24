// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import './i18n-test';
import { ChatView } from '../../src/renderer/components/ChatView';
import { ChatTurnNav } from '../../src/renderer/components/chat/ChatTurnNav';
import { ThinkingBlock } from '../../src/renderer/components/message/ThinkingBlock';
import { useAppStore } from '../../src/renderer/store';
import type { Session } from '../../src/renderer/types';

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

function seedMultiStepSession() {
  const session: Session = {
    id: 'multi-step',
    title: 'Pelican SVG',
    status: 'completed',
    mountedPaths: [],
    allowedTools: [],
    memoryEnabled: false,
    createdAt: 1,
    updatedAt: 1,
  };
  useAppStore.setState({
    sessions: [session],
    activeSessionId: session.id,
    sessionStates: {},
    settings: {
      ...useAppStore.getState().settings,
      logoVariant: 'mark',
    },
  });
  const store = useAppStore.getState();

  // Turn 1: user -> thinking + bash -> merged tool_result -> read -> merged tool_result -> final reply
  store.addMessage(session.id, {
    id: 'u1',
    sessionId: session.id,
    role: 'user',
    timestamp: 1700000001000,
    content: [{ type: 'text', text: 'Create a pelican SVG animation' }],
  });
  store.addMessage(session.id, {
    id: 'a1',
    sessionId: session.id,
    role: 'assistant',
    timestamp: 1700000002000,
    content: [
      { type: 'thinking', thinking: '**Refining pelican hero layout' },
      { type: 'tool_use', id: 'tool-1', name: 'bash', input: { command: 'ls' } },
    ],
  });
  store.addMessage(session.id, {
    id: 'a2',
    sessionId: session.id,
    role: 'assistant',
    timestamp: 1700000003000,
    content: [{ type: 'tool_result', toolUseId: 'tool-1', content: 'ok' }],
  });
  store.addMessage(session.id, {
    id: 'a3',
    sessionId: session.id,
    role: 'assistant',
    timestamp: 1700000004000,
    content: [{ type: 'tool_use', id: 'tool-2', name: 'read', input: { path: 'sample.png' } }],
  });
  store.addMessage(session.id, {
    id: 'a4',
    sessionId: session.id,
    role: 'assistant',
    timestamp: 1700000005000,
    content: [{ type: 'tool_result', toolUseId: 'tool-2', content: 'image-data' }],
  });
  store.addMessage(session.id, {
    id: 'a5',
    sessionId: session.id,
    role: 'assistant',
    timestamp: 1700000006000,
    content: [{ type: 'text', text: 'Created pelican-bike.html.' }],
  });

  // Turn 2: user -> single assistant reply
  store.addMessage(session.id, {
    id: 'u2',
    sessionId: session.id,
    role: 'user',
    timestamp: 1700000010000,
    content: [{ type: 'text', text: 'Add a straw hat' }],
  });
  store.addMessage(session.id, {
    id: 'a6',
    sessionId: session.id,
    role: 'assistant',
    timestamp: 1700000011000,
    content: [{ type: 'text', text: 'Added a straw hat.' }],
  });
}

describe('Quiet single-turn assistant header (Scheme A)', () => {
  it('renders only one assistant header per turn and omits merged tool_result placeholder rows', () => {
    seedMultiStepSession();
    render(<ChatView />);

    const headers = screen.getAllByTestId('assistant-turn-header');
    expect(headers).toHaveLength(2);

    // 2 user rows + 3 visible assistant rows in turn 1 (a1, a3, a5; a2 & a4 skipped) + 1 in turn 2
    const rows = document.querySelectorAll('.chat-message-row');
    expect(rows).toHaveLength(6);

    // Header uses compact quiet sizing and hover-revealed timestamp
    const firstHeader = headers[0];
    expect(firstHeader.className).toContain('mb-2');
    expect(firstHeader.innerHTML).toContain('h-3.5 w-[24px]');
    expect(firstHeader.innerHTML).toContain('group-hover/assistant:opacity-100');
  });

  it('uses square 16px brand mark sizing for the fold logo variant', () => {
    seedMultiStepSession();
    useAppStore.setState({
      settings: {
        ...useAppStore.getState().settings,
        logoVariant: 'fold',
      },
    });
    render(<ChatView />);

    const [firstHeader] = screen.getAllByTestId('assistant-turn-header');
    expect(firstHeader.innerHTML).toContain('h-4 w-4');
  });

  it('strips unmatched leading bold markers and heading hashes in ThinkingBlock preview', () => {
    const { rerender } = render(
      <ThinkingBlock block={{ type: 'thinking', thinking: '**Refining pelican hero layout' }} />
    );
    expect(screen.getByText('Refining pelican hero layout')).toBeTruthy();
    expect(screen.queryByText(/\*\*/)).toBeNull();

    rerender(
      <ThinkingBlock block={{ type: 'thinking', thinking: '### Planning **wheel** motion' }} />
    );
    expect(screen.getByText('wheel').tagName).toBe('STRONG');
    expect(screen.queryByText(/###/)).toBeNull();
  });

  it('only renders ChatTurnNav when the scroll container has horizontal gutter room', () => {
    const turns = [
      { id: 'u1', label: 'Turn 1' },
      { id: 'u2', label: 'Turn 2' },
    ];
    const narrow = document.createElement('div');
    Object.defineProperty(narrow, 'clientWidth', { value: 820, configurable: true });

    const { rerender } = render(
      <ChatTurnNav turns={turns} scrollContainerRef={{ current: narrow }} />
    );
    expect(screen.queryByRole('navigation', { name: 'Conversation turns' })).toBeNull();

    const wide = document.createElement('div');
    Object.defineProperty(wide, 'clientWidth', { value: 1120, configurable: true });
    rerender(<ChatTurnNav turns={turns} scrollContainerRef={{ current: wide }} />);
    expect(screen.getByRole('navigation', { name: 'Conversation turns' })).toBeTruthy();
  });
});
