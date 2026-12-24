import { BrandMark } from './BrandMark';
import { useAppStore } from '../store';
// MessageCard — top-level chat message renderer.
// Delegates block rendering to ContentBlockView and its sub-components.
import { useState, memo, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Copy, Check, Clock, PencilLine, RotateCcw, Wand2, XCircle } from 'lucide-react';
import type { Message, ContentBlock, ToolUseContent, ToolResultContent } from '../types';
import { ContentBlockView } from './message/ContentBlockView';
import { ToolActivityGroup } from './message/ToolActivityGroup';
import { DataObjectCards, extractDataObjects } from './message/DataObjectCards';
import { ChatScriptCards, type ChatScriptMessageInfo } from './message/ChatScriptCards';

interface MessageCardProps {
  message: Message;
  isStreaming?: boolean;
  /** Whether this assistant message opens a new turn and should render the quiet turn header. */
  showAssistantHeader?: boolean;
  /** User message: load its text back into the composer. */
  onEdit?: (text: string) => void;
  /** Send the original user content, including attachments, as a new turn. */
  onResend?: (content: ContentBlock[]) => void;
  /** Assistant message (last of a turn): re-ask the preceding user message. */
  onRegenerate?: () => void;
  /** 对话「转成脚本」: entry, backlink and proposal cards of this turn (last message only). */
  chatScript?: ChatScriptMessageInfo;
  sessionTitle?: string;
  /** Open the 转成脚本 confirm dialog for this turn. */
  onConvertToScript?: () => void;
}

type AssistantRenderItem =
  | { kind: 'block'; block: ContentBlock; key: string; isActivity: boolean }
  | { kind: 'tool_group'; blocks: ToolUseContent[]; key: string; isActivity: true };

function isGroupableToolUse(block: ContentBlock): block is ToolUseContent {
  return (
    block.type === 'tool_use' &&
    (block as ToolUseContent).name !== 'AskUserQuestion' &&
    (block as ToolUseContent).name !== 'TodoWrite'
  );
}

function isActivityBlock(block: ContentBlock): boolean {
  return block.type === 'thinking' || block.type === 'tool_use' || block.type === 'tool_result';
}

function formatMessageTimestamp(timestamp?: number): string {
  if (!timestamp || !Number.isFinite(timestamp)) return '';
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '';
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${month}/${day} ${hours}:${minutes}`;
}

export const MessageCard = memo(function MessageCard({
  message,
  isStreaming,
  showAssistantHeader = true,
  onEdit,
  onResend,
  onRegenerate,
  chatScript,
  sessionTitle,
  onConvertToScript,
}: MessageCardProps) {
  const { t } = useTranslation();
  const logoVariant = useAppStore((s) => s.settings.logoVariant);
  const isUser = message.role === 'user';
  const isQueued = message.localStatus === 'queued';
  const isCancelled = message.localStatus === 'cancelled';
  const rawContent = message.content as unknown;
  const contentBlocks = useMemo(
    () =>
      Array.isArray(rawContent)
        ? (rawContent as ContentBlock[])
        : [{ type: 'text', text: String(rawContent ?? '') } as ContentBlock],
    [rawContent]
  );
  const [copied, setCopied] = useState(false);

  // Build a set of tool_result IDs that have a matching tool_use (for merging)
  const mergedResultIds = useMemo(() => {
    const ids = new Set<string>();
    for (const b of contentBlocks) {
      if (b.type === 'tool_use') {
        const tu = b as ToolUseContent;
        const result = contentBlocks.find(
          (r) => r.type === 'tool_result' && (r as ToolResultContent).toolUseId === tu.id
        );
        if (result) ids.add((result as ToolResultContent).toolUseId);
      }
    }
    return ids;
  }, [contentBlocks]);

  // Extract text content for copying
  const getTextContent = () =>
    contentBlocks
      .filter((block) => block.type === 'text')
      .map((block) => (block as { type: 'text'; text: string }).text)
      .join('\n');

  const hasText = getTextContent().trim().length > 0;
  const dataObjects = useMemo(
    () =>
      isUser || isStreaming
        ? []
        : extractDataObjects(
            contentBlocks
              .filter((block) => block.type === 'text')
              .map((block) => (block as { text: string }).text)
          ),
    [contentBlocks, isUser, isStreaming]
  );

  const handleCopy = async () => {
    const text = getTextContent();
    if (text) {
      try {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } catch {
        // Clipboard unavailable
      }
    }
  };

  const assistantItems = useMemo<AssistantRenderItem[]>(() => {
    const items: AssistantRenderItem[] = [];
    let pendingTools: ToolUseContent[] = [];

    const flushTools = () => {
      if (pendingTools.length === 0) return;
      items.push({
        kind: 'tool_group',
        blocks: pendingTools,
        key: `tool-group-${pendingTools[0].id}`,
        isActivity: true,
      });
      pendingTools = [];
    };

    contentBlocks.forEach((block, index) => {
      if (
        block.type === 'tool_result' &&
        mergedResultIds.has((block as ToolResultContent).toolUseId)
      ) {
        return;
      }
      if (isGroupableToolUse(block)) {
        pendingTools.push(block);
        return;
      }
      flushTools();
      items.push({
        kind: 'block',
        block,
        key: 'id' in block ? (block as { id: string }).id : `block-${block.type}-${index}`,
        isActivity: isActivityBlock(block),
      });
    });

    flushTools();
    return items;
  }, [contentBlocks, mergedResultIds]);

  const formattedTimestamp = useMemo(
    () => formatMessageTimestamp(message.timestamp),
    [message.timestamp]
  );

  return (
    <div className="animate-fade-in">
      {isUser ? (
        // User message - right-aligned flat tinted bubble in the conversation flow.
        <div className="group flex flex-col items-end">
          <div
            className={`message-user max-w-[min(44rem,88%)] min-w-0 space-y-2 break-words px-4 py-2.5 text-[17px] leading-6 ${
              isQueued ? 'opacity-70 border-dashed' : ''
            } ${isCancelled ? 'opacity-60' : ''}`}
          >
            {isQueued && (
              <div className="mb-1 flex items-center gap-1 text-[11px] text-text-muted">
                <Clock className="w-3 h-3" />
                <span>{t('messageCard.queued')}</span>
              </div>
            )}
            {isCancelled && (
              <div className="mb-1 flex items-center gap-1 text-[11px] text-text-muted">
                <XCircle className="w-3 h-3" />
                <span>{t('messageCard.cancelled')}</span>
              </div>
            )}
            {contentBlocks.length === 0 ? (
              <span className="text-text-muted italic">{t('messageCard.emptyMessage')}</span>
            ) : (
              contentBlocks.map((block, index) => (
                <ContentBlockView
                  key={
                    'id' in block ? (block as { id: string }).id : `block-${block.type}-${index}`
                  }
                  block={block}
                  isUser={isUser}
                  isStreaming={isStreaming}
                />
              ))
            )}
          </div>
          <div className="mt-1 flex items-center justify-end gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
            <MessageActionButton onClick={handleCopy} title={t('messageCard.copyMessage')}>
              {copied ? <Check className="h-3 w-3 text-success" /> : <Copy className="h-3 w-3" />}
            </MessageActionButton>
            {onEdit && hasText && (
              <MessageActionButton
                onClick={() => onEdit(getTextContent())}
                title={t('messageCard.editMessage')}
              >
                <PencilLine className="h-3 w-3" />
              </MessageActionButton>
            )}
            {onResend && contentBlocks.length > 0 && (
              <MessageActionButton
                onClick={() => onResend(contentBlocks)}
                title={t('messageCard.resendMessage')}
              >
                <RotateCcw className="h-3 w-3" />
              </MessageActionButton>
            )}
          </div>
        </div>
      ) : (
        // Assistant message — flat Codex-style flow: quiet turn-scoped header, grouped activity rows, airy prose.
        <div className="group/assistant min-w-0">
          {showAssistantHeader && (
            <div
              data-testid="assistant-turn-header"
              className="mb-2 flex items-center gap-1.5 leading-4"
            >
              <BrandMark
                variant={logoVariant}
                className={logoVariant === 'mark' ? 'h-3.5 w-[24px]' : 'h-4 w-4'}
              />
              <span className="text-[length:var(--mac-caption,12px)] font-medium text-text-secondary">
                {t('common.appName')}
              </span>
              {formattedTimestamp && (
                <span className="select-none text-[length:var(--mac-caption,12px)] font-normal tabular-nums text-text-muted opacity-0 transition-opacity group-hover/assistant:opacity-100 group-focus-within/assistant:opacity-100">
                  {formattedTimestamp}
                </span>
              )}
            </div>
          )}
          {assistantItems.map((item, visibleIndex) => {
            const prevItem = visibleIndex > 0 ? assistantItems[visibleIndex - 1] : null;
            const spacingClass =
              visibleIndex === 0 ? '' : item.isActivity && prevItem?.isActivity ? 'mt-1.5' : 'mt-3';
            return (
              <div key={item.key} className={spacingClass}>
                {item.kind === 'tool_group' ? (
                  <ToolActivityGroup
                    blocks={item.blocks}
                    allBlocks={contentBlocks}
                    message={message}
                  />
                ) : (
                  <ContentBlockView
                    block={item.block}
                    isUser={isUser}
                    isStreaming={isStreaming}
                    allBlocks={contentBlocks}
                    message={message}
                  />
                )}
              </div>
            );
          })}
          {dataObjects.length > 0 && (
            <div className="mt-3">
              <DataObjectCards objects={dataObjects} />
            </div>
          )}
          {chatScript && !isStreaming && (
            <div className="mt-3">
              <ChatScriptCards info={chatScript} sessionTitle={sessionTitle ?? ''} />
            </div>
          )}
          {onRegenerate && !isStreaming && (
            <div className="mt-3 flex items-center gap-1 text-text-muted">
              <button
                type="button"
                onClick={handleCopy}
                title={copied ? t('messageCard.copied') : t('messageCard.copy')}
                aria-label={copied ? t('messageCard.copied') : t('messageCard.copy')}
                className="inline-flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-surface-hover hover:text-text-primary"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-success" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={onRegenerate}
                title={t('messageCard.regenerate')}
                aria-label={t('messageCard.regenerate')}
                className="inline-flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-surface-hover hover:text-text-primary"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
              {chatScript?.entry && onConvertToScript && (
                <button
                  type="button"
                  data-testid="chat-script-entry"
                  onClick={onConvertToScript}
                  className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs font-medium text-accent transition-colors hover:bg-accent-muted"
                >
                  <Wand2 className="h-3.5 w-3.5" />
                  {chatScript.entry === 'reconvert'
                    ? t('chatScript.reconvert')
                    : t('chatScript.convert')}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
});

function MessageActionButton({
  onClick,
  title,
  children,
}: {
  onClick: () => void;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={title}
      className="flex h-6 w-6 items-center justify-center rounded-full text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary"
    >
      {children}
    </button>
  );
}
