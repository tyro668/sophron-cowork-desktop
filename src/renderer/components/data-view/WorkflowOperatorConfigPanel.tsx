import { useCallback, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, CheckCircle2, Code2, Copy, Maximize2, X } from 'lucide-react';
import type { DataWorkflowEdge, DataWorkflowNode, DataWorkflowOperatorType } from '../../types';
import type { WorkflowDiagnostic } from '../../../shared/workflow-diagnostics';
import type { DataColumnTypeInfo } from '../../../shared/data-field-types';
import { OperatorFormWrapper } from '../workflow-forms/OperatorFormWrapper';
import { JflowEditor } from '../JflowEditor';
import type { JflowColumn, JflowStepContext } from '../../../shared/jflow';
import { Dialog } from '../ui/dialog';

interface WorkflowOperatorConfigPanelProps {
  mode: 'form' | 'dsl';
  node: DataWorkflowNode;
  workflowNodes: DataWorkflowNode[];
  workflowEdges?: DataWorkflowEdge[];
  sourceNode?: { id: string; type: string; config?: Record<string, unknown> };
  rightSourceNode?: { id: string; type: string; config?: Record<string, unknown> };
  fieldCompletions: string[];
  fieldTypes?: DataColumnTypeInfo[];
  upstreamRowCount?: number;
  operatorDsl: string;
  /** Two-input / composite context for the per-node jflow editor. */
  stepContext?: JflowStepContext;
  operatorDslStatus: string | null;
  operatorDslDiagnostics: WorkflowDiagnostic[];
  isEditingOperatorDsl: boolean;
  isDslDialogOpen: boolean;
  isRunningOperatorDsl: boolean;
  formatEditorDiagnostic: (diagnostic: WorkflowDiagnostic) => string;
  onNodeChange: (updater: (node: DataWorkflowNode) => DataWorkflowNode) => void;
  onDslChange: (value: string) => void;
  onStartDslEdit: () => void;
  onCancelDslEdit: () => void;
  onFormatDsl: () => void;
  onApplyDsl: () => void;
}

export function WorkflowOperatorConfigPanel({
  mode,
  node,
  workflowNodes,
  workflowEdges,
  sourceNode,
  rightSourceNode,
  fieldCompletions,
  fieldTypes,
  upstreamRowCount,
  operatorDsl,
  stepContext,
  operatorDslStatus,
  operatorDslDiagnostics,
  isEditingOperatorDsl,
  isDslDialogOpen,
  isRunningOperatorDsl,
  formatEditorDiagnostic,
  onNodeChange,
  onDslChange,
  onStartDslEdit,
  onCancelDslEdit,
  onFormatDsl,
  onApplyDsl,
}: WorkflowOperatorConfigPanelProps) {
  const { t } = useTranslation();
  const visibleDiagnostics = operatorDslDiagnostics.filter(
    (diagnostic) => diagnostic.severity === 'error'
  );
  const hasErrors = visibleDiagnostics.length > 0;

  const stepColumns = useMemo<JflowColumn[] | null>(() => {
    if (fieldTypes?.length) {
      return fieldTypes.map((column) => ({
        name: column.name,
        type: column.storageType || column.type,
      }));
    }
    return fieldCompletions.length
      ? fieldCompletions.map((name) => ({ name, type: 'VARCHAR' }))
      : null;
  }, [fieldCompletions, fieldTypes]);

  const copyDsl = useCallback(() => {
    void navigator.clipboard?.writeText(operatorDsl);
  }, [operatorDsl]);

  const dslDialog = isDslDialogOpen ? (
    <WorkflowOperatorDslDialog
      nodeLabel={node.label}
      operatorType={node.type}
      operatorDsl={operatorDsl}
      operatorDslStatus={operatorDslStatus}
      operatorDslDiagnostics={operatorDslDiagnostics}
      stepColumns={stepColumns}
      stepContext={stepContext}
      formatEditorDiagnostic={formatEditorDiagnostic}
      isRunningOperatorDsl={isRunningOperatorDsl}
      onChange={onDslChange}
      onClose={onCancelDslEdit}
      onCopy={copyDsl}
      onFormat={onFormatDsl}
      onApply={onApplyDsl}
    />
  ) : null;

  if (mode === 'form') {
    return (
      <>
        <div className="operator-ui h-full min-h-0 overflow-y-auto">
          <OperatorFormWrapper
            key={`${node.id}-form`}
            node={node}
            pipelineId={node.pipelineId}
            fieldCompletions={fieldCompletions}
            fieldTypes={fieldTypes}
            otherNodes={workflowNodes}
            workflowEdges={workflowEdges}
            sourceNode={sourceNode}
            rightSourceNode={rightSourceNode}
            upstreamRowCount={upstreamRowCount}
            onNodeChange={onNodeChange}
          />
        </div>
        {dslDialog}
      </>
    );
  }

  return (
    <>
      <div className="operator-ui flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-surface">
        {/* 扁平贴边子工具栏：与数据工作台次级工具条保持一致的轻底色与分组细线 */}
        <div
          data-testid="operator-dsl-toolbar"
          className="flex h-9 shrink-0 items-stretch justify-between border-b border-border-subtle bg-surface-muted/50"
        >
          <div className="flex min-w-0 items-center gap-2 px-3">
            {operatorDslStatus && (
              <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-medium text-success">
                <CheckCircle2 className="h-3.5 w-3.5 flex-shrink-0" />
                <span className="truncate">{operatorDslStatus}</span>
              </span>
            )}
            {hasErrors && !isEditingOperatorDsl && (
              <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-medium text-error">
                <AlertCircle className="h-3.5 w-3.5 flex-shrink-0" />
                <span>{t('data.workflow.syntaxInvalid')}</span>
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-stretch">
            <div className="flex items-stretch border-l border-border-subtle">
              <button
                type="button"
                onClick={copyDsl}
                className="inline-flex h-full items-center gap-1.5 rounded-none px-3 text-xs font-medium text-text-secondary transition-colors hover:bg-accent-muted hover:text-accent"
              >
                <Copy className="h-3.5 w-3.5" />
                {t('data.workflow.copyDsl', 'Copy DSL')}
              </button>
              <button
                type="button"
                onClick={onFormatDsl}
                className="inline-flex h-full items-center gap-1.5 rounded-none px-3 text-xs font-medium text-text-secondary transition-colors hover:bg-accent-muted hover:text-accent"
              >
                <Code2 className="h-3.5 w-3.5" />
                {t('data.workflow.formatDsl', 'Format')}
              </button>
              <button
                type="button"
                onClick={onStartDslEdit}
                className="inline-flex h-full items-center gap-1.5 rounded-none px-3 text-xs font-medium text-text-secondary transition-colors hover:bg-accent-muted hover:text-accent"
              >
                <Maximize2 className="h-3.5 w-3.5" />
                {t('common.expand', 'Expand')}
              </button>
            </div>
            {isEditingOperatorDsl && (
              <div className="flex items-stretch border-l border-border-subtle">
                <button
                  type="button"
                  onClick={onCancelDslEdit}
                  disabled={isRunningOperatorDsl}
                  className="inline-flex h-full items-center rounded-none px-3 text-xs font-medium text-text-secondary transition-colors hover:bg-accent-muted hover:text-accent disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {t('common.cancel', 'Cancel')}
                </button>
                <button
                  type="button"
                  onClick={onApplyDsl}
                  disabled={isRunningOperatorDsl}
                  className="inline-flex h-full items-center gap-1.5 rounded-none border-l border-border-subtle bg-accent px-3.5 text-xs font-semibold text-accent-foreground transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {t('data.workflow.applyOperatorDsl', 'Apply')}
                </button>
              </div>
            )}
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-hidden bg-surface">
          <JflowEditor
            value={operatorDsl}
            step={{ ...stepContext, expectedType: node.type, columns: stepColumns }}
            onChange={onDslChange}
            className="h-full"
          />
        </div>
        {visibleDiagnostics.length > 0 && isEditingOperatorDsl && (
          <div className="max-h-24 shrink-0 overflow-y-auto border-t border-error/25 bg-error/10 px-3 py-2 text-xs font-medium text-error">
            <div className="mb-1 flex items-center gap-1.5">
              <AlertCircle className="h-3.5 w-3.5 flex-shrink-0" />
              <span>{t('data.workflow.syntaxInvalid')}</span>
            </div>
            <div className="space-y-0.5 pl-5 font-normal">
              {visibleDiagnostics.map((diagnostic, index) => (
                <div key={`${diagnostic.code ?? diagnostic.message}-${index}`}>
                  {formatEditorDiagnostic(diagnostic)}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
      {dslDialog}
    </>
  );
}

function WorkflowOperatorDslDialog({
  nodeLabel,
  operatorType,
  operatorDsl,
  operatorDslStatus,
  operatorDslDiagnostics,
  stepColumns,
  stepContext,
  formatEditorDiagnostic,
  isRunningOperatorDsl,
  onChange,
  onClose,
  onCopy,
  onFormat,
  onApply,
}: {
  nodeLabel: string;
  operatorType: DataWorkflowOperatorType;
  operatorDsl: string;
  operatorDslStatus: string | null;
  operatorDslDiagnostics: WorkflowDiagnostic[];
  stepColumns: JflowColumn[] | null;
  stepContext?: JflowStepContext;
  formatEditorDiagnostic: (diagnostic: WorkflowDiagnostic) => string;
  isRunningOperatorDsl: boolean;
  onChange: (value: string) => void;
  onClose: () => void;
  onCopy: () => void;
  onFormat: () => void;
  onApply: () => void;
}) {
  const { t } = useTranslation();
  const visibleDiagnostics = operatorDslDiagnostics.filter(
    (diagnostic) => diagnostic.severity === 'error'
  );

  // Escape cancels the DSL edit (same as the Cancel button); disabled while a
  // run is in progress, matching the dialog's action buttons. Escapes already
  // consumed by the editor (e.g. dismissing the autocomplete popup) must not
  // close the dialog.
  useEffect(() => {
    if (!isRunningOperatorDsl) {
      const handleKeyDown = (event: globalThis.KeyboardEvent) => {
        if (event.key === 'Escape' && !event.defaultPrevented) onClose();
      };
      window.addEventListener('keydown', handleKeyDown);
      return () => window.removeEventListener('keydown', handleKeyDown);
    }
  }, [isRunningOperatorDsl, onClose]);

  return (
    <Dialog
      open
      onOpenChange={onClose}
      busy={isRunningOperatorDsl}
      closeOnEscape={false}
      ariaLabel={t('data.workflow.dslEditor')}
      overlayClassName="operator-ui bg-black/15 px-4 py-6 dark:bg-black/50"
      className="h-[42rem] w-[72rem] max-w-[calc(100vw-2rem)] gap-0 overflow-hidden rounded-none border-border bg-surface p-0 shadow-elevated"
    >
      <div className="flex h-12 flex-shrink-0 items-stretch justify-between border-b border-border-subtle bg-surface">
        <div className="flex min-w-0 items-center gap-2.5 px-4">
          <span className="text-[14px] font-semibold text-text-primary">
            {t('data.workflow.dslEditor')}
          </span>
          <span className="truncate text-xs text-text-muted">{nodeLabel}</span>
          {operatorDslStatus && (
            <span className="inline-flex min-w-0 items-center gap-1 text-xs font-medium text-success">
              <CheckCircle2 className="h-3.5 w-3.5 flex-shrink-0" />
              <span className="truncate">{operatorDslStatus}</span>
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-stretch">
          <div className="flex items-stretch border-l border-border-subtle">
            <button
              type="button"
              onClick={onCopy}
              className="inline-flex h-full items-center gap-1.5 rounded-none px-3.5 text-xs font-medium text-text-secondary transition-colors hover:bg-accent-muted hover:text-accent"
            >
              <Copy className="h-3.5 w-3.5" />
              {t('data.workflow.copyDsl', 'Copy DSL')}
            </button>
            <button
              type="button"
              onClick={onFormat}
              className="inline-flex h-full items-center gap-1.5 rounded-none px-3.5 text-xs font-medium text-text-secondary transition-colors hover:bg-accent-muted hover:text-accent"
            >
              <Code2 className="h-3.5 w-3.5" />
              {t('data.workflow.formatDsl', 'Format')}
            </button>
          </div>
          <div className="flex items-stretch border-l border-border-subtle">
            <button
              type="button"
              onClick={onClose}
              disabled={isRunningOperatorDsl}
              className="inline-flex h-full items-center rounded-none px-3.5 text-xs font-medium text-text-secondary transition-colors hover:bg-accent-muted hover:text-accent disabled:cursor-not-allowed disabled:opacity-45"
            >
              {t('common.cancel', 'Cancel')}
            </button>
            <button
              type="button"
              onClick={onApply}
              disabled={isRunningOperatorDsl}
              className="inline-flex h-full items-center gap-1.5 rounded-none border-l border-border-subtle bg-accent px-4 text-xs font-semibold text-accent-foreground transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-45"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              {t('data.workflow.applyOperatorDsl', 'Apply')}
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={isRunningOperatorDsl}
              aria-label={t('common.close')}
              title={t('common.close')}
              className="inline-flex h-full w-12 items-center justify-center rounded-none border-l border-border-subtle text-text-muted transition-colors hover:bg-surface-hover hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-45"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-surface">
        <div className="min-h-0 flex-1 overflow-hidden">
          <JflowEditor
            value={operatorDsl}
            step={{ ...stepContext, expectedType: operatorType, columns: stepColumns }}
            onChange={onChange}
            className="h-full"
          />
        </div>
        {visibleDiagnostics.length > 0 && (
          <div className="max-h-24 shrink-0 overflow-y-auto border-t border-error/25 bg-error/10 px-4 py-2 text-xs font-medium text-error">
            <div className="mb-1 flex items-center gap-1.5">
              <AlertCircle className="h-3.5 w-3.5 flex-shrink-0" />
              <span>{t('data.workflow.syntaxInvalid')}</span>
            </div>
            <div className="space-y-0.5 pl-5 font-normal">
              {visibleDiagnostics.map((diagnostic, index) => (
                <div key={`${diagnostic.code ?? diagnostic.message}-${index}`}>
                  {formatEditorDiagnostic(diagnostic)}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}
