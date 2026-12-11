// Codex-style queued follow-up prompt tray docked directly above the composer.
// Supports steering the active run, switching back to queue / reordering, inline editing, and removing.
import { useState, useRef, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Clock,
  CornerDownRight,
  ListOrdered,
  Paperclip,
  PencilLine,
  X,
} from 'lucide-react';
import type { QueuedTurn, QueuedTurnMode } from '../../types';

interface QueuedTurnsTrayProps {
  items: QueuedTurn[];
  onSetMode: (turnId: string, mode: QueuedTurnMode) => void | Promise<void>;
  onUpdate: (turnId: string, prompt: string) => void | Promise<void>;
  onReorder: (turnId: string, direction: 'up' | 'down' | 'top') => void | Promise<void>;
  onRemove: (turnId: string) => void | Promise<void>;
}

function getAttachmentCount(item: QueuedTurn): number {
  return item.content.filter((block) => block.type !== 'text').length;
}

export function QueuedTurnsTray({
  items,
  onSetMode,
  onUpdate,
  onReorder,
  onRemove,
}: QueuedTurnsTrayProps) {
  const { t } = useTranslation();
  const [editingTurnId, setEditingTurnId] = useState<string | null>(null);
  const [draftText, setDraftText] = useState('');
  const editInputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!editingTurnId) return;
    if (!items.some((item) => item.turnId === editingTurnId)) {
      setEditingTurnId(null);
      setDraftText('');
    }
  }, [editingTurnId, items]);

  useEffect(() => {
    if (!editingTurnId) return;
    const el = editInputRef.current;
    if (el) {
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }
  }, [editingTurnId]);

  if (items.length === 0) return null;

  const startEdit = (item: QueuedTurn) => {
    setEditingTurnId(item.turnId);
    setDraftText(item.prompt);
  };

  const cancelEdit = () => {
    setEditingTurnId(null);
    setDraftText('');
  };

  const commitEdit = async (item: QueuedTurn) => {
    const nextPrompt = draftText.trim();
    const hasAttachments = getAttachmentCount(item) > 0;
    if (!nextPrompt && !hasAttachments) {
      return;
    }
    setEditingTurnId(null);
    setDraftText('');
    await onUpdate(item.turnId, nextPrompt);
  };

  return (
    <div
      data-testid="queued-turns-tray"
      className="mb-2 overflow-hidden rounded-2xl border border-border-muted bg-surface-muted"
    >
      {/* Header */}
      <div className="flex h-8 items-center justify-between gap-2 border-b border-border-subtle px-3 text-[11.5px] text-text-muted">
        <div className="flex min-w-0 items-center gap-1.5 font-medium text-text-secondary">
          <ListOrdered className="h-3.5 w-3.5 flex-shrink-0 text-text-muted" />
          <span>{t('chat.queue.title', { count: items.length })}</span>
        </div>
        <span className="hidden truncate text-[11px] text-text-muted/85 sm:inline">
          {t('chat.queue.hint')}
        </span>
      </div>

      {/* Queue items */}
      <ul className="space-y-1 p-1.5">
        {items.map((item, index) => {
          const isEditing = editingTurnId === item.turnId;
          const isSteering = item.mode === 'steer';
          const attachmentCount = getAttachmentCount(item);

          return (
            <li
              key={item.turnId}
              className="rounded-xl px-2.5 py-2 transition-colors hover:bg-surface/80"
            >
              {isEditing ? (
                <div className="space-y-2">
                  <textarea
                    ref={editInputRef}
                    value={draftText}
                    onChange={(event) => setDraftText(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape') {
                        event.preventDefault();
                        cancelEdit();
                        return;
                      }
                      if (
                        event.key === 'Enter' &&
                        !event.shiftKey &&
                        !event.nativeEvent.isComposing
                      ) {
                        event.preventDefault();
                        void commitEdit(item);
                      }
                    }}
                    rows={2}
                    className="w-full resize-none rounded-lg border border-border-muted bg-surface px-2.5 py-1.5 text-[13px] leading-5 text-text-primary outline-none focus:border-accent"
                  />
                  <div className="flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={cancelEdit}
                      className="inline-flex h-7 items-center rounded-full border border-border bg-surface px-3 text-[12px] font-medium text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary"
                    >
                      {t('chat.queue.cancel')}
                    </button>
                    <button
                      type="button"
                      onClick={() => void commitEdit(item)}
                      disabled={!draftText.trim() && attachmentCount === 0}
                      className="inline-flex h-7 items-center gap-1 rounded-full bg-cta px-3 text-[12px] font-medium text-cta-foreground transition-colors hover:bg-cta-hover disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <Check className="h-3 w-3" />
                      <span>{t('chat.queue.save')}</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  {/* Status / order pill */}
                  {isSteering ? (
                    <span className="inline-flex flex-shrink-0 items-center gap-1 rounded-md border border-accent/25 bg-accent-muted px-1.5 py-0.5 text-[11px] font-medium text-accent-text">
                      <CornerDownRight className="h-3 w-3" />
                      <span>{t('chat.queue.modeSteer')}</span>
                    </span>
                  ) : (
                    <span className="inline-flex h-5 min-w-[24px] flex-shrink-0 items-center justify-center rounded-md border border-border-subtle bg-surface px-1 font-mono text-[11px] tabular-nums text-text-muted">
                      #{index + 1}
                    </span>
                  )}

                  {/* Prompt preview */}
                  <span
                    className="min-w-0 flex-1 truncate text-[13px] text-text-primary"
                    title={item.prompt}
                  >
                    {item.prompt || t('chat.queue.attachments', { count: attachmentCount })}
                  </span>

                  {attachmentCount > 0 && item.prompt && (
                    <span className="inline-flex flex-shrink-0 items-center gap-1 rounded-md border border-border-subtle bg-surface px-1.5 py-0.5 text-[11px] text-text-muted">
                      <Paperclip className="h-3 w-3" />
                      <span>{attachmentCount}</span>
                    </span>
                  )}

                  {/* Row actions: Steer / Queue, Reorder, Edit, Remove */}
                  <div className="flex flex-shrink-0 items-center gap-1">
                    {isSteering ? (
                      <button
                        type="button"
                        onClick={() => void onSetMode(item.turnId, 'queue')}
                        title={t('chat.queue.queueTooltip')}
                        className="inline-flex h-6 items-center gap-1 rounded-full border border-border bg-surface px-2.5 text-[11.5px] font-medium text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary"
                      >
                        <Clock className="h-3 w-3" />
                        <span>{t('chat.queue.actionQueue')}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void onSetMode(item.turnId, 'steer')}
                        title={t('chat.queue.steerTooltip')}
                        className="inline-flex h-6 items-center gap-1 rounded-full border border-accent/25 bg-accent-muted px-2.5 text-[11.5px] font-medium text-accent-text transition-colors hover:bg-accent/15"
                      >
                        <CornerDownRight className="h-3 w-3" />
                        <span>{t('chat.queue.actionSteer')}</span>
                      </button>
                    )}

                    {items.length > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={() => void onReorder(item.turnId, 'up')}
                          disabled={index === 0}
                          title={t('chat.queue.actionMoveUp')}
                          aria-label={t('chat.queue.actionMoveUp')}
                          className="flex h-6 w-6 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-surface-hover hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-35"
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void onReorder(item.turnId, 'down')}
                          disabled={index === items.length - 1}
                          title={t('chat.queue.actionMoveDown')}
                          aria-label={t('chat.queue.actionMoveDown')}
                          className="flex h-6 w-6 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-surface-hover hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-35"
                        >
                          <ArrowDown className="h-3 w-3" />
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => startEdit(item)}
                      title={t('chat.queue.actionEdit')}
                      aria-label={t('chat.queue.actionEdit')}
                      className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11.5px] text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary"
                    >
                      <PencilLine className="h-3 w-3" />
                      <span>{t('chat.queue.actionEdit')}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void onRemove(item.turnId)}
                      title={t('chat.queue.actionRemove')}
                      aria-label={t('chat.queue.actionRemove')}
                      className="flex h-6 w-6 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-error/10 hover:text-error"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
