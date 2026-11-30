import { useId, useRef, useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronRight, Loader2, Terminal } from 'lucide-react';
import { useAppStore } from '../../store';
import type { LiveToolOutput } from '../../store';
import type { TraceStep } from '../../types';

const EMPTY_STEPS: TraceStep[] = [];
const EMPTY_OUTPUTS: Record<string, LiveToolOutput> = {};

interface TaskActivityProps {
  sessionId: string;
  activeTurnStepId: string;
  hasStreamingText: boolean;
  elapsedMs: number;
  now: number;
}

function formatElapsed(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
}

export function TaskActivity({
  sessionId,
  activeTurnStepId,
  hasStreamingText,
  elapsedMs,
  now,
}: TaskActivityProps) {
  const { t } = useTranslation();
  const steps = useAppStore((state) => state.sessionStates[sessionId]?.traceSteps ?? EMPTY_STEPS);
  const outputs = useAppStore(
    (state) => state.sessionStates[sessionId]?.liveToolOutputs ?? EMPTY_OUTPUTS
  );
  const lastActivityAt = useAppStore(
    (state) => state.sessionStates[sessionId]?.lastActivityAt ?? null
  );
  const activeTool = [...steps]
    .reverse()
    .find(
      (step) =>
        step.type === 'tool_call' && step.status === 'running' && step.parentId === activeTurnStepId
    );
  const pendingRetry = steps.find((step) => step.id === activeTurnStepId)?.retry ?? null;
  const showingInput = activeTool?.toolPhase === 'preparing' || activeTool?.toolPhase === 'ready';
  const liveOutput = showingInput
    ? activeTool?.toolInputPreview
    : activeTool
      ? outputs[activeTool.id]
      : undefined;
  const [expandedToolId, setExpandedToolId] = useState<string | null>(null);
  const expanded = Boolean(activeTool && expandedToolId === activeTool.id);
  const outputId = useId();
  const outputRef = useRef<HTMLPreElement>(null);
  const outputWasAtBottomRef = useRef(true);

  useEffect(() => {
    if (!expanded || !outputWasAtBottomRef.current || !outputRef.current) return;
    outputRef.current.scrollTop = outputRef.current.scrollHeight;
  }, [expanded, liveOutput?.text]);

  const status = activeTool
    ? t(
        activeTool.toolPhase === 'preparing'
          ? 'chat.activity.preparingTool'
          : activeTool.toolPhase === 'ready'
            ? 'chat.activity.readyTool'
            : 'chat.activity.runningTool',
        { tool: activeTool.title }
      )
    : hasStreamingText
      ? t('chat.activity.responding')
      : pendingRetry
        ? t(
            pendingRetry.reason === 'network'
              ? 'chat.activity.retryingNetwork'
              : 'chat.activity.retryingProvider',
            { attempt: pendingRetry.attempt, max: pendingRetry.maxAttempts }
          )
        : t('chat.activity.waitingModel');
  const idleSeconds = lastActivityAt ? Math.max(0, Math.floor((now - lastActivityAt) / 1000)) : 0;

  return (
    <div className="mt-2.5 min-w-0 text-[13px] text-text-muted">
      <div className="flex min-w-0 items-center gap-2 py-0.5">
        <span className="flex h-4 w-4 flex-shrink-0 items-center justify-center" aria-hidden="true">
          {activeTool ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
          ) : (
            <span className="stream-pulse h-2 w-2 rounded-full bg-accent" />
          )}
        </span>
        <span
          className="stream-shimmer-text min-w-0 truncate text-text-secondary"
          role="status"
          aria-live="polite"
        >
          {status}
        </span>
        {idleSeconds >= 15 && (
          <span className="flex-shrink-0 rounded-md border border-border-subtle bg-surface-muted px-1.5 py-px text-[11px] text-text-muted">
            {t('chat.activity.lastActivity', { count: idleSeconds })}
          </span>
        )}
        <span
          className="ml-auto shrink-0 font-mono text-[11.5px] tabular-nums text-text-muted/75"
          aria-hidden="true"
        >
          {formatElapsed(elapsedMs)}
        </span>
      </div>

      {activeTool && (
        <div className="ml-2 mt-1 border-l border-accent/35 pl-3">
          <button
            type="button"
            className="inline-flex max-w-full items-center gap-1.5 rounded-md py-0.5 text-left text-[12px] text-text-muted transition-colors hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
            onClick={() => {
              outputWasAtBottomRef.current = true;
              setExpandedToolId(expanded ? null : activeTool.id);
            }}
            aria-expanded={expanded}
            aria-controls={expanded ? outputId : undefined}
          >
            <Terminal className="h-3.5 w-3.5 shrink-0 text-text-muted" aria-hidden="true" />
            <span className="flex-shrink-0">
              {t(showingInput ? 'chat.activity.inputPreview' : 'chat.activity.liveOutput')}
            </span>
            {!showingInput && liveOutput?.text && (
              <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-text-muted/75">
                {liveOutput.text.split('\n').at(-1)}
              </span>
            )}
            {expanded ? (
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-text-muted/75" aria-hidden="true" />
            ) : (
              <ChevronRight
                className="h-3.5 w-3.5 shrink-0 text-text-muted/75"
                aria-hidden="true"
              />
            )}
          </button>

          {expanded && (
            <div id={outputId} className="mt-1.5 pb-1">
              {liveOutput?.text ? (
                <>
                  <pre
                    ref={outputRef}
                    onScroll={(event) => {
                      const element = event.currentTarget;
                      outputWasAtBottomRef.current =
                        element.scrollHeight - element.scrollTop - element.clientHeight <= 24;
                    }}
                    className="max-h-56 overflow-auto whitespace-pre-wrap break-all rounded-lg border border-border-subtle bg-[var(--code-preview-background)] p-2.5 font-mono text-[11.5px] leading-5 text-[var(--code-preview-text)]"
                  >
                    {liveOutput.text}
                  </pre>
                  {liveOutput.truncated && (
                    <p className="mt-1 text-[11px] text-text-muted">
                      {t(
                        showingInput
                          ? 'chat.activity.inputTruncated'
                          : 'chat.activity.outputTruncated'
                      )}
                    </p>
                  )}
                </>
              ) : (
                <p className="rounded-lg border border-border-subtle bg-surface-muted/60 px-2.5 py-2 text-[11.5px] text-text-muted">
                  {t(showingInput ? 'chat.activity.noInputYet' : 'chat.activity.noOutputYet')}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
