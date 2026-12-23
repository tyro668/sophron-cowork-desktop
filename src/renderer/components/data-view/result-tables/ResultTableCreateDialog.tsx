import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Table2, X } from 'lucide-react';
import { isRawTableUnavailable } from '../../../../shared/contracts';
import { dataClient } from '../../../features/data/api/data-client';
import type { DataGroup, DataRawSource, DataRawTable } from '../../../types';
import { GlassSelect } from '../../GlassSelect';
import { Dialog, DialogBody, DialogTitle } from '../../ui';
import { pillPrimaryClass, pillSecondaryClass, roundIconButtonClass } from '../../ui/pill-styles';
import { RawTableTreeSelect } from '../raw-table-tree-select';
import { RESULT_TABLE_INPUT_CHOICES_LIMIT } from '../shared';
import { ResultTableSourceTypeInfoTip, type ResultTableSourceType } from './ResultTablePrimitives';

export function ResultTableCreateDialog({
  open,
  onOpenChange,
  busy,
  suggestedName,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  busy?: boolean;
  suggestedName: string;
  onSubmit: (input: { name: string; sourceRawTableId: string | null }) => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(suggestedName);
  const [sourceType, setSourceType] = useState<ResultTableSourceType>('pipeline');
  const [sourceRawTableId, setSourceRawTableId] = useState('');
  const [sourcePickerOpen, setSourcePickerOpen] = useState(false);
  const [rawTables, setRawTables] = useState<DataRawTable[]>([]);
  const [groups, setGroups] = useState<DataGroup[]>([]);
  const [sources, setSources] = useState<DataRawSource[]>([]);
  const [sourcesLoading, setSourcesLoading] = useState(false);

  // The suggested suffix may change while the dashboard refreshes. Only seed on open.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open && !wasOpen.current) setName(suggestedName);
    wasOpen.current = open;
  }, [open, suggestedName]);
  useEffect(() => {
    if (!open) return;
    setSourceType('pipeline');
    setSourceRawTableId('');
    setSourcePickerOpen(false);
    if (!dataClient.has('getDashboard')) return;
    let cancelled = false;
    setSourcesLoading(true);
    void Promise.all([
      dataClient.getDashboard({
        includeSummary: false,
        includePipelines: false,
        includeRawTables: true,
        includeResultTables: false,
        rawTableOffset: 0,
        rawTableLimit: RESULT_TABLE_INPUT_CHOICES_LIMIT,
        rawTableSourceKind: 'all',
      }),
      dataClient.has('listRawSources') ? dataClient.listRawSources() : Promise.resolve([]),
    ])
      .then(([dashboard, sourceList]) => {
        if (cancelled) return;
        setRawTables(dashboard.rawTables ?? []);
        setGroups(dashboard.groups ?? []);
        setSources(sourceList);
      })
      .catch(() => {
        if (cancelled) return;
        setRawTables([]);
        setGroups([]);
        setSources([]);
      })
      .finally(() => {
        if (!cancelled) setSourcesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const selectedRawTable = rawTables.find((rawTable) => rawTable.id === sourceRawTableId) ?? null;
  const trimmedName = name.trim();
  const canSubmit =
    Boolean(trimmedName) &&
    !busy &&
    (sourceType === 'pipeline' ||
      (Boolean(sourceRawTableId) && !isRawTableUnavailable(selectedRawTable)));
  const submit = () => {
    if (canSubmit) {
      onSubmit({
        name: trimmedName,
        sourceRawTableId: sourceType === 'copy' ? sourceRawTableId : null,
      });
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      busy={busy}
      closeOnEscape={!sourcePickerOpen}
      ariaLabel={t('data.resultTables.create.title')}
      overlayClassName="bg-black/35 px-4 py-6 dark:bg-black/55"
      className="flex w-full max-w-[480px] flex-col gap-0 overflow-hidden rounded-[20px] border border-border bg-surface p-0 shadow-elevated"
    >
      <div
        className="flex flex-shrink-0 items-center justify-between gap-3 px-6 pb-3 pt-5"
        data-testid="result-table-create-header"
      >
        <div className="flex min-w-0 items-center gap-2">
          <Table2 className="h-4 w-4 flex-shrink-0 text-accent" />
          <DialogTitle className="min-w-0 truncate text-[16px] font-semibold text-text-primary">
            {t('data.resultTables.create.title')}
          </DialogTitle>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => onOpenChange(false)}
          className={roundIconButtonClass}
          title={t('common.close')}
          aria-label={t('common.close')}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <DialogBody className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto bg-surface px-6 py-2">
        <div className="space-y-1.5">
          <span className="block text-[13px] font-medium text-text-secondary">
            {t('data.resultTables.create.name')}
          </span>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={t('data.resultTables.create.namePlaceholder')}
            aria-label={t('data.resultTables.create.name')}
            data-autofocus
            disabled={busy}
            className="h-9 w-full rounded-xl border border-border bg-surface px-3.5 text-[13px] text-text-primary shadow-soft outline-none transition-colors placeholder:text-text-muted focus:border-accent focus:ring-2 focus:ring-accent/20 disabled:cursor-not-allowed disabled:opacity-60"
            onKeyDown={(event) => {
              if (
                event.key === 'Enter' &&
                !event.repeat &&
                !event.nativeEvent.isComposing &&
                event.keyCode !== 229
              )
                submit();
            }}
          />
        </div>

        <div className="space-y-1.5">
          <span className="block text-[13px] font-medium text-text-secondary">
            {t('data.resultTables.source.type')}
          </span>
          <div className="flex items-center gap-2">
            <GlassSelect
              ariaLabel={t('data.resultTables.source.type')}
              value={sourceType}
              disabled={busy}
              onValueChange={(value) => {
                const next: ResultTableSourceType = value === 'copy' ? 'copy' : 'pipeline';
                setSourceType(next);
                if (next !== 'copy') setSourcePickerOpen(false);
              }}
              options={[
                { value: 'pipeline', label: t('data.resultTables.source.typePipeline') },
                { value: 'copy', label: t('data.resultTables.source.typeCopy') },
              ]}
              triggerClassName="h-9 min-w-0 flex-1 justify-between rounded-xl border border-border bg-surface px-3.5 text-[13px] text-text-primary shadow-soft disabled:opacity-60"
              contentClassName="w-[var(--radix-select-trigger-width)]"
            />
            <ResultTableSourceTypeInfoTip currentType={sourceType} />
          </div>
        </div>

        {sourceType === 'copy' && (
          <div className="space-y-1.5">
            <span className="block text-[13px] font-medium text-text-secondary">
              {t('data.resultTables.source.rawTable')}
            </span>
            <RawTableTreeSelect
              value={sourceRawTableId}
              rawTables={rawTables}
              sources={sources}
              groups={groups}
              loading={sourcesLoading}
              disabled={busy}
              ariaLabel={t('data.resultTables.source.rawTable')}
              placeholder={t('data.resultTables.source.selectRawTable')}
              loadingLabel={t('data.resultTables.editor.loadingRawTables')}
              triggerClassName="h-9 w-full rounded-xl border border-border bg-surface px-3.5 text-[13px] shadow-soft"
              onValueChange={setSourceRawTableId}
              onOpenChange={setSourcePickerOpen}
            />
          </div>
        )}
      </DialogBody>

      <div className="flex flex-shrink-0 items-center justify-end gap-2.5 px-6 pb-5 pt-4">
        <button
          type="button"
          disabled={busy}
          onClick={() => onOpenChange(false)}
          className={pillSecondaryClass}
        >
          {t('common.cancel')}
        </button>
        <button
          type="button"
          disabled={!canSubmit}
          onClick={submit}
          data-testid="result-table-create-confirm"
          className={pillPrimaryClass}
        >
          {busy ? t('common.saving') : t('data.resultTables.create.confirm')}
        </button>
      </div>
    </Dialog>
  );
}
