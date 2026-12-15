import { useId, useState, type ReactNode } from 'react';
import { CircleCheck, CodeXml, ScrollText, GitCompareArrows, XCircle, Wand2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type {
  ScriptTestRunResult,
  ScriptPackageVersion,
} from '../../../shared/automation/script-package';
import { pillSecondaryClass } from '../ui/pill-styles';
import { SCRIPT_SOURCE_KEYS } from './labels';

interface Props {
  trial: ScriptTestRunResult | null;
  version: ScriptPackageVersion | null;
  testing: boolean;
  failed: boolean;
  time: string;
  onFix: () => void;
  note: string;
  onChange: (note: string) => void;
  onCode: () => void;
  disabled: boolean;
  children: ReactNode;
}
export function ScriptReview({
  trial,
  version,
  testing,
  failed,
  time,
  onFix,
  note,
  onChange,
  onCode,
  disabled,
  children,
}: Props) {
  const { t } = useTranslation();
  const result = testing ? null : trial;
  const logId = useId();
  const [expandedTrial, setExpandedTrial] = useState<ScriptTestRunResult | null>(null);
  const logOpen = result != null && expandedTrial === result;
  const passed = result?.ok && !failed;
  const rows = result?.previewRows?.length ?? 0;
  const message = version?.rulePrompt || (version && t(SCRIPT_SOURCE_KEYS[version.source]));
  return (
    <div className="se-review">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="se-heading">{t('scripts.editor.resultTitle')}</h2>
        {result && (
          <>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs ${passed ? 'bg-success/10 text-success' : 'bg-error/10 text-error'}`}
            >
              {passed ? <CircleCheck size={14} /> : <XCircle size={14} />}
              {t(passed ? 'scripts.editor.passed' : 'scripts.editor.failed')}
            </span>
            {passed && (
              <div className="flex items-center gap-1 text-xs">
                <button
                  type="button"
                  onClick={onFix}
                  data-testid="script-result-wrong"
                  title={t('data.rawTables.editor.resultWrong')}
                  aria-label={t('data.rawTables.editor.resultWrong')}
                  className="rounded-full p-1.5 text-text-muted hover:bg-surface-hover hover:text-accent"
                >
                  <Wand2 size={16} />
                </button>
                <span className="text-text-muted">
                  {t('scripts.editor.size', {
                    rows: result.rows ?? rows,
                    cols: result.columns?.length ?? 0,
                  })}
                </span>
              </div>
            )}
            <span className="ml-auto text-xs text-text-muted">
              {time} ·{' '}
              {t('scripts.editor.elapsed', { seconds: (result.durationMs / 1000).toFixed(2) })}
            </span>
          </>
        )}
      </div>
      {version && (
        <div className="se-changes">
          <div className="rounded-xl bg-accent/10 p-2 text-accent">
            <GitCompareArrows size={19} />
          </div>
          <div className="min-w-0 flex-1">
            <b>{t('scripts.editor.changes', { version: version.version })}</b>
            <p
              className="mt-1 line-clamp-2 break-words text-text-secondary"
              title={message || undefined}
            >
              {message}
            </p>
          </div>
          <div className="se-review-actions">
            <button
              type="button"
              onClick={onCode}
              className={`${pillSecondaryClass} h-8 px-3 text-xs`}
              data-testid="script-view-code"
            >
              <CodeXml size={15} />
              {t('scripts.editor.viewCode')}
            </button>
            {result && (
              <button
                type="button"
                aria-expanded={logOpen}
                aria-controls={logId}
                onClick={() => setExpandedTrial(logOpen ? null : result)}
                className={`${pillSecondaryClass} h-8 px-3 text-xs aria-expanded:text-accent`}
                data-testid="script-view-log"
              >
                <ScrollText size={15} />
                {t(logOpen ? 'scripts.editor.hideLog' : 'scripts.editor.viewLog')}
              </button>
            )}
          </div>
          {result && (
            <pre
              id={logId}
              hidden={!logOpen}
              tabIndex={0}
              aria-label={t('scripts.editor.viewLog')}
              className="se-trial-log"
            >
              {logOpen &&
                ([result.error, result.log].filter(Boolean).join('\n').trim() ||
                  t('scripts.editor.noLogs'))}
            </pre>
          )}
        </div>
      )}
      <div
        className="se-result"
        style={
          rows && passed
            ? { minHeight: Math.min(5, rows) * 42 + 45 + (result.warnings?.length ? 36 : 0) }
            : undefined
        }
      >
        {children}
      </div>
      {version && (
        <div className="se-description">
          <label htmlFor="script-note" className="font-semibold">
            {t('scripts.editor.note')}
          </label>
          {version.status === 'draft' ? (
            <div className="se-text">
              <textarea
                disabled={disabled}
                id="script-note"
                maxLength={200}
                placeholder={t('scripts.editor.noteHint')}
                value={note}
                onChange={(e) => onChange(e.target.value)}
              />
              <span>{note.length} / 200</span>
            </div>
          ) : (
            <p className="mt-2 select-text whitespace-pre-wrap break-words text-text-secondary">
              {note || message}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
