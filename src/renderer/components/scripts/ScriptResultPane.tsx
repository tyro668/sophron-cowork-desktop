import { Play, RefreshCw, Wand2, XCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ScriptTestRunResult } from '../../../shared/automation/script-package';
import type { FixErrorReport } from '../../../shared/fix-error';
import type { DataRawTablePreview } from '../../types';
import { GlassDataGridPreview } from '../GlassDataGridPreview';

interface ScriptResultPaneProps {
  testing: boolean;
  trial: ScriptTestRunResult | null;
  trialFailedHere: boolean;
  trialReport: FixErrorReport | null;
  trialPreview: DataRawTablePreview | null;
  fixInfoText?: string;
  onOpenTrialFixDialog: () => void;
  onRun: () => void;
}

export function ScriptResultPane({
  testing,
  trial,
  trialFailedHere,
  trialReport,
  trialPreview,
  fixInfoText,
  onOpenTrialFixDialog,
  onRun,
}: ScriptResultPaneProps) {
  const { t } = useTranslation();

  if (!testing && !trial)
    return (
      <div
        className="flex flex-1 items-center justify-center rounded-xl border border-border-muted"
        data-testid="script-no-trial"
      >
        <button
          type="button"
          className="inline-flex items-center gap-2 rounded-full bg-accent/10 px-4 py-2 text-accent"
          onClick={onRun}
        >
          <Play size={14} />
          {t('schedule.script.testRun')}
        </button>
      </div>
    );
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden" data-testid="script-result">
      {(testing || trialFailedHere || fixInfoText || Boolean(trial?.warnings?.length)) && (
        <div className="flex h-9 flex-shrink-0 items-center gap-2 border-b border-border-subtle px-2.5 text-[12.5px]">
          {testing || !trial ? (
            <span className="inline-flex items-center gap-1.5 text-text-muted">
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              {t('data.rawTables.editor.resultRunning')}
            </span>
          ) : trialFailedHere && trialReport ? (
            <>
              <XCircle className="h-3.5 w-3.5 flex-shrink-0 text-error" />
              <span className="min-w-0 flex-1 truncate text-error" title={trialReport.message}>
                {t('fixError.trialFailed', { reason: trialReport.message })}
              </span>
              <button
                type="button"
                onClick={onOpenTrialFixDialog}
                data-testid="script-result-fix"
                className="inline-flex h-7 flex-shrink-0 items-center gap-1 rounded-full border border-error/30 bg-surface px-3 text-[12px] font-medium text-error hover:bg-error/10"
              >
                <Wand2 className="h-3.5 w-3.5" />
                {t('data.rawTables.editor.abnormalFix')}
              </button>
            </>
          ) : (
            <>
              <span
                className="truncate"
                data-testid="script-result-explain"
                title={trial.warnings?.join('；')}
              >
                {fixInfoText}
                {trial.warnings?.length ? (
                  <span className="text-warning">⚠ {trial.warnings.join('；')}</span>
                ) : null}
              </span>
            </>
          )}
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--data-grid-cell-surface)]">
        <GlassDataGridPreview
          preview={trialFailedHere ? null : trialPreview}
          isLoading={testing}
          error={null}
          edgeToEdge
          rowHeight={42}
          headerHeight={42}
          footerClassName="hidden"
          labels={{
            loading: t('data.rawTables.editor.previewLoading'),
            empty: t('scripts.editor.noOutput'),
            total: (count) => t('data.rawTables.editor.previewTotal', { count }),
            pageSize: (count) => t('data.rawTables.editor.previewPageSize', { count }),
          }}
        />
      </div>
    </div>
  );
}
