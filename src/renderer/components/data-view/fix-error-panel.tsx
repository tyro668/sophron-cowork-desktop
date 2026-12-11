import { useState } from 'react';
import { Check, Copy, FileCode2, RefreshCw, Wand2 } from 'lucide-react';
import {
  AUTO_FIX_ROUND_OPTIONS,
  formatErrorReportText,
  formatLocation,
  type FixErrorLocation,
  type FixErrorReport,
} from '../../../shared/fix-error';
import { GlassSelect } from '../GlassSelect';
import { configCardClass, pillPrimaryClass, pillSecondaryClass } from '../ui/pill-styles';
import type { TranslateFn } from './shared';

export type AutoFixRounds = (typeof AUTO_FIX_ROUND_OPTIONS)[number];

/** Exit code and duration line shown under the traceback. */
export function formatReportFooter(report: FixErrorReport, t: TranslateFn): string {
  return [
    report.exitCode !== undefined ? t('fixError.exitCode', { code: report.exitCode }) : '',
    report.durationMs !== undefined
      ? t('fixError.duration', { seconds: (report.durationMs / 1000).toFixed(1) })
      : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * Structured error state of the 预览 / 试运行 dialog: 错误 / 位置 / 输入 / 日志 rows (traceback
 * keeps its line breaks, paths are relative), then 补充 + 自动修复 and the 复制报错 /
 * 交给 AI 修复 actions. Shared by the raw-table 自定义 workbench and the script editor.
 */
export function FixErrorPanel({
  report,
  inputLabel,
  note,
  onNoteChange,
  autoFixRounds,
  onAutoFixRoundsChange,
  onOpenLocation,
  onFix,
  footerNote,
  title,
  busy = false,
  disabled = false,
  t,
}: {
  report: FixErrorReport;
  inputLabel?: string;
  note: string;
  onNoteChange: (value: string) => void;
  autoFixRounds: AutoFixRounds;
  onAutoFixRoundsChange: (value: AutoFixRounds) => void;
  onOpenLocation?: (location: FixErrorLocation) => void;
  onFix: () => void;
  footerNote?: string;
  /** Prefix line for 复制报错 (e.g. the dialog title). */
  title?: string;
  busy?: boolean;
  disabled?: boolean;
  t: TranslateFn;
}) {
  const [copied, setCopied] = useState(false);
  const footer = formatReportFooter(report, t);
  const rowClass = 'grid grid-cols-[76px_minmax(0,1fr)] items-center gap-3';
  const labelClass = 'text-xs font-medium text-text-secondary';
  return (
    <div
      className="flex min-h-0 flex-1 flex-col bg-background-secondary"
      data-testid="fix-error-panel"
    >
      <div
        className={`mx-4 mt-4 flex min-h-0 flex-1 flex-col gap-2.5 overflow-hidden p-4 ${configCardClass}`}
      >
        <div className={rowClass}>
          <div className={labelClass}>{t('fixError.error')}</div>
          <div
            className="flex min-h-[32px] min-w-0 items-center font-mono text-[12px] text-text-primary"
            data-testid="fix-error-message"
          >
            <span className="break-all">{report.message}</span>
          </div>
        </div>
        {report.location ? (
          <div className={rowClass}>
            <div className={labelClass}>{t('fixError.location')}</div>
            <div className="flex min-h-[32px] min-w-0 items-center">
              <button
                type="button"
                disabled={!onOpenLocation}
                onClick={() => report.location && onOpenLocation?.(report.location)}
                data-testid="fix-error-location"
                className="inline-flex min-w-0 items-center gap-1.5 font-mono text-[12px] text-accent hover:underline disabled:cursor-default disabled:no-underline"
              >
                <FileCode2 className="h-3.5 w-3.5 flex-shrink-0" />
                <span className="truncate">{formatLocation(report.location)}</span>
              </button>
            </div>
          </div>
        ) : null}
        {inputLabel ? (
          <div className={rowClass}>
            <div className={labelClass}>{t('fixError.input')}</div>
            <div className="flex min-h-[32px] min-w-0 items-center text-[12px] text-text-secondary">
              <span className="truncate">{inputLabel}</span>
            </div>
          </div>
        ) : null}
        <div className="grid min-h-0 flex-1 grid-cols-[76px_minmax(0,1fr)] items-stretch gap-3">
          <div className={`${labelClass} pt-2`}>{t('fixError.log')}</div>
          <pre
            className="min-h-0 overflow-auto whitespace-pre rounded-xl border border-border-muted bg-surface-muted px-3 py-2 font-mono text-[11.5px] leading-[1.6] text-text-primary"
            data-testid="fix-error-log"
          >
            {report.traceback}
            {footer ? `\n${footer}` : ''}
          </pre>
        </div>
        <div className={rowClass}>
          <div className={labelClass}>{t('fixError.note')}</div>
          <input
            value={note}
            onChange={(event) => onNoteChange(event.target.value.slice(0, 2000))}
            placeholder={t('fixError.notePlaceholder')}
            disabled={busy}
            data-testid="fix-error-note"
            className="h-9 min-w-0 rounded-xl border border-border-muted bg-surface px-3 text-[12.5px] text-text-primary outline-none placeholder:text-text-muted focus:border-accent focus:ring-2 focus:ring-accent/20"
          />
        </div>
        <div className={rowClass}>
          <div className={labelClass}>{t('fixError.autoFix')}</div>
          <div className="flex min-h-[36px] min-w-0 items-center">
            <GlassSelect
              ariaLabel={t('fixError.autoFix')}
              value={String(autoFixRounds)}
              onValueChange={(value) => onAutoFixRoundsChange(Number(value) as AutoFixRounds)}
              disabled={busy}
              options={AUTO_FIX_ROUND_OPTIONS.map((count) => ({
                value: String(count),
                label:
                  count === 0 ? t('fixError.autoFixOff') : t('fixError.autoFixRounds', { count }),
              }))}
              triggerClassName="h-9 w-full justify-between rounded-xl border border-border-muted bg-surface px-3 text-[12.5px] text-text-primary shadow-none"
              contentClassName="w-[var(--radix-select-trigger-width)]"
            />
          </div>
        </div>
      </div>
      <div className="mt-3 flex flex-shrink-0 items-center justify-between gap-3 border-t border-border-subtle bg-surface px-4 py-3">
        <div className="flex min-w-0 items-center text-[11.5px] text-text-muted">
          <span className="truncate" data-testid="fix-error-footer-note">
            {footerNote}
          </span>
        </div>
        <div className="flex flex-shrink-0 items-center gap-2">
          <button
            type="button"
            data-testid="fix-error-copy"
            onClick={() => {
              void navigator.clipboard?.writeText(
                formatErrorReportText(report, { title, input: inputLabel, note })
              );
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1500);
            }}
            className={`${pillSecondaryClass} h-8 px-3.5 text-xs ${
              copied ? 'text-success hover:text-success' : ''
            }`}
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? t('fixError.copied') : t('fixError.copy')}
          </button>
          <button
            type="button"
            disabled={busy || disabled}
            onClick={onFix}
            data-testid="fix-error-fix"
            className={`${pillPrimaryClass} h-8 px-4 text-xs`}
          >
            {busy ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Wand2 className="h-3.5 w-3.5" />
            )}
            {busy ? t('fixError.fixing') : t('fixError.fix')}
          </button>
        </div>
      </div>
    </div>
  );
}
