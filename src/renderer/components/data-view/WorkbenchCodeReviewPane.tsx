import { Check, Copy, FileCode2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { DataNormalizerProjectFile } from '../../types';
import { GlassSelect } from '../GlassSelect';
import { pillGhostClass } from '../ui/pill-styles';
import { CodeDiffView, fileDiffStats } from './code-diff-view';
import { CodePreview, getCodePreviewLanguageLabel } from './raw-table-code-preview';
import { getNormalizerChangeMarkers } from './raw-table-normalizer-utils';
import { NormalizerProjectTree } from './raw-table-version-history';

interface WorkbenchCodeReviewPaneProps {
  files: DataNormalizerProjectFile[];
  selectedFile?: DataNormalizerProjectFile;
  selectedFilePath: string;
  showingFix: boolean;
  diffBaseContent?: string;
  codeView: 'diff' | 'full';
  codeCopied: boolean;
  focusLine: { path: string; line: number } | null;
  changeMarkers: ReturnType<typeof getNormalizerChangeMarkers>;
  testId?: string;
  copyButtonTestId?: string;
  emptySubtitle?: string;
  treeWidth?: 'narrow' | 'wide';
  onCodeViewChange: (view: 'diff' | 'full') => void;
  onCopyCode: () => void;
  onSelectFilePath: (path: string) => void;
}

export function WorkbenchCodeReviewPane({
  files,
  selectedFile,
  selectedFilePath,
  showingFix,
  diffBaseContent,
  codeView,
  codeCopied,
  focusLine,
  changeMarkers,
  testId,
  copyButtonTestId,
  emptySubtitle,
  treeWidth = 'wide',
  onCodeViewChange,
  onCopyCode,
  onSelectFilePath,
}: WorkbenchCodeReviewPaneProps) {
  const { t } = useTranslation();

  if (files.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center bg-surface">
        <div className="flex flex-col items-center gap-2 px-6 text-center">
          <FileCode2 className="h-6 w-6 text-text-muted" />
          <span className="text-[13px] font-medium text-text-secondary">
            {t('data.rawTables.editor.noProjectFiles')}
          </span>
          {emptySubtitle ? <span className="text-xs text-text-muted">{emptySubtitle}</span> : null}
        </div>
      </div>
    );
  }

  const treeWidthClass = treeWidth === 'narrow' ? 'w-[240px]' : 'w-[280px]';

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden" data-testid={testId}>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <div className="flex h-10 flex-shrink-0 items-center justify-between gap-2 border-b border-border-subtle bg-surface px-3">
          <div className="flex min-w-0 items-center gap-2">
            <FileCode2 className="h-3.5 w-3.5 flex-shrink-0 text-text-muted" />
            <span
              className="min-w-0 truncate font-mono text-xs font-medium text-text-primary"
              title={selectedFile?.path}
            >
              {selectedFile?.path ?? t('data.rawTables.editor.noProjectFiles')}
            </span>
            {selectedFile ? (
              <span className="flex-shrink-0 whitespace-nowrap text-[11px] text-text-muted">
                {showingFix && codeView === 'diff'
                  ? (() => {
                      const stats = fileDiffStats(diffBaseContent, selectedFile.content);
                      return `+${stats.added} −${stats.removed} · ${getCodePreviewLanguageLabel(selectedFile.path)}`;
                    })()
                  : t('data.rawTables.editor.codeFileMeta', {
                      lines: selectedFile.content.split('\n').length,
                      language: getCodePreviewLanguageLabel(selectedFile.path),
                    })}
              </span>
            ) : null}
          </div>
          <div className="flex flex-shrink-0 items-center gap-1.5">
            {showingFix ? (
              <GlassSelect
                ariaLabel={t('fixError.viewDiff')}
                value={codeView}
                onValueChange={(value) => onCodeViewChange(value as 'diff' | 'full')}
                options={[
                  { value: 'diff', label: t('fixError.viewDiff') },
                  { value: 'full', label: t('fixError.viewFull') },
                ]}
                triggerClassName="h-7 w-[140px] justify-between rounded-full border border-border-muted bg-surface px-3 text-xs text-text-primary shadow-none"
                contentClassName="w-[var(--radix-select-trigger-width)]"
              />
            ) : null}
            <button
              type="button"
              disabled={!selectedFile}
              data-testid={copyButtonTestId}
              onClick={onCopyCode}
              className={`${pillGhostClass} h-7 px-2.5 text-xs ${
                codeCopied ? 'text-success hover:text-success' : ''
              }`}
              title={
                codeCopied
                  ? t('data.rawTables.editor.copiedCode')
                  : t('data.rawTables.editor.copyCode')
              }
            >
              {codeCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {codeCopied
                ? t('data.rawTables.editor.copiedShort')
                : t('data.rawTables.editor.copyShort')}
            </button>
          </div>
        </div>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {showingFix && codeView === 'diff' && selectedFile ? (
            <CodeDiffView before={diffBaseContent} after={selectedFile.content} t={t} />
          ) : (
            <CodePreview
              file={selectedFile}
              t={t}
              focusLine={
                focusLine && focusLine.path === selectedFile?.path ? focusLine.line : undefined
              }
            />
          )}
        </div>
      </div>
      <div
        className={`flex min-h-0 flex-shrink-0 flex-col border-l border-border-subtle bg-surface ${treeWidthClass}`}
      >
        <div className="flex h-10 flex-shrink-0 items-center justify-between gap-2 border-b border-border-subtle px-3">
          <span className="truncate text-xs font-semibold text-text-primary">
            {t('data.rawTables.editor.projectStructure')}
          </span>
          <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-surface-muted px-1.5 text-[11px] tabular-nums text-text-muted">
            {files.length}
          </span>
        </div>
        <div className="min-h-0 flex-1 overflow-auto p-1.5">
          <NormalizerProjectTree
            files={files}
            markers={changeMarkers}
            selectedPath={selectedFile?.path ?? selectedFilePath}
            onSelect={onSelectFilePath}
            t={t}
          />
        </div>
      </div>
    </div>
  );
}
