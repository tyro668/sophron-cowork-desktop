import { useState, useRef, useEffect, useMemo, useCallback, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { automationClient } from '../features/automation/api/automation-client';
import {
  useActiveSessionId,
  useCurrentSession,
  useActiveSessionMessages,
  useActivePartialContent,
  useActiveTurn,
  usePendingTurns,
  useQueuedTurns,
  useActiveExecutionClock,
  useAppConfig,
} from '../store/selectors';
import { useAppStore } from '../store';
import { useIPC } from '../hooks/useIPC';
import { useChatScrollManager } from '../hooks/useChatScrollManager';
import {
  buildComposerContentBlocks,
  useComposerAttachments,
} from '../hooks/useComposerAttachments';
import { useComposerModelSwitcher } from '../hooks/useComposerModelSwitcher';
import { useSkillMentions } from '../hooks/useSkillMentions';
import { BUILTIN_LLM_PROVIDER } from '../../shared/builtin-llm';
import { ChatComposerForm } from './chat/ChatComposerForm';
import { getAgentModelLabel } from './AgentModelSelector';
import { ChatHeader } from './chat/ChatHeader';
import { ChatTurnNav, type ChatTurnItem } from './chat/ChatTurnNav';
import { MessageCard } from './MessageCard';
import type { ChatScriptMessageInfo } from './message/ChatScriptCards';
import { chatScriptAnchors, detectScheduleTime } from '../../shared/chat-to-script';
import type { ScriptPackageSummary } from '../../shared/automation/script-package';
import { TaskActivity } from './message/TaskActivity';
import { Button } from './ui';
import type {
  CloudTableChatAttachment,
  ContentBlock,
  Message,
  ToolResultContent,
  ToolUseContent,
} from '../types';
import { Clock, ArrowUp, ArrowDown } from 'lucide-react';

const EMPTY_CLOUD_TABLE_ATTACHMENTS: CloudTableChatAttachment[] = [];

function getMessageContentBlocks(message: Message): ContentBlock[] {
  const rawContent = message.content as unknown;
  if (Array.isArray(rawContent)) {
    return rawContent as ContentBlock[];
  }
  const text = String(rawContent ?? '');
  return text ? [{ type: 'text', text }] : [];
}

function hasVisibleAssistantBlocks(message: Message, toolUseIds: Set<string>): boolean {
  const blocks = getMessageContentBlocks(message);
  return blocks.some((block) => {
    if (block.type === 'tool_result') {
      return !toolUseIds.has((block as ToolResultContent).toolUseId);
    }
    if (block.type === 'text') {
      return Boolean((block as { type: 'text'; text?: string }).text?.trim());
    }
    if (block.type === 'thinking') {
      return Boolean((block as { type: 'thinking'; thinking?: string }).thinking?.trim());
    }
    return true;
  });
}

interface ChatViewProps {
  contextPanel?: ReactNode;
}

export function ChatView({ contextPanel }: ChatViewProps = {}) {
  const { t } = useTranslation();
  // Scoped selectors — each subscription only re-renders when its slice changes
  const activeSessionId = useActiveSessionId();
  const activeSession = useCurrentSession();
  const messages = useActiveSessionMessages();
  const { partialMessage, partialThinking } = useActivePartialContent();
  const activeTurn = useActiveTurn();
  const pendingTurns = usePendingTurns();
  const queuedTurns = useQueuedTurns();
  const executionClock = useActiveExecutionClock();
  const appConfig = useAppConfig();
  const setGlobalNotice = useAppStore((s) => s.setGlobalNotice);
  const chatScriptJobs = useAppStore((s) => s.chatScriptJobs);
  const scriptEditorOpen = useAppStore((s) => s.scriptEditor !== null);
  const openChatScriptDialog = useAppStore((s) => s.openChatScriptDialog);
  const [originPackages, setOriginPackages] = useState<ScriptPackageSummary[]>([]);
  const isConfigured = useAppStore((s) => s.isConfigured);
  const setShowSettings = useAppStore((s) => s.setShowSettings);
  const setSettingsTab = useAppStore((s) => s.setSettingsTab);
  const attachedCloudTables = useAppStore((s) =>
    activeSessionId
      ? (s.cloudTableChatDraftsBySession[activeSessionId] ?? EMPTY_CLOUD_TABLE_ATTACHMENTS)
      : EMPTY_CLOUD_TABLE_ATTACHMENTS
  );
  const removeCloudTableFromChat = useAppStore((s) => s.removeCloudTableFromChat);
  const clearCloudTablesFromChat = useAppStore((s) => s.clearCloudTablesFromChat);
  const {
    continueSession,
    getQueuedTurns,
    setQueuedTurnMode,
    updateQueuedTurn,
    reorderQueuedTurn,
    removeQueuedTurn,
    stopSession,
    isElectron,
  } = useIPC();
  const [prompt, setPrompt] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const notifyImageProcessError = useCallback(() => {
    setGlobalNotice({
      id: `image-process-failed-${Date.now()}`,
      type: 'warning',
      message: t('chat.imageProcessFailed'),
    });
  }, [setGlobalNotice, t]);
  const {
    pastedImages,
    setPastedImages,
    attachedFiles,
    setAttachedFiles,
    isDragging,
    handlePaste,
    handleFileSelect,
    handleDragOver,
    handleDragLeave,
    handleDrop,
    removeImage,
    removeFile,
  } = useComposerAttachments({
    isElectron,
    onImageProcessError: notifyImageProcessError,
  });
  const [showModelMenu, setShowModelMenu] = useState(false);
  const [showPermissionMenu, setShowPermissionMenu] = useState(false);
  const closeModelMenu = useCallback(() => setShowModelMenu(false), []);
  const { handleModelOptionClick } = useComposerModelSwitcher({
    isElectron,
    onCloseMenu: closeModelMenu,
  });
  const isComposingRef = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const hasActiveTurn = Boolean(activeTurn);
  const pendingCount = pendingTurns.length;
  const isSessionRunning = activeSession?.status === 'running';
  const canStop = isSessionRunning || hasActiveTurn || pendingCount > 0;
  const modelLabel = getAgentModelLabel(appConfig, t('chat.noModel'));
  const hasSelectedModel = Boolean(appConfig?.model?.trim());
  const hasConfiguredModel = Boolean(
    isConfigured && (appConfig?.model?.trim() || appConfig?.provider === BUILTIN_LLM_PROVIDER)
  );
  const skillMentions = useSkillMentions({
    prompt,
    setPrompt,
    textareaRef,
    isElectron,
  });

  const displayedMessages = useMemo(() => {
    const queuedMessageIds = new Set(queuedTurns.map((item) => item.messageId));
    const visibleMessages = messages.filter(
      (message) => message.localStatus !== 'queued' && !queuedMessageIds.has(message.id)
    );
    if (!activeSessionId) return visibleMessages;
    // While a turn is active, keep a pending assistant reply slot anchored to
    // the turn's user message — it hosts streamed content and the activity
    // indicator so the loading state reads as part of the reply.
    if (!activeTurn?.userMessageId) return visibleMessages;
    const anchorIndex = visibleMessages.findIndex(
      (message) => message.id === activeTurn.userMessageId
    );
    if (anchorIndex === -1) return visibleMessages;

    let insertIndex = anchorIndex + 1;
    while (insertIndex < visibleMessages.length) {
      if (
        visibleMessages[insertIndex].role === 'user' &&
        pendingTurns.includes(visibleMessages[insertIndex].id)
      ) {
        break;
      }
      insertIndex += 1;
    }

    const contentBlocks: ContentBlock[] = [];
    if (partialThinking) {
      contentBlocks.push({ type: 'thinking', thinking: partialThinking });
    }
    if (partialMessage) {
      contentBlocks.push({ type: 'text', text: partialMessage });
    }

    const streamingMessage: Message = {
      id: `partial-${activeSessionId}`,
      sessionId: activeSessionId,
      role: 'assistant',
      content: contentBlocks,
      timestamp: Date.now(),
    };

    return [
      ...visibleMessages.slice(0, insertIndex),
      streamingMessage,
      ...visibleMessages.slice(insertIndex),
    ];
  }, [
    activeSessionId,
    activeTurn?.userMessageId,
    messages,
    partialMessage,
    partialThinking,
    pendingTurns,
    queuedTurns,
  ]);

  // Format execution time for display
  const formatExecutionTime = useCallback((ms: number): string => {
    if (ms < 1000) return `${ms}ms`;
    if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
    const minutes = Math.floor(ms / 60000);
    const seconds = ((ms % 60000) / 1000).toFixed(0);
    return `${minutes}m ${seconds}s`;
  }, []);

  // --- Real-time execution timer ---
  const [clockNow, setClockNow] = useState(() => Date.now());

  useEffect(() => {
    const isActive = Boolean(executionClock?.startAt && executionClock.endAt === null);
    if (!isActive) {
      return;
    }
    setClockNow(Date.now());
    const interval = setInterval(() => {
      setClockNow(Date.now());
    }, 500);
    return () => clearInterval(interval);
  }, [executionClock?.startAt, executionClock?.endAt]);

  const liveElapsed =
    executionClock?.startAt == null
      ? 0
      : Math.max(0, (executionClock.endAt ?? clockNow) - executionClock.startAt);
  const timerActive = Boolean(executionClock?.startAt && executionClock.endAt === null);

  const {
    messagesEndRef,
    scrollContainerRef,
    messagesContainerRef,
    showBackToTop,
    showScrollToBottom,
    scrollToConversationTop,
    scrollToConversationBottom,
  } = useChatScrollManager({
    activeSessionId,
    messageCount: messages.length,
    displayedMessageCount: displayedMessages.length,
    partialLength: partialMessage.length + partialThinking.length,
    isStreaming: hasActiveTurn,
  });

  useEffect(() => {
    textareaRef.current?.focus();
    if (activeSessionId && isElectron) {
      void getQueuedTurns(activeSessionId);
    }
  }, [activeSessionId, getQueuedTurns, isElectron]);

  const removeCloudTable = (index: number) => {
    if (!activeSessionId) return;
    const table = attachedCloudTables[index];
    if (!table) return;
    removeCloudTableFromChat(activeSessionId, table.id);
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();

    // Get value from ref to handle both controlled and uncontrolled cases
    const currentPrompt = textareaRef.current?.value || prompt;

    if (
      (!currentPrompt.trim() &&
        pastedImages.length === 0 &&
        attachedFiles.length === 0 &&
        attachedCloudTables.length === 0) ||
      !activeSessionId ||
      !hasSelectedModel ||
      isSubmitting
    )
      return;

    setIsSubmitting(true);
    try {
      const contentBlocks = buildComposerContentBlocks({
        prompt: currentPrompt,
        pastedImages,
        attachedFiles,
        attachedCloudTables,
      });

      // Send message with content blocks
      await continueSession(activeSessionId, contentBlocks, {
        selectedSkillNames: skillMentions.selectedSkillNames,
      });

      // Clean up
      setPrompt('');
      if (textareaRef.current) {
        textareaRef.current.value = '';
      }
      pastedImages.forEach((img) => URL.revokeObjectURL(img.url));
      setPastedImages([]);
      setAttachedFiles([]);
      clearCloudTablesFromChat(activeSessionId);
      skillMentions.clearSelectedSkills();
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleStop = () => {
    if (activeSessionId) {
      stopSession(activeSessionId);
    }
  };

  const handleOpenModelSettings = () => {
    setSettingsTab('api');
    setShowSettings(true);
  };

  const handleModelButtonClick = () => {
    if (!hasConfiguredModel) {
      handleOpenModelSettings();
      return;
    }

    setShowPermissionMenu(false);
    setShowModelMenu((open) => !open);
  };

  const handlePermissionMenuOpenChange = (open: boolean) => {
    setShowPermissionMenu(open);
    if (open) {
      setShowModelMenu(false);
    }
  };

  const canActOnMessages = Boolean(activeSessionId) && !activeTurn && !isSubmitting;
  const editIntoComposer = useCallback((text: string) => {
    setPrompt(text);
    if (textareaRef.current) {
      textareaRef.current.value = text;
      requestAnimationFrame(() => {
        textareaRef.current?.focus();
        textareaRef.current?.setSelectionRange(text.length, text.length);
      });
    }
  }, []);
  const resendContent = useCallback(
    (content: ContentBlock[]) => {
      if (!activeSessionId || !content.length) return;
      void continueSession(activeSessionId, content, {});
    },
    [activeSessionId, continueSession]
  );
  const findPreviousUserContent = (index: number): ContentBlock[] | undefined => {
    for (let i = index - 1; i >= 0; i -= 1) {
      const candidate = displayedMessages[i];
      if (candidate.role !== 'user') continue;
      const content = candidate.content as unknown;
      if (Array.isArray(content)) return content.length ? content : undefined;
      const text = String(content ?? '').trim();
      return text ? [{ type: 'text', text }] : undefined;
    }
  };

  // 对话「转成脚本」: packages generated from this conversation (backlink cards). Reloaded when
  // the editor closes or a generation job changes.
  useEffect(() => {
    if (!activeSessionId || !automationClient.isAvailable() || scriptEditorOpen) return;
    let cancelled = false;
    void automationClient.scripts
      .list()
      .then((list) => {
        if (!cancelled)
          setOriginPackages(list.filter((pkg) => pkg.origin?.sessionId === activeSessionId));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [activeSessionId, scriptEditorOpen, chatScriptJobs]);

  // Entry (strict trigger), backlink, job and proposal cards, under the last message of a turn.
  const chatScriptByMessage = useMemo(() => {
    const result = new Map<string, ChatScriptMessageInfo>();
    if (!activeSessionId) return result;
    const anchors = chatScriptAnchors(messages, {
      running: Boolean(activeTurn) || isSubmitting,
      sessionError: activeSession?.status === 'error',
    });
    const packagesByAnchor = new Map<string, ScriptPackageSummary[]>();
    for (const pkg of originPackages) {
      const key = pkg.origin!.messageId;
      packagesByAnchor.set(key, [...(packagesByAnchor.get(key) ?? []), pkg]);
    }
    const ids = new Set([
      ...anchors.keys(),
      ...packagesByAnchor.keys(),
      ...Object.keys(chatScriptJobs),
    ]);
    for (const id of ids) {
      const anchor = anchors.get(id);
      const packages = packagesByAnchor.get(id) ?? [];
      const job =
        chatScriptJobs[id]?.sessionId === activeSessionId ? chatScriptJobs[id] : undefined;
      if (!anchor && packages.length === 0 && !job) continue;
      result.set(id, {
        sessionId: activeSessionId,
        ...(anchor?.eligible && job?.status !== 'running'
          ? { entry: packages.length > 0 ? ('reconvert' as const) : ('convert' as const) }
          : {}),
        packages,
        ...(job ? { job } : {}),
        ...(anchor?.proposal
          ? {
              proposal: {
                target: anchor.proposal.target,
                scheduleTime:
                  anchor.proposal.scheduleTime ?? detectScheduleTime(anchor.turn.userText),
              },
            }
          : {}),
      });
    }
    return result;
  }, [
    activeSessionId,
    messages,
    activeTurn,
    isSubmitting,
    activeSession?.status,
    originPackages,
    chatScriptJobs,
  ]);

  const turnNavItems = useMemo<ChatTurnItem[]>(() => {
    const items: ChatTurnItem[] = [];
    for (const msg of displayedMessages) {
      if (msg.role !== 'user') continue;
      let label = '';
      const rawContent = msg.content as unknown;
      if (Array.isArray(rawContent)) {
        const textPart = (rawContent as ContentBlock[]).find((b) => b.type === 'text') as
          { type: 'text'; text: string } | undefined;
        label = textPart?.text?.trim() ?? '';
      } else if (typeof rawContent === 'string') {
        label = rawContent.trim();
      }
      items.push({
        id: String(msg.id),
        label: label.length > 60 ? `${label.slice(0, 57)}...` : label || t('messageCard.request'),
      });
    }
    return items;
  }, [displayedMessages, t]);

  const toolUseIdsInSession = useMemo(() => {
    const ids = new Set<string>();
    for (const msg of displayedMessages) {
      for (const block of getMessageContentBlocks(msg)) {
        if (block.type === 'tool_use') {
          ids.add((block as ToolUseContent).id);
        }
      }
    }
    return ids;
  }, [displayedMessages]);

  const messageElements = useMemo(() => {
    const rows: ReactNode[] = [];
    let hasShownHeaderInCurrentTurn = false;
    let renderedCount = 0;

    displayedMessages.forEach((message, index) => {
      const isPendingReply = typeof message.id === 'string' && message.id.startsWith('partial-');
      if (message.role === 'user') {
        hasShownHeaderInCurrentTurn = false;
      }

      const isLastInAssistantRun =
        message.role === 'assistant' && displayedMessages[index + 1]?.role !== 'assistant';
      const chatScriptInfo = isLastInAssistantRun
        ? chatScriptByMessage.get(String(message.id))
        : undefined;
      const regenerateContent =
        canActOnMessages && isLastInAssistantRun && !isPendingReply
          ? findPreviousUserContent(index)
          : undefined;

      // Skip intermediate assistant rows whose only blocks are tool_results already merged
      // into an earlier ToolUseBlock/ToolActivityGroup, preventing empty gaps in a turn.
      if (
        message.role === 'assistant' &&
        !isPendingReply &&
        !chatScriptInfo &&
        !regenerateContent &&
        !hasVisibleAssistantBlocks(message, toolUseIdsInSession)
      ) {
        return;
      }

      const showAssistantHeader = message.role === 'assistant' && !hasShownHeaderInCurrentTurn;
      if (message.role === 'assistant') {
        hasShownHeaderInCurrentTurn = true;
      }

      const startsTurn = message.role === 'user' || showAssistantHeader;
      const rowSpacingClass = renderedCount === 0 ? '' : startsTurn ? 'mt-5' : 'mt-2';
      renderedCount += 1;

      rows.push(
        <div
          key={message.id}
          data-turn-id={message.role === 'user' ? String(message.id) : undefined}
          className={`chat-message-row ${rowSpacingClass}`}
        >
          <MessageCard
            message={message}
            isStreaming={isPendingReply}
            showAssistantHeader={showAssistantHeader}
            chatScript={chatScriptInfo}
            sessionTitle={activeSession?.title}
            onConvertToScript={
              activeSessionId
                ? () =>
                    openChatScriptDialog({
                      sessionId: activeSessionId,
                      messageId: String(message.id),
                    })
                : undefined
            }
            onEdit={canActOnMessages && message.role === 'user' ? editIntoComposer : undefined}
            onResend={canActOnMessages && message.role === 'user' ? resendContent : undefined}
            onRegenerate={regenerateContent ? () => resendContent(regenerateContent) : undefined}
          />
          {isPendingReply && activeSessionId && activeTurn && (
            <TaskActivity
              sessionId={activeSessionId}
              activeTurnStepId={activeTurn.stepId}
              hasStreamingText={Boolean(partialMessage.trim() || partialThinking.trim())}
              elapsedMs={liveElapsed}
              now={clockNow}
            />
          )}
        </div>
      );
    });

    return rows;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    displayedMessages,
    toolUseIdsInSession,
    chatScriptByMessage,
    openChatScriptDialog,
    activeSession?.title,
    canActOnMessages,
    editIntoComposer,
    resendContent,
    activeSessionId,
    activeTurn,
    partialMessage,
    partialThinking,
    liveElapsed,
    clockNow,
  ]);

  // Fallback only when the turn's anchor message isn't in the list (no pending
  // reply row was inserted) — otherwise the indicator lives inside the reply.
  const showStandaloneActivity = Boolean(
    activeSessionId &&
    activeTurn &&
    !displayedMessages.some(
      (message) => typeof message.id === 'string' && message.id.startsWith('partial-')
    )
  );

  if (!activeSession) {
    return (
      <div className="flex-1 flex items-center justify-center text-text-muted">
        <span>{t('chat.loadingConversation')}</span>
      </div>
    );
  }

  return (
    <div className="relative flex-1 flex flex-col overflow-hidden bg-transparent">
      <ChatHeader title={activeSession.title} isElectron={isElectron} />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
          {/* Messages */}
          <div className="relative flex min-h-0 flex-1 flex-col">
            <ChatTurnNav turns={turnNavItems} scrollContainerRef={scrollContainerRef} />

            {showBackToTop && (
              <div className="pointer-events-none absolute left-1/2 top-3 z-20 -translate-x-1/2">
                <Button
                  variant="secondary"
                  size="icon"
                  onClick={scrollToConversationTop}
                  aria-label={t('chat.backToTop')}
                  title={t('chat.backToTop')}
                  className="pointer-events-auto h-8 w-8 rounded-full border-border-subtle bg-surface text-text-secondary shadow-card hover:text-text-primary"
                >
                  <ArrowUp className="h-4 w-4" />
                </Button>
              </div>
            )}

            <div ref={scrollContainerRef} className="flex-1 overflow-y-auto [overflow-anchor:none]">
              <div
                ref={messagesContainerRef}
                className="w-full max-w-[980px] mx-auto py-4 px-4 lg:px-5"
              >
                {displayedMessages.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-28 text-text-muted space-y-3 text-center">
                    <p className="text-[11px] uppercase tracking-[0.16em] text-text-muted/80">
                      {t('common.appName')}
                    </p>
                    <p className="text-base text-text-secondary">{t('chat.startConversation')}</p>
                  </div>
                ) : (
                  messageElements
                )}

                {showStandaloneActivity && activeSessionId && activeTurn && (
                  <TaskActivity
                    sessionId={activeSessionId}
                    activeTurnStepId={activeTurn.stepId}
                    hasStreamingText={Boolean(partialMessage.trim() || partialThinking.trim())}
                    elapsedMs={liveElapsed}
                    now={clockNow}
                  />
                )}

                {/* Real-time execution timer */}
                {!hasActiveTurn && liveElapsed > 0 && (
                  <div className="mt-2 flex items-center gap-1.5 font-mono text-[11px] tabular-nums text-text-muted/85">
                    <Clock className="h-3 w-3" />
                    <span>
                      {timerActive
                        ? formatExecutionTime(liveElapsed)
                        : t('messageCard.executionTime', {
                            time: formatExecutionTime(liveElapsed),
                          })}
                    </span>
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>
            </div>

            {showScrollToBottom && (
              <div className="pointer-events-none absolute bottom-3 left-1/2 z-20 -translate-x-1/2">
                <Button
                  variant="secondary"
                  size="icon"
                  onClick={scrollToConversationBottom}
                  aria-label={t('chat.scrollToBottom')}
                  title={t('chat.scrollToBottom')}
                  className="pointer-events-auto h-8 w-8 rounded-full border-border-subtle bg-surface text-text-secondary shadow-card hover:text-text-primary"
                >
                  <ArrowDown className="h-4 w-4" />
                </Button>
              </div>
            )}
          </div>

          <ChatComposerForm
            prompt={prompt}
            isSubmitting={isSubmitting}
            isDragging={isDragging}
            canStop={canStop}
            hasSelectedModel={hasSelectedModel}
            hasConfiguredModel={hasConfiguredModel}
            modelLabel={modelLabel}
            appConfig={appConfig}
            pastedImages={pastedImages}
            attachedFiles={attachedFiles}
            attachedCloudTables={attachedCloudTables}
            queuedTurns={queuedTurns}
            showPermissionMenu={showPermissionMenu}
            showModelMenu={showModelMenu}
            textareaRef={textareaRef}
            isComposingRef={isComposingRef}
            skillMentions={skillMentions}
            onSubmit={handleSubmit}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onPaste={handlePaste}
            onFileSelect={handleFileSelect}
            onRemoveImage={removeImage}
            onRemoveFile={removeFile}
            onRemoveCloudTable={removeCloudTable}
            onQueueSetMode={
              activeSessionId
                ? async (turnId, mode) => {
                    await setQueuedTurnMode(activeSessionId, turnId, mode);
                  }
                : undefined
            }
            onQueueUpdate={
              activeSessionId
                ? async (turnId, nextPrompt) => {
                    await updateQueuedTurn(activeSessionId, turnId, nextPrompt);
                  }
                : undefined
            }
            onQueueReorder={
              activeSessionId
                ? async (turnId, direction) => {
                    await reorderQueuedTurn(activeSessionId, turnId, direction);
                  }
                : undefined
            }
            onQueueRemove={
              activeSessionId
                ? async (turnId) => {
                    await removeQueuedTurn(activeSessionId, turnId);
                  }
                : undefined
            }
            onPermissionMenuOpenChange={handlePermissionMenuOpenChange}
            onModelMenuOpenChange={(open) => {
              setShowModelMenu(open);
              if (open) setShowPermissionMenu(false);
            }}
            onModelButtonClick={handleModelButtonClick}
            onModelOptionClick={(configSetId) => void handleModelOptionClick(configSetId)}
            onStop={handleStop}
          />
        </div>

        {contextPanel}
      </div>
    </div>
  );
}
