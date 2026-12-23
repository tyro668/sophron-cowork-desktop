import { Check, Clock3, MessageSquareText, ShieldCheck, Trash2 } from 'lucide-react';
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
  const { t } = useTranslation();
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={`ps-memory-item relative flex w-full flex-col gap-1 rounded-[10px] px-3 text-left transition-colors ${
        selected ? 'bg-accent-muted text-accent-text' : 'hover:bg-surface-hover'
      }`}
    >
      <span className="flex w-full items-center gap-2">
        <span
          className={`flex-1 truncate ${selected ? 'font-semibold' : 'font-medium'}`}
          title={record.title}
        >
          {record.title}
        </span>
        {isRecordConfirmable(record) && (
          <span className="size-1.5 shrink-0 rounded-full bg-warning">
            <span className="sr-only">{t('memory.confidencePending')}</span>
          </span>
        )}
      </span>
      <span className="w-full truncate text-text-secondary">
        {record.category && `${record.category} · `}
        {record.summary}
      </span>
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
      <div className="grid place-items-center p-6 text-center text-text-muted">
        {t('memory.noSelection')}
      </div>
    );
  }

  const needsConfirm = isRecordConfirmable(record);
  const confidenceLevel = needsConfirm ? 'pending' : getConfidenceLevel(record.confidence);
  const confidenceTone =
    confidenceLevel === 'high' ? 'success' : confidenceLevel === 'medium' ? 'default' : 'warning';
  const sourceText = record.evidence[0]?.sourceSessionTitle || record.sourceLabel || '—';
  const updatedText = formatMemoryDate(record.raw.updatedAt || record.raw.createdAt);

  return (
    <article className="flex min-h-0 min-w-0 flex-col">
      <div className="ps-memory-detail scrollbar-hover min-h-0 flex-1 overflow-y-auto [overflow-wrap:anywhere]">
        <header>
          <div className="flex items-center gap-3 font-medium text-text-secondary">
            <span className="rounded-md bg-accent-muted px-2.5 py-0.5 text-accent-text">
              {record.kind === 'core'
                ? t('memory.coreCapabilityTab')
                : t('memory.projectContextTab')}
            </span>
            {record.kind === 'core' && record.category && (
              <span className="border-l border-border pl-3 leading-none">{record.category}</span>
            )}
          </div>
          <h3 className="mt-3 font-semibold">{record.title}</h3>
        </header>
        <section>
          <h4>{t('memory.memoryContent')}</h4>
          <p className="whitespace-pre-wrap">{record.summary}</p>
        </section>
        <section>
          <h4>{t('memory.memoryInfo')}</h4>
          <dl>
            <dt>
              <ShieldCheck size={16} />
              {t('memory.confidenceLabel')}
            </dt>
            <dd>
              <Badge tone={confidenceTone} className="gap-1.5 rounded-lg border-0 px-2.5 py-1">
                <span className="size-1.5 rounded-full bg-current" />
                {getConfidenceLevelLabel(confidenceLevel, t)}
              </Badge>
            </dd>
            <dt>
              <MessageSquareText size={16} />
              {t('memory.source')}
            </dt>
            <dd>{sourceText}</dd>
            <dt>
              <Clock3 size={16} />
              {t('memory.updatedAt')}
            </dt>
            <dd className="tabular-nums">{updatedText}</dd>
          </dl>
        </section>
      </div>
      <footer className="ps-memory-footer">
        <SettingsFlushButton variant="danger" onClick={onDelete} disabled={isBusy}>
          <Trash2 size={16} />
          {t('common.delete')}
        </SettingsFlushButton>
        {needsConfirm && (
          <SettingsFlushButton variant="primary" onClick={onConfirm} disabled={isBusy}>
            <Check size={16} />
            {t('memory.confirmAction')}
          </SettingsFlushButton>
        )}
      </footer>
    </article>
  );
}
