import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { RotateCcw } from 'lucide-react';

type NoticeEntry = { message: string; retry: () => void };

interface AutomationErrorNoticesValue {
  entries: Record<string, NoticeEntry>;
  report: (id: string, entry: NoticeEntry | null) => void;
}

const AutomationErrorNoticesContext = createContext<AutomationErrorNoticesValue | null>(null);

/** Collects load errors raised inside automation action cards so the editor header can show them. */
export function AutomationErrorNoticesProvider({ children }: { children: ReactNode }) {
  const [entries, setEntries] = useState<Record<string, NoticeEntry>>({});
  const report = useCallback((id: string, entry: NoticeEntry | null) => {
    setEntries((prev) => {
      if (!entry) {
        if (!(id in prev)) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      }
      const current = prev[id];
      if (current && current.message === entry.message && current.retry === entry.retry)
        return prev;
      return { ...prev, [id]: entry };
    });
  }, []);
  const value = useMemo(() => ({ entries, report }), [entries, report]);
  return (
    <AutomationErrorNoticesContext.Provider value={value}>
      {children}
    </AutomationErrorNoticesContext.Provider>
  );
}

/** Returns true when a header host exists (automation editor); callers hide their inline error then. */
export function useAutomationErrorNotice(message: string, retry: () => void): boolean {
  const ctx = useContext(AutomationErrorNoticesContext);
  const id = useId();
  const retryRef = useRef(retry);
  retryRef.current = retry;
  const stableRetry = useCallback(() => retryRef.current(), []);
  const report = ctx?.report;
  useEffect(() => {
    if (!report) return;
    report(id, message ? { message, retry: stableRetry } : null);
    return () => report(id, null);
  }, [report, id, message, stableRetry]);
  return Boolean(ctx);
}

/** Deduplicated error pills rendered right after the automation title. */
export function AutomationHeaderErrorNotices({ retryLabel }: { retryLabel: string }) {
  const ctx = useContext(AutomationErrorNoticesContext);
  if (!ctx) return null;
  const groups = new Map<string, Array<() => void>>();
  for (const entry of Object.values(ctx.entries)) {
    const list = groups.get(entry.message) ?? [];
    list.push(entry.retry);
    groups.set(entry.message, list);
  }
  if (groups.size === 0) return null;
  return (
    <div className="flex min-w-0 items-center gap-1.5" data-testid="automation-header-errors">
      {[...groups.entries()].map(([message, retries]) => (
        <span
          key={message}
          role="alert"
          title={message}
          className="inline-flex h-7 min-w-0 max-w-[22rem] items-center gap-1 rounded-full bg-error/10 pl-2.5 pr-1 text-xs font-medium text-error"
        >
          <span className="min-w-0 truncate">{message}</span>
          {retries.length > 1 && <span className="shrink-0 tabular-nums">×{retries.length}</span>}
          <button
            type="button"
            aria-label={retryLabel}
            title={retryLabel}
            onClick={() => retries.forEach((retry) => retry())}
            className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-error transition-colors hover:bg-error/15"
          >
            <RotateCcw className="h-3 w-3" />
          </button>
        </span>
      ))}
    </div>
  );
}
