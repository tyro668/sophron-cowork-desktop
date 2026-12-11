// Codex-style compact summary row for consecutive completed tool calls.
// Expands downward on click to reveal full command/file input & output details.
import { useState, memo } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronRight, FileText, Globe, Pencil, Search, Terminal } from 'lucide-react';
import { useAppStore } from '../../store';
import type { ContentBlock, Message, ToolUseContent } from '../../types';
import { getToolIcon, getToolLabel, shortenPath } from './toolHelpers';
import { findToolResult, ToolExecutionDetails, ToolUseBlock } from './ToolUseBlock';

const EMPTY_MESSAGES: Message[] = [];

type ToolCategory = 'command' | 'edit' | 'read' | 'search' | 'other';

function classifyTool(name: string): ToolCategory {
  const n = name.toLowerCase();
  if (n === 'bash' || n === 'execute_command') return 'command';
  if (n === 'write' || n === 'write_file' || n === 'edit' || n === 'edit_file') return 'edit';
  if (n === 'read' || n === 'read_file') return 'read';
  if (n === 'grep' || n === 'glob' || n === 'websearch' || n === 'webfetch') return 'search';
  return 'other';
}

function getFileName(input: Record<string, unknown> | undefined): string {
  const raw = String(input?.file_path || input?.path || '').trim();
  if (!raw) return '';
  const segments = raw.replace(/\\/g, '/').split('/').filter(Boolean);
  return segments.at(-1) ?? shortenPath(raw);
}

interface ToolActivityGroupProps {
  blocks: ToolUseContent[];
  allBlocks?: ContentBlock[];
  message?: Message;
}

export const ToolActivityGroup = memo(function ToolActivityGroup({
  blocks,
  allBlocks,
  message,
}: ToolActivityGroupProps) {
  const { t } = useTranslation();
  const allMessages = useAppStore((s) =>
    message?.sessionId
      ? (s.sessionStates[message.sessionId]?.messages ?? EMPTY_MESSAGES)
      : EMPTY_MESSAGES
  );
  const activeTurn = useAppStore((s) =>
    message?.sessionId ? (s.sessionStates[message.sessionId]?.activeTurn ?? null) : null
  );
  const [expanded, setExpanded] = useState(false);

  const sessionMessages = message?.sessionId ? allMessages : undefined;
  const resolved = blocks.map((block) => {
    const result = findToolResult(block.id, allBlocks, sessionMessages);
    const isError = result?.isError === true;
    const isRunning = !result && Boolean(activeTurn);
    return { block, result, isError, isRunning };
  });

  const hasErrorOrRunning = resolved.some((item) => item.isError || item.isRunning);

  // Never hide errors or actively running tool steps behind a collapsed summary.
  if (hasErrorOrRunning) {
    return (
      <div className="min-w-0 space-y-1">
        {blocks.map((block) => (
          <ToolUseBlock key={block.id} block={block} allBlocks={allBlocks} message={message} />
        ))}
      </div>
    );
  }

  // Single completed tool call — clean Codex one-liner, click expands input/output directly.
  if (resolved.length === 1) {
    const { block, result } = resolved[0];
    const nameLower = block.name.toLowerCase();
    const category = classifyTool(block.name);
    const fileName = getFileName(block.input);

    let icon = getToolIcon(block.name);
    let prefixText: string;
    let highlightText = '';

    if (category === 'edit' && fileName) {
      icon = <Pencil className="h-3.5 w-3.5" />;
      prefixText = t('messageCard.toolSummary.editedSingle');
      highlightText = fileName;
    } else if (category === 'read' && fileName) {
      icon = <FileText className="h-3.5 w-3.5" />;
      prefixText = t('messageCard.toolSummary.readSingle');
      highlightText = fileName;
    } else if (category === 'command') {
      icon = <Terminal className="h-3.5 w-3.5" />;
      prefixText = t('messageCard.toolSummary.ranCommands', { count: 1 });
    } else if (nameLower === 'webfetch') {
      icon = <Globe className="h-3.5 w-3.5" />;
      prefixText = t('messageCard.toolSummary.fetchedSingle');
      highlightText = String(block.input?.url || '').trim();
    } else if (category === 'search') {
      icon = <Search className="h-3.5 w-3.5" />;
      prefixText = t('messageCard.toolSummary.searchedSingle');
      highlightText = String(block.input?.pattern || block.input?.query || '').trim();
    } else {
      prefixText = getToolLabel(block.name, block.input, block.displayName);
    }

    return (
      <div className="min-w-0">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className="group/summary inline-flex max-w-full items-center gap-2 py-0.5 text-left text-[13px] text-text-muted transition-colors hover:text-text-primary"
        >
          <span className="flex h-4 w-4 flex-shrink-0 items-center justify-center text-text-muted group-hover/summary:text-text-secondary">
            {icon}
          </span>
          <span className="flex-shrink-0">{prefixText}</span>
          {highlightText && (
            <span className="min-w-0 truncate font-medium text-text-primary/85">
              {highlightText}
            </span>
          )}
          <ChevronRight
            className={`h-3.5 w-3.5 flex-shrink-0 text-text-muted/70 transition-all ${
              expanded ? 'rotate-90 opacity-100' : 'opacity-0 group-hover/summary:opacity-100'
            }`}
          />
        </button>

        {expanded && (
          <ToolExecutionDetails
            block={block}
            toolResult={result}
            isError={false}
            isRunning={false}
          />
        )}
      </div>
    );
  }

  // Multiple consecutive completed tool calls — aggregate into one quiet Codex summary line.
  const counts: Record<ToolCategory, number> = {
    command: 0,
    edit: 0,
    read: 0,
    search: 0,
    other: 0,
  };
  for (const { block } of resolved) {
    counts[classifyTool(block.name)] += 1;
  }

  const parts: string[] = [];
  if (counts.command > 0) {
    parts.push(t('messageCard.toolSummary.ranCommands', { count: counts.command }));
  }
  if (counts.read > 0) {
    parts.push(t('messageCard.toolSummary.readFiles', { count: counts.read }));
  }
  if (counts.edit > 0) {
    parts.push(t('messageCard.toolSummary.editedFiles', { count: counts.edit }));
  }
  if (counts.search > 0) {
    parts.push(t('messageCard.toolSummary.searched', { count: counts.search }));
  }
  if (counts.other > 0) {
    parts.push(t('messageCard.toolSummary.usedTools', { count: counts.other }));
  }
  const summaryText = parts.join(t('messageCard.toolSummary.separator'));
  const groupIcon =
    counts.command > 0 ? (
      <Terminal className="h-3.5 w-3.5" />
    ) : counts.edit > 0 ? (
      <Pencil className="h-3.5 w-3.5" />
    ) : counts.read > 0 ? (
      <FileText className="h-3.5 w-3.5" />
    ) : (
      getToolIcon(blocks[0].name)
    );

  return (
    <div className="min-w-0">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className="group/summary inline-flex max-w-full items-center gap-2 py-0.5 text-left text-[13px] text-text-muted transition-colors hover:text-text-primary"
      >
        <span className="flex h-4 w-4 flex-shrink-0 items-center justify-center text-text-muted group-hover/summary:text-text-secondary">
          {groupIcon}
        </span>
        <span className="min-w-0 truncate">{summaryText}</span>
        <ChevronRight
          className={`h-3.5 w-3.5 flex-shrink-0 text-text-muted/70 transition-all ${
            expanded ? 'rotate-90 opacity-100' : 'opacity-0 group-hover/summary:opacity-100'
          }`}
        />
      </button>

      {expanded && (
        <div className="mt-1.5 animate-fade-in space-y-1 rounded-xl border border-border-subtle bg-surface-muted/50 p-2">
          {blocks.map((block) => (
            <ToolUseBlock key={block.id} block={block} allBlocks={allBlocks} message={message} />
          ))}
        </div>
      )}
    </div>
  );
});
