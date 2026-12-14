import type { RefObject } from 'react';
import {
  ArrowLeft,
  CloudCheck,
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
import {
  pillAccentClass,
  pillGhostClass,
  pillPrimaryClass,
  pillSecondaryClass,
  roundIconButtonClass,
} from '../../../ui/pill-styles';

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
    <div className="flex h-16 flex-shrink-0 items-center justify-between gap-3 border-b border-border-subtle bg-surface px-3">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <button
          type="button"
          onClick={onBack}
          className={`${pillGhostClass} h-8 px-3 text-sm`}
          data-testid="pipeline-back-cell"
        >
          <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{t('data.editor.back')}</span>
        </button>
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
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
              className="h-8 min-w-0 max-w-[22rem] flex-1 rounded-xl border border-accent bg-surface px-2.5 text-[18px] font-semibold text-text-primary outline-none ring-2 ring-accent/15"
            />
          ) : (
            <h1 className="truncate text-[18px] font-semibold text-text-primary">
              {pipelineTitle}
            </h1>
          )}
          {!isEditingPipelineTitle && (
            <button
              type="button"
              onClick={onStartEditTitle}
              disabled={isBusy}
              className={`${roundIconButtonClass} h-7 w-7`}
              title={t('common.edit')}
            >
              <PencilLine className="h-3.5 w-3.5" />
              <span className="sr-only">{t('common.edit')}</span>
            </button>
          )}
          {!isWorkflowDirty && hasWorkflow && (
            <span className="ml-1 hidden shrink-0 items-center gap-1.5 text-sm text-text-muted xl:flex">
              <CloudCheck size={16} />
              {t('jade.saved')}
            </span>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={onOpenAiDialog}
          disabled={isBusy || !hasWorkflow}
          className={`${pillAccentClass} h-8 px-3.5 text-sm`}
        >
          <Sparkles className="h-3.5 w-3.5" />
          {t('data.workflow.aiGenerate')}
        </button>

        <button
          type="button"
          onClick={onSaveWorkflow}
          disabled={isBusy || !hasWorkflow || !isWorkflowDirty}
          className={`${pillSecondaryClass} h-8 px-3.5 text-sm`}
        >
          {saving ? t('common.saving') : t('common.save')}
        </button>

        <button
          type="button"
          onClick={onTrialRun}
          disabled={isBusy || !hasWorkflow}
          data-testid="pipeline-trial-run"
          className={`${
            runningKind === 'trial' ? `${pillAccentClass} disabled:opacity-100` : pillSecondaryClass
          } h-8 px-3.5 text-sm`}
        >
          {runningKind === 'trial' && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />}
          {runningKind === 'trial' ? t('data.workflow.runningShort') : t('data.editor.trialRun')}
        </button>

        <button
          type="button"
          onClick={onSaveAndRun}
          disabled={isBusy || !hasWorkflow}
          data-testid="pipeline-save-and-run"
          className={`${pillPrimaryClass} h-8 px-4 text-sm ${
            runningKind === 'run' ? 'disabled:opacity-100' : ''
          }`}
        >
          {runningKind === 'run' ? (
            <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Play className="h-3.5 w-3.5" />
          )}
          {runningKind === 'run' ? t('data.workflow.runningShort') : t('data.editor.saveAndRun')}
        </button>

        <GlassDropdownMenu
          open={workflowMenuOpen}
          onOpenChange={onWorkflowMenuOpenChange}
          align="end"
          contentClassName="w-44"
          trigger={
            <button
              type="button"
              disabled={isBusy || !hasWorkflow}
              className={roundIconButtonClass}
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
