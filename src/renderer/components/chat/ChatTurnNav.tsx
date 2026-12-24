// Left-gutter minimalist turn progress ticks (Codex-style)
import { useEffect, useState, type RefObject } from 'react';

// Only show the left-gutter ticks when the scroll pane has enough horizontal
// margin around the centered 980px message column so ticks never overlap content.
const MIN_TURN_NAV_CONTAINER_WIDTH = 1040;

export interface ChatTurnItem {
  id: string;
  label: string;
}

interface ChatTurnNavProps {
  turns: ChatTurnItem[];
  scrollContainerRef: RefObject<HTMLDivElement>;
}

export function ChatTurnNav({ turns, scrollContainerRef }: ChatTurnNavProps) {
  const [activeIndex, setActiveIndex] = useState(turns.length - 1);
  const [hasGutterRoom, setHasGutterRoom] = useState(false);

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    const updateWidth = () => {
      setHasGutterRoom(container.clientWidth >= MIN_TURN_NAV_CONTAINER_WIDTH);
    };
    updateWidth();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateWidth);
    observer.observe(container);
    return () => observer.disconnect();
  }, [scrollContainerRef]);

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container || turns.length < 2 || !hasGutterRoom) return;

    const updateActive = () => {
      const containerRect = container.getBoundingClientRect();
      const anchorY = containerRect.top + containerRect.height * 0.32;
      let nextActive = 0;

      for (let i = 0; i < turns.length; i += 1) {
        const el = container.querySelector<HTMLElement>(
          `[data-turn-id="${CSS.escape(turns[i].id)}"]`
        );
        if (!el) continue;
        if (el.getBoundingClientRect().top <= anchorY) {
          nextActive = i;
        } else {
          break;
        }
      }
      setActiveIndex(nextActive);
    };

    updateActive();
    let frameId: number | null = null;
    const onScroll = () => {
      if (frameId !== null) return;
      frameId = requestAnimationFrame(() => {
        frameId = null;
        updateActive();
      });
    };

    container.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      container.removeEventListener('scroll', onScroll);
      if (frameId !== null) cancelAnimationFrame(frameId);
    };
  }, [scrollContainerRef, turns, hasGutterRoom]);

  if (turns.length < 2 || !hasGutterRoom) return null;

  const scrollToTurn = (id: string) => {
    const container = scrollContainerRef.current;
    const el = container?.querySelector<HTMLElement>(`[data-turn-id="${CSS.escape(id)}"]`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <nav
      aria-label="Conversation turns"
      className="pointer-events-auto absolute left-3 top-1/2 z-10 flex -translate-y-1/2 flex-col items-start gap-1.5 py-2"
    >
      {turns.map((turn, index) => {
        const isActive = index === activeIndex;
        return (
          <button
            key={turn.id}
            type="button"
            onClick={() => scrollToTurn(turn.id)}
            title={turn.label}
            aria-label={turn.label}
            aria-current={isActive ? 'true' : undefined}
            className="group flex h-2.5 items-center py-1 focus:outline-none"
          >
            <span
              className={`block h-[2px] rounded-full transition-all ${
                isActive
                  ? 'w-3.5 bg-text-primary'
                  : 'w-2.5 bg-border group-hover:w-3.5 group-hover:bg-text-secondary'
              }`}
            />
          </button>
        );
      })}
    </nav>
  );
}
