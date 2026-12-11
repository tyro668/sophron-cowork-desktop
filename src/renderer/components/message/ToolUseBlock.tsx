// Tool use row — quiet Codex-style activity line, expands downward to show input/output
import { useState, memo } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronRight, Loader2, XCircle, Copy, Check } from 'lucide-react';
import { useAppStore } from '../../store';
import {
  shouldPreferToolResultImages,
  shouldRenderToolResultText,
  shouldUseScreenshotSummary,
} from '../../utils/tool-result-summary';
import type {
  ToolUseContent,
  ToolResultContent,
  ContentBlock,
  Message,
  TraceStep,
} from '../../types';
import { AskUserQuestionBlock } from './AskUserQuestionBlock';
import { TodoWriteBlock } from './TodoWriteBlock';
import { getToolIcon, getToolLabel } from './toolHelpers';
import { DataLinkedText } from './DataLinkedText';

// Only allow safe image MIME types for data: URI rendering
const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
/** Collapsed error rows wrap to two lines; the full text stays available on hover. */
const ERROR_SUMMARY_MAX_CHARS = 200;
const ERROR_TITLE_MAX_CHARS = 1000;
/** Stable fallbacks so store selectors do not return a new array on every render. */
const EMPTY_TRACE_STEPS: TraceStep[] = [];
const EMPTY_MESSAGES: Message[] = [];
const COMMAND_KEYS = ['command', 'cmd', 'script', 'shell_command'];

export function extractShellCommand(input: Record<string, unknown> | undefined): string | null {
  if (!input) return null;
  for (const key of COMMAND_KEYS) {
    const value = input[key];
    if (typeof value === 'string' && value.trim()) {
      return value;
    }
  }
  return null;
}

export function findToolResult(
  blockId: string,
  allBlocks?: ContentBlock[],
  allMessages?: Message[]
): ToolResultContent | undefined {
  const local = allBlocks?.find(
    (b) => b.type === 'tool_result' && (b as ToolResultContent).toolUseId === blockId
  ) as ToolResultContent | undefined;
  if (local) return local;

  if (!allMessages) return undefined;
  for (const msg of allMessages) {
    if (!Array.isArray(msg.content)) continue;
    const found = (msg.content as ContentBlock[]).find(
      (b) => b.type === 'tool_result' && (b as ToolResultContent).toolUseId === blockId
    );
    if (found) return found as ToolResultContent;
  }
  return undefined;
}

interface ToolExecutionDetailsProps {
  block: ToolUseContent;
  toolResult?: ToolResultContent;
  isError: boolean;
  isRunning: boolean;
}

export function ToolExecutionDetails({
  block,
  toolResult,
  isError,
  isRunning,
}: ToolExecutionDetailsProps) {
  const { t } = useTranslation();
  const [copiedSection, setCopiedSection] = useState<'input' | 'output' | null>(null);

  const shellCommand = extractShellCommand(block.input);
  const formattedInput = shellCommand ?? JSON.stringify(block.input, null, 2);
  const validImages =
    toolResult?.images?.filter(
      (image) => image?.mimeType && image?.data && ALLOWED_IMAGE_TYPES.has(image.mimeType)
    ) ?? [];
  const preferImageOutput = toolResult
    ? shouldPreferToolResultImages(
        block.name,
        typeof toolResult.content === 'string' ? toolResult.content : '',
        validImages.length > 0,
        isError
      )
    : false;
  const shouldShowOutputText = toolResult
    ? shouldRenderToolResultText(
        block.name,
        typeof toolResult.content === 'string' ? toolResult.content : '',
        validImages.length > 0,
        isError
      )
    : false;

  const handleCopySection = async (section: 'input' | 'output', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedSection(section);
      setTimeout(() => setCopiedSection((prev) => (prev === section ? null : prev)), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div
      className={`mb-2 ml-2 mt-1.5 animate-fade-in space-y-2 border-l pb-0.5 pl-3.5 ${
        isError ? 'border-error/30' : isRunning ? 'border-accent/40' : 'border-border-subtle'
      }`}
    >
      {/* Input section */}
      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium text-text-muted">{t('messageCard.input')}</span>
          <button
            type="button"
            onClick={() => void handleCopySection('input', formattedInput)}
            className="inline-flex h-5 items-center gap-1 rounded-full px-1.5 text-[11px] text-text-muted transition-colors hover:bg-surface-hover hover:text-text-primary"
            title={t('messageCard.copy')}
          >
            {copiedSection === 'input' ? (
              <>
                <Check className="h-3 w-3 text-success" />
                <span className="text-success">{t('messageCard.copied')}</span>
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" />
                <span>{t('messageCard.copy')}</span>
              </>
            )}
          </button>
        </div>
        <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-all rounded-xl border border-border-subtle bg-[var(--code-preview-background)] p-2.5 font-mono text-[11.5px] leading-5 text-[var(--code-preview-text)]">
          {shellCommand ? (
            <>
              <span className="mr-1.5 select-none text-accent">$</span>
              {shellCommand}
            </>
          ) : (
            formattedInput
          )}
        </pre>
      </div>

      {/* Output section */}
      {toolResult && (
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-text-muted">
              {t('messageCard.output')}
            </span>
            {shouldShowOutputText && toolResult.content && (
              <button
                type="button"
                onClick={() => void handleCopySection('output', toolResult.content)}
                className="inline-flex h-5 items-center gap-1 rounded-full px-1.5 text-[11px] text-text-muted transition-colors hover:bg-surface-hover hover:text-text-primary"
                title={t('messageCard.copy')}
              >
                {copiedSection === 'output' ? (
                  <>
                    <Check className="h-3 w-3 text-success" />
                    <span className="text-success">{t('messageCard.copied')}</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    <span>{t('messageCard.copy')}</span>
                  </>
                )}
              </button>
            )}
          </div>
          {preferImageOutput &&
            validImages.map((image, index) => (
              <div
                key={index}
                className="mt-1.5 overflow-hidden rounded-xl border border-border-subtle"
              >
                <img
                  src={`data:${image.mimeType};base64,${image.data}`}
                  alt={`Output ${index + 1}`}
                  className="h-auto w-full"
                  style={{ maxHeight: '400px', objectFit: 'contain' }}
                />
              </div>
            ))}
          {shouldShowOutputText && (
            <div
              className={`max-h-[300px] overflow-y-auto whitespace-pre-wrap break-all rounded-xl border p-2.5 font-mono text-[11.5px] leading-5 ${
                isError
                  ? 'border-error/25 bg-error/5 text-error'
                  : 'border-border-subtle bg-[var(--code-preview-background)] text-[var(--code-preview-text)]'
              } ${preferImageOutput ? 'mt-1.5' : ''}`}
            >
              <DataLinkedText text={toolResult.content} />
            </div>
          )}
          {!preferImageOutput &&
            validImages.map((image, index) => (
              <div
                key={index}
                className="mt-1.5 overflow-hidden rounded-xl border border-border-subtle"
              >
                <img
                  src={`data:${image.mimeType};base64,${image.data}`}
                  alt={`Output ${index + 1}`}
                  className="h-auto w-full"
                  style={{ maxHeight: '400px', objectFit: 'contain' }}
                />
              </div>
            ))}
        </div>
      )}
    </div>
  );
}

interface ToolUseBlockProps {
  block: ToolUseContent;
  allBlocks?: ContentBlock[];
  message?: Message;
}

export const ToolUseBlock = memo(function ToolUseBlock({
  block,
  allBlocks,
  message,
}: ToolUseBlockProps) {
  const { t } = useTranslation();
  const traceSteps = useAppStore((s) =>
    message?.sessionId
      ? (s.sessionStates[message.sessionId]?.traceSteps ?? EMPTY_TRACE_STEPS)
      : EMPTY_TRACE_STEPS
  );
  const allMessages = useAppStore((s) =>
    message?.sessionId
      ? (s.sessionStates[message.sessionId]?.messages ?? EMPTY_MESSAGES)
      : EMPTY_MESSAGES
  );
  const activeTurn = useAppStore((s) =>
    message?.sessionId ? (s.sessionStates[message.sessionId]?.activeTurn ?? null) : null
  );
  const [expanded, setExpanded] = useState(false);

  // Special-case tool UIs
  if (block.name === 'AskUserQuestion') {
    return <AskUserQuestionBlock block={block} />;
  }
  if (block.name === 'TodoWrite') {
    return <TodoWriteBlock block={block} />;
  }

  const toolResult = findToolResult(
    block.id,
    allBlocks,
    message?.sessionId ? allMessages : undefined
  );

  // Determine state: running / success / error
  const hasActiveTurn = Boolean(activeTurn);
  const isRunning = !toolResult && hasActiveTurn;
  const isError = toolResult?.isError === true;
  const isSuccess = Boolean(toolResult && !isError);

  const label = getToolLabel(block.name, block.input, block.displayName);
  const isMCPTool = block.name.startsWith('mcp__');
  const mcpServerName = isMCPTool ? block.name.match(/^mcp__(.+?)__/)?.[1] : null;

  const getSummary = (): string => {
    if (!toolResult) return '';
    const content = typeof toolResult.content === 'string' ? toolResult.content : '';
    if (toolResult.isError) {
      const firstLine = content.split(/\r?\n/)[0].trim();
      return firstLine.length > ERROR_SUMMARY_MAX_CHARS
        ? `${firstLine.substring(0, ERROR_SUMMARY_MAX_CHARS - 1)}…`
        : firstLine;
    }
    if (shouldUseScreenshotSummary(block.name, content)) return t('messageCard.screenshotCaptured');
    if (content.length < 60) return content.trim();
    const lines = content.trim().split(/\r?\n/);
    return t('messageCard.linesCount', { count: lines.length });
  };

  const summary = getSummary();
  const errorText =
    isError && typeof toolResult?.content === 'string'
      ? toolResult.content.trim().slice(0, ERROR_TITLE_MAX_CHARS)
      : undefined;
  const validImages =
    toolResult?.images?.filter(
      (image) => image?.mimeType && image?.data && ALLOWED_IMAGE_TYPES.has(image.mimeType)
    ) ?? [];

  let duration: number | undefined;
  if (message?.sessionId) {
    const resultStep = traceSteps.find((s) => s.id === block.id && s.type === 'tool_result');
    duration = resultStep?.duration;
  }

  return (
    <div className="min-w-0">
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        aria-expanded={expanded}
        className={`group/tool flex w-full items-center gap-2 rounded-xl py-1 text-left transition-colors ${
          isError
            ? 'border border-error/25 bg-error/5 px-2.5 py-1.5 hover:bg-error/10'
            : isRunning
              ? 'text-text-primary'
              : 'text-text-muted hover:text-text-primary'
        }`}
      >
        {/* Status / tool icon — quiet Codex treatment: no green checkmarks on completed steps */}
        <span
          className={`flex h-4 w-4 flex-shrink-0 items-center justify-center ${
            isError ? 'text-error' : isRunning ? 'text-accent' : 'text-text-muted'
          }`}
        >
          {isRunning ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : isError ? (
            <XCircle className="h-3.5 w-3.5" />
          ) : (
            getToolIcon(block.name)
          )}
        </span>

        {/* Label */}
        <span
          className={`min-w-0 truncate text-[13px] ${
            isRunning
              ? 'stream-shimmer-text text-text-secondary'
              : isError
                ? 'font-mono text-[12px] text-text-primary'
                : 'font-mono text-[12.5px] text-current'
          } ${isError && summary && !expanded ? 'max-w-[40%] flex-shrink-0' : ''}`}
        >
          {label}
        </span>

        {/* MCP badge */}
        {isMCPTool && mcpServerName && (
          <span className="flex-shrink-0 rounded-full border border-mcp/20 bg-mcp/10 px-1.5 py-px text-[10px] font-medium text-mcp">
            {mcpServerName}
          </span>
        )}

        {/* Summary / error / duration */}
        {isSuccess && summary && !expanded && (
          <span className="max-w-[200px] flex-shrink-0 truncate text-[12px] text-text-muted/75">
            {summary}
          </span>
        )}
        {isError && summary && !expanded && (
          <span
            className="line-clamp-2 min-w-0 flex-1 whitespace-normal break-words text-[11px] leading-4 text-error"
            title={errorText}
          >
            {summary}
          </span>
        )}
        {isError && !expanded && (
          <span className="flex-shrink-0 text-[11px] font-medium text-accent-text">
            {t('messageCard.viewReason')}
          </span>
        )}
        {validImages.length > 0 && (
          <span className="flex-shrink-0 text-[11.5px] text-text-muted">
            {t('messageCard.imagesCount', { count: validImages.length })}
          </span>
        )}
        {duration !== undefined && (
          <span className="flex-shrink-0 font-mono text-[11px] tabular-nums text-text-muted/70">
            {duration < 1000 ? `${duration}ms` : `${(duration / 1000).toFixed(1)}s`}
          </span>
        )}

        {/* Inline subtle chevron — revealed on hover or when expanded */}
        <ChevronRight
          className={`h-3.5 w-3.5 flex-shrink-0 text-text-muted/70 transition-all ${
            expanded
              ? 'rotate-90 opacity-100'
              : isError
                ? 'ml-auto opacity-80'
                : 'opacity-0 group-hover/tool:opacity-100'
          }`}
        />
      </button>

      {expanded && (
        <ToolExecutionDetails
          block={block}
          toolResult={toolResult}
          isError={isError}
          isRunning={isRunning}
        />
      )}
    </div>
  );
});
