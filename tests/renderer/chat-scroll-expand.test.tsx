// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { useChatScrollManager } from '../../src/renderer/hooks/useChatScrollManager';

let resizeCallback: ResizeObserverCallback | null = null;

class ResizeObserverMock {
  constructor(cb: ResizeObserverCallback) {
    resizeCallback = cb;
  }
  observe() {}
  unobserve() {}
  disconnect() {}
}

function ScrollHarness({ isStreaming }: { isStreaming: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const { scrollContainerRef, messagesContainerRef, messagesEndRef } = useChatScrollManager({
    activeSessionId: 's1',
    messageCount: 2,
    displayedMessageCount: 2,
    partialLength: isStreaming ? 10 : 0,
    isStreaming,
  });

  return (
    <div ref={scrollContainerRef} data-testid="scroll-container">
      <div ref={messagesContainerRef}>
        <button type="button" aria-expanded={expanded} onClick={() => setExpanded((prev) => !prev)}>
          Toggle output
        </button>
        {expanded && <div style={{ height: 400 }}>Expanded output</div>}
        <div ref={messagesEndRef} />
      </div>
    </div>
  );
}

describe('useChatScrollManager disclosure expansion', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resizeCallback = null;
    Object.assign(window, { ResizeObserver: ResizeObserverMock });
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
    window.HTMLElement.prototype.scrollTo = vi.fn();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('does not auto-scroll upward when expanding a block in an idle conversation', () => {
    render(<ScrollHarness isStreaming={false} />);
    act(() => {
      vi.advanceTimersByTime(600);
    });
    vi.mocked(window.HTMLElement.prototype.scrollIntoView).mockClear();

    const toggle = screen.getByRole('button', { name: 'Toggle output' });
    fireEvent.pointerDown(toggle);
    fireEvent.click(toggle);

    act(() => {
      resizeCallback?.([], {} as ResizeObserver);
      vi.advanceTimersByTime(100);
    });

    expect(window.HTMLElement.prototype.scrollIntoView).not.toHaveBeenCalled();
  });

  it('does not yank scroll when user expands an output block during streaming', () => {
    render(<ScrollHarness isStreaming={true} />);
    act(() => {
      vi.advanceTimersByTime(600);
    });
    vi.mocked(window.HTMLElement.prototype.scrollIntoView).mockClear();

    const toggle = screen.getByRole('button', { name: 'Toggle output' });
    fireEvent.pointerDown(toggle);
    fireEvent.click(toggle);

    act(() => {
      resizeCallback?.([], {} as ResizeObserver);
      vi.advanceTimersByTime(100);
    });

    expect(window.HTMLElement.prototype.scrollIntoView).not.toHaveBeenCalled();
  });
});
