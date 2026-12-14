import { Check, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Badge } from '../../ui';
import { SettingsFlushButton } from '../SettingsSectionPrimitives';
import {
  formatMemoryDate,
  getConfidenceLevel,
  getConfidenceLevelLabel,
  isRecordConfirmable,
  type MemoryRecord,
} from './memory-helpers';

export function MemoryListItem({
  record,
  selected,
  onSelect,
}: {
  record: MemoryRecord;
  selected: boolean;
  onSelect: () => void;
}) {
  const needsConfirm = isRecordConfirmable(record);

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={`flex w-full min-w-0 flex-col gap-0.5 rounded-xl px-3 py-2 text-left transition-colors ${
        selected ? 'bg-accent-muted text-accent' : 'text-text-primary hover:bg-surface-hover'
      }`}
    >
      <div className="flex min-w-0 items-center gap-1.5">
        <span
          className={`min-w-0 flex-1 truncate text-[12.5px] leading-4 ${
            selected ? 'font-semibold text-accent' : 'font-medium text-text-primary'
          }`}
        >
          {record.title}
        </span>
        {needsConfirm && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-warning" />}
      </div>
      <p className="truncate text-[11.5px] leading-4 text-text-muted">{record.summary}</p>
    </button>
  );
}

export function MemoryDetailPanel({
  record,
  isBusy,
  onConfirm,
  onDelete,
}: {
  record: MemoryRecord | null;
  isBusy: boolean;
  onConfirm: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();

  if (!record) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center p-6 text-center text-[12.5px] text-text-muted">
        {t('memory.noSelection')}
      </div>
    );
  }

  const confidenceLevel = getConfidenceLevel(record.confidence);
  const confidenceTone =
    confidenceLevel === 'high' ? 'success' : confidenceLevel === 'medium' ? 'default' : 'warning';
  const firstEvidence = record.evidence[0];
  const sourceText = firstEvidence?.sourceSessionTitle || record.sourceLabel || '—';
  const updatedText = formatMemoryDate(record.raw.updatedAt || record.raw.createdAt);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background-secondary">
      {/* Header */}
      <div className="flex min-h-12 shrink-0 items-center justify-between gap-3 border-b border-border-muted bg-surface px-5 py-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Badge tone={record.kind === 'core' ? 'accent' : 'default'}>
            {record.kind === 'core' ? t('memory.coreCapabilityTab') : t('memory.projectContextTab')}
          </Badge>
          <h3 className="truncate text-[13.5px] font-semibold text-text-primary">{record.title}</h3>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {isRecordConfirmable(record) && (
            <SettingsFlushButton variant="primary" onClick={onConfirm} disabled={isBusy}>
              <Check className="h-3.5 w-3.5" />
              {t('memory.confirmAction')}
            </SettingsFlushButton>
          )}
          <SettingsFlushButton
            variant="danger"
            className="w-8 px-0"
            onClick={onDelete}
            disabled={isBusy}
            title={t('common.delete')}
            aria-label={t('memory.deleteEntryConfirm')}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </SettingsFlushButton>
        </div>
      </div>

      {/* Body */}
      <div className="scrollbar-hover min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
        <div className="rounded-2xl border border-border-muted bg-surface p-4 shadow-soft">
          <p className="whitespace-pre-wrap break-words text-[13.5px] leading-6 text-text-primary">
            {record.summary}
          </p>
        </div>

        <div className="ps-detail-fields ui-form-flush overflow-hidden rounded-2xl border border-border-muted bg-surface py-2 shadow-soft">
          <div className="ui-form-row">
            <span className="ui-form-label items-center">{t('memory.confidenceLabel')}</span>
            <div className="ui-form-value !flex-row items-center">
              <Badge tone={confidenceTone}>{getConfidenceLevelLabel(confidenceLevel, t)}</Badge>
            </div>
          </div>

          <div className="ui-form-row">
            <span className="ui-form-label items-center">{t('memory.source')}</span>
            <div className="ui-form-value">
              <span className="ui-flush-text truncate text-text-primary" title={sourceText}>
                {sourceText}
              </span>
            </div>
          </div>

          <div className="ui-form-row">
            <span className="ui-form-label items-center">{t('memory.updatedAt')}</span>
            <div className="ui-form-value">
              <span className="ui-flush-text tabular-nums">{updatedText}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
