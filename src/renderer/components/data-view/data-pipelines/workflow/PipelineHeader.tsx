import type { RefObject } from 'react';
import {
  ArrowLeft,
  FileText,
  LoaderCircle,
  MoreVertical,
  PencilLine,
  Play,
  Sparkles,
  Upload,
  Workflow,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { GlassDropdownMenu, GlassMenuItem } from '../../../GlassDropdownMenu';
import { Button } from '../../../ui/button';

interface PipelineHeaderProps {
  pipelineTitle: string;
  isEditingPipelineTitle: boolean;
  pipelineTitleInputRef: RefObject<HTMLInputElement>;
  isBusy: boolean;
  hasWorkflow: boolean;
  isWorkflowDirty: boolean;
  saving: boolean;
  nodeCount: number;
  runningKind: 'trial' | 'run' | null;
  workflowMenuOpen: boolean;
  onBack: () => void;
  onTitleChange: (title: string) => void;
  onTitleBlur: () => void;
  onTitleCancel: () => void;
  onStartEditTitle: () => void;
  onOpenAiDialog: () => void;
  onSaveWorkflow: () => void;
  onTrialRun: () => void;
  onSaveAndRun: () => void;
  onWorkflowMenuOpenChange: (open: boolean) => void;
  onOpenExplainDialog: () => void;
  onOpenImportDsl: () => void;
  onOpenExportDsl: () => void;
}

export function PipelineHeader({
  pipelineTitle,
  isEditingPipelineTitle,
  pipelineTitleInputRef,
  isBusy,
  hasWorkflow,
  isWorkflowDirty,
  saving,
  nodeCount,
  runningKind,
  workflowMenuOpen,
  onBack,
  onTitleChange,
  onTitleBlur,
  onTitleCancel,
  onStartEditTitle,
  onOpenAiDialog,
  onSaveWorkflow,
  onTrialRun,
  onSaveAndRun,
  onWorkflowMenuOpenChange,
  onOpenExplainDialog,
  onOpenImportDsl,
  onOpenExportDsl,
}: PipelineHeaderProps) {
  const { t } = useTranslation();

  return (
    <div className="flex h-12 flex-shrink-0 items-stretch justify-between border-b border-border-subtle bg-surface">
      <div className="flex min-w-0 flex-1 items-stretch">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex w-[232px] flex-shrink-0 items-center gap-1.5 border-r border-border-subtle px-3 text-xs font-medium text-text-secondary transition-colors hover:bg-accent-muted hover:text-accent"
          data-testid="pipeline-back-cell"
        >
          <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{t('data.editor.back')}</span>
        </button>
        <div className="flex min-w-0 flex-1 items-center gap-1.5 px-3">
          {isEditingPipelineTitle ? (
            <input
              ref={pipelineTitleInputRef}
              value={pipelineTitle}
              maxLength={80}
              onChange={(event) => onTitleChange(event.target.value)}
              onBlur={onTitleBlur}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.currentTarget.blur();
                }
                if (event.key === 'Escape') {
                  onTitleCancel();
                }
              }}
              className="h-8 min-w-0 max-w-[22rem] flex-1 border-0 border-b border-accent bg-transparent px-0 text-[14px] font-semibold text-text-primary outline-none"
            />
          ) : (
            <h1 className="truncate text-[14px] font-semibold text-text-primary">
              {pipelineTitle}
            </h1>
          )}
          {!isEditingPipelineTitle && (
            <button
              type="button"
              onClick={onStartEditTitle}
              disabled={isBusy}
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-none text-text-muted transition-colors hover:bg-accent-muted hover:text-accent disabled:cursor-not-allowed disabled:opacity-45"
              title={t('common.edit')}
            >
              <PencilLine className="h-3.5 w-3.5" />
              <span className="sr-only">{t('common.edit')}</span>
            </button>
          )}
        </div>
      </div>

      {/* 扁平贴边顶栏：主次分明（AI 生成 / 保存 / 试运行 / 实底主操作「保存并运行」 / 更多） */}
      <div className="flex shrink-0 items-stretch">
        <Button
          variant="ghost"
          onClick={onOpenAiDialog}
          disabled={isBusy || !hasWorkflow}
          className="h-full gap-1.5 rounded-none border-0 border-l border-border-subtle bg-transparent px-3.5 text-xs font-medium text-text-secondary shadow-none hover:bg-accent-muted hover:text-accent"
        >
          <Sparkles className="h-3.5 w-3.5 text-accent" />
          {t('data.workflow.aiGenerate')}
        </Button>

        <Button
          variant="ghost"
          onClick={onSaveWorkflow}
          disabled={isBusy || !hasWorkflow || !isWorkflowDirty}
          className={`h-full rounded-none border-0 border-l border-border-subtle bg-transparent px-3.5 text-xs font-medium shadow-none hover:bg-accent-muted hover:text-accent ${
            isWorkflowDirty ? 'text-text-primary' : 'text-text-secondary'
          }`}
        >
          {saving ? t('common.saving') : t('common.save')}
        </Button>

        <Button
          variant="ghost"
          onClick={onTrialRun}
          disabled={isBusy || !hasWorkflow}
          data-testid="pipeline-trial-run"
          className={`h-full gap-1.5 rounded-none border-0 border-l border-border-subtle bg-transparent px-3.5 text-xs font-medium shadow-none ${
            runningKind === 'trial'
              ? 'bg-accent-muted/60 text-accent disabled:opacity-100'
              : 'text-text-secondary hover:bg-accent-muted hover:text-accent'
          }`}
        >
          {runningKind === 'trial' && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />}
          {runningKind === 'trial' ? t('data.workflow.runningShort') : t('data.editor.trialRun')}
        </Button>

        <Button
          variant="ghost"
          onClick={onSaveAndRun}
          disabled={isBusy || !hasWorkflow}
          data-testid="pipeline-save-and-run"
          className={`h-full gap-1.5 rounded-none border-0 border-l border-border-subtle bg-accent px-4 text-xs font-semibold text-accent-foreground shadow-none hover:bg-accent-hover hover:text-accent-foreground disabled:bg-surface-muted disabled:text-text-muted ${
            runningKind === 'run' ? 'bg-accent-hover disabled:bg-accent disabled:text-accent-foreground disabled:opacity-100' : ''
          }`}
        >
          {runningKind === 'run' ? (
            <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Play className="h-3.5 w-3.5" />
          )}
          {runningKind === 'run' ? t('data.workflow.runningShort') : t('data.editor.saveAndRun')}
        </Button>

        <GlassDropdownMenu
          open={workflowMenuOpen}
          onOpenChange={onWorkflowMenuOpenChange}
          align="end"
          contentClassName="w-40"
          trigger={
            <button
              type="button"
              disabled={isBusy || !hasWorkflow}
              className="inline-flex h-full w-10 items-center justify-center rounded-none border-l border-border-subtle text-text-secondary transition-colors hover:bg-accent-muted hover:text-accent disabled:cursor-not-allowed disabled:opacity-45"
              title={t('data.actions.more')}
              aria-label={t('data.actions.more')}
            >
              <MoreVertical className="h-4 w-4" />
            </button>
          }
        >
          <GlassMenuItem
            icon={<FileText className="h-3.5 w-3.5" />}
            onSelect={onOpenExplainDialog}
            disabled={nodeCount === 0}
          >
            {t('data.workflow.explainTitle')}
          </GlassMenuItem>
          <GlassMenuItem icon={<Upload className="h-3.5 w-3.5" />} onSelect={onOpenImportDsl}>
            {t('data.workflow.importDsl')}
          </GlassMenuItem>
          <GlassMenuItem icon={<Workflow className="h-3.5 w-3.5" />} onSelect={onOpenExportDsl}>
            {t('data.workflow.exportDsl')}
          </GlassMenuItem>
        </GlassDropdownMenu>
      </div>
    </div>
  );
}
