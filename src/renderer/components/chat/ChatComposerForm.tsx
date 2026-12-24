import { useRestartBlocker } from '../../utils/leave-guard';
import type { ClipboardEvent, DragEvent, FormEvent, MutableRefObject, RefObject } from 'react';
import { ArrowUp, AtSign, Plus, Square } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { AttachedFile, PastedImage } from '../../hooks/useComposerAttachments';
import type { useSkillMentions } from '../../hooks/useSkillMentions';
import type { AppConfig, CloudTableChatAttachment, QueuedTurn, QueuedTurnMode } from '../../types';
import { handleNewlineShortcut } from '../../utils/composer-keys';
import { AgentModelSelector } from '../AgentModelSelector';
import { ComposerAttachmentBar } from '../ComposerAttachmentBar';
import { PermissionPolicySelector } from '../PermissionPolicySelector';
import { SelectedSkillChips, SkillMentionMenu } from '../SkillMentionPicker';
import { QueuedTurnsTray } from './QueuedTurnsTray';

interface ChatComposerFormProps {
  prompt: string;
  isSubmitting: boolean;
  isDragging: boolean;
  canStop: boolean;
  hasSelectedModel: boolean;
  hasConfiguredModel: boolean;
  modelLabel: string;
  appConfig: AppConfig | null;
  pastedImages: PastedImage[];
  attachedFiles: AttachedFile[];
  attachedCloudTables: CloudTableChatAttachment[];
  queuedTurns?: QueuedTurn[];
  showPermissionMenu: boolean;
  showModelMenu: boolean;
  textareaRef: RefObject<HTMLTextAreaElement>;
  isComposingRef: MutableRefObject<boolean>;
  skillMentions: ReturnType<typeof useSkillMentions>;
  onSubmit: (e?: FormEvent) => void;
  onDragOver: (e: DragEvent) => void;
  onDragLeave: (e: DragEvent) => void;
  onDrop: (e: DragEvent) => void;
  onPaste: (e: ClipboardEvent) => void;
  onFileSelect: () => void;
  onRemoveImage: (index: number) => void;
  onRemoveFile: (index: number) => void;
  onRemoveCloudTable: (index: number) => void;
  onQueueSetMode?: (turnId: string, mode: QueuedTurnMode) => void | Promise<void>;
  onQueueUpdate?: (turnId: string, prompt: string) => void | Promise<void>;
  onQueueReorder?: (turnId: string, direction: 'up' | 'down' | 'top') => void | Promise<void>;
  onQueueRemove?: (turnId: string) => void | Promise<void>;
  onPermissionMenuOpenChange: (open: boolean) => void;
  onModelMenuOpenChange: (open: boolean) => void;
  onModelButtonClick: () => void;
  onModelOptionClick: (configSetId: string) => void;
  onStop: () => void;
}

export function ChatComposerForm({
  prompt,
  isSubmitting,
  isDragging,
  canStop,
  hasSelectedModel,
  hasConfiguredModel,
  modelLabel,
  appConfig,
  pastedImages,
  attachedFiles,
  attachedCloudTables,
  queuedTurns = [],
  showPermissionMenu,
  showModelMenu,
  textareaRef,
  isComposingRef,
  skillMentions,
  onSubmit,
  onDragOver,
  onDragLeave,
  onDrop,
  onPaste,
  onFileSelect,
  onRemoveImage,
  onRemoveFile,
  onRemoveCloudTable,
  onQueueSetMode,
  onQueueUpdate,
  onQueueReorder,
  onQueueRemove,
  onPermissionMenuOpenChange,
  onModelMenuOpenChange,
  onModelButtonClick,
  onModelOptionClick,
  onStop,
}: ChatComposerFormProps) {
  useRestartBlocker(
    Boolean(
      prompt.trim() ||
      isSubmitting ||
      canStop ||
      pastedImages.length ||
      attachedFiles.length ||
      attachedCloudTables.length ||
      queuedTurns.length
    )
  );
  const { t } = useTranslation();

  return (
    <div className="glass-panel-header border-b-0 pb-10 pt-2">
      <div className="mx-auto w-full max-w-[980px] px-4 sm:px-6">
        <form
          onSubmit={onSubmit}
          onDragOver={onDragOver}
          onDragLeave={onDragLeave}
          onDrop={onDrop}
          className="relative w-full"
        >
          {queuedTurns.length > 0 &&
            onQueueSetMode &&
            onQueueUpdate &&
            onQueueReorder &&
            onQueueRemove && (
              <QueuedTurnsTray
                items={queuedTurns}
                onSetMode={onQueueSetMode}
                onUpdate={onQueueUpdate}
                onReorder={onQueueReorder}
                onRemove={onQueueRemove}
              />
            )}

          <ComposerAttachmentBar
            pastedImages={pastedImages}
            attachedFiles={attachedFiles}
            attachedCloudTables={attachedCloudTables}
            onRemoveImage={onRemoveImage}
            onRemoveFile={onRemoveFile}
            onRemoveCloudTable={onRemoveCloudTable}
          />

          <div
            className={`chat-composer-panel flex min-h-[128px] flex-col rounded-[20px] border border-border bg-surface px-4 pb-2.5 pt-3.5 shadow-card transition-colors focus-within:border-accent/50 sm:min-h-[148px] ${
              isDragging ? 'ring-2 ring-accent bg-accent-muted' : ''
            }`}
          >
            <SkillMentionMenu
              open={skillMentions.isMentionMenuOpen}
              query={skillMentions.mentionQuery}
              skills={skillMentions.filteredSkills}
              highlightedIndex={skillMentions.highlightedIndex}
              onSelect={skillMentions.selectSkill}
            />
            <SelectedSkillChips
              skills={skillMentions.selectedSkills}
              disabled={isSubmitting}
              onRemove={skillMentions.removeSkill}
            />
            <textarea
              ref={textareaRef}
              value={prompt}
              onChange={skillMentions.handlePromptChange}
              onCompositionStart={() => {
                isComposingRef.current = true;
              }}
              onCompositionEnd={() => {
                isComposingRef.current = false;
              }}
              onPaste={onPaste}
              onKeyDown={(e) => {
                if (skillMentions.handlePromptKeyDown(e)) {
                  return;
                }
                // Enter to send; Ctrl+Enter (and Shift+Enter) for new line
                if (handleNewlineShortcut(e)) {
                  return;
                }
                if (e.key === 'Enter' && !e.shiftKey) {
                  if (e.nativeEvent.isComposing || isComposingRef.current || e.keyCode === 229) {
                    return;
                  }
                  e.preventDefault();
                  onSubmit();
                }
              }}
              placeholder={canStop ? t('chat.queuePlaceholder') : t('chat.typeMessage')}
              disabled={isSubmitting}
              rows={2}
              className="min-h-[58px] max-h-[200px] flex-1 resize-none overflow-y-auto border-none bg-transparent text-[15px] leading-6 text-text-primary outline-none placeholder:text-text-muted sm:min-h-[68px]"
            />

            <div className="mt-2 flex items-center justify-between gap-2 pt-1.5">
              <div className="flex min-w-0 items-center gap-1">
                <button
                  type="button"
                  onClick={onFileSelect}
                  disabled={isSubmitting}
                  className="composer-flat-button flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
                  title={t('welcome.attachFiles')}
                >
                  <Plus className="h-4 w-4" />
                </button>

                <button
                  type="button"
                  onClick={skillMentions.insertMentionTrigger}
                  disabled={isSubmitting}
                  className="composer-flat-button flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
                  title={t('welcome.mentionSkill')}
                  aria-label={t('welcome.mentionSkill')}
                >
                  <AtSign className="h-4 w-4" />
                </button>

                <PermissionPolicySelector
                  open={showPermissionMenu}
                  onOpenChange={onPermissionMenuOpenChange}
                  buttonClassName="composer-flat-pill inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[12.5px] font-medium"
                />
              </div>

              <div className="flex min-w-0 items-center gap-1.5">
                {hasConfiguredModel ? (
                  <AgentModelSelector
                    open={showModelMenu}
                    onOpenChange={onModelMenuOpenChange}
                    appConfig={appConfig}
                    fallbackLabel={modelLabel}
                    triggerClassName="composer-flat-pill hidden h-8 min-w-0 max-w-[16rem] items-center gap-1.5 rounded-full px-2.5 text-[12.5px] font-medium sm:inline-flex"
                    onSelect={onModelOptionClick}
                  />
                ) : (
                  <button
                    type="button"
                    onClick={onModelButtonClick}
                    className="composer-flat-pill hidden h-8 min-w-0 max-w-[16rem] items-center gap-1.5 rounded-full px-2.5 text-[12.5px] font-medium sm:inline-flex"
                    title={modelLabel}
                  >
                    <span className="truncate">{modelLabel}</span>
                  </button>
                )}

                {canStop && (
                  <button
                    type="button"
                    onClick={onStop}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border bg-surface-active text-text-primary transition-colors hover:bg-surface-hover"
                    title={t('chat.stop')}
                  >
                    <Square className="h-2.5 w-2.5" fill="currentColor" />
                  </button>
                )}
                <button
                  type="submit"
                  disabled={
                    (!prompt.trim() &&
                      !textareaRef.current?.value.trim() &&
                      pastedImages.length === 0 &&
                      attachedFiles.length === 0 &&
                      attachedCloudTables.length === 0) ||
                    !hasSelectedModel ||
                    isSubmitting
                  }
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground shadow-soft transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:bg-accent/25 disabled:text-accent/70 disabled:shadow-none"
                  title={t('chat.sendMessage')}
                >
                  <ArrowUp className="h-4 w-4" strokeWidth={2.25} />
                </button>
              </div>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
