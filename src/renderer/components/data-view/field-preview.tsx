import { useWorkspaceCopy } from './use-workspace-copy';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CalendarDays, CheckSquare, Columns3, Hash, Info, Type } from 'lucide-react';
import { DATA_FIELD_TYPES, type DataFieldType } from '../../../shared/data-field-types';
import { dataClient } from '../../features/data/api/data-client';
import { useDataFieldTypeLabel } from '../../hooks/useDataFieldTypeLabel';
import type {
  DataRawTablePreview,
  DataRawTableConfig,
  DataRawTableColumnTypeOverride,
} from '../../types';
import { formatIpcError } from '../../utils/ipc-error';
import { GlassSelect } from '../GlassSelect';
import { DataTableSearch } from './shared';

type SampleTarget =
  { id: string; updatedAt: number } | { filePath: string; config: DataRawTableConfig };
type SampleState = { key: string; data?: DataRawTablePreview; error?: string };

// Prefer two stored rows for the inspector. Only a changed import recipe needs a fresh file read.
export function useFieldSample(target: SampleTarget | null) {
  const stored = target && 'id' in target;
  const key = target && JSON.stringify(target);
  const [state, setState] = useState<SampleState>();
  const { t } = useTranslation();
  useEffect(() => {
    if (!key) return;
    let live = true;
    const timer = window.setTimeout(
      async () => {
        const request: SampleTarget = JSON.parse(key);
        try {
          const data =
            'id' in request
              ? await dataClient.previewRawTable({ id: request.id, offset: 0, limit: 2 })
              : await dataClient.previewRawTableSource({
                  ...request,
                  sourceKind: request.config.sourceKind,
                  offset: 0,
                  limit: 2,
                });
          if (live) setState({ key, data });
        } catch (err) {
          if (live) setState({ key, error: formatIpcError(err, t('data.preview.loadFailed')) });
        }
      },
      stored ? 100 : 320
    );
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [key, stored, t]);
  return key && state?.key === key ? state : null;
}

export function FieldIcon({ type }: { type?: DataFieldType }) {
  const Icon =
    type === 'date' || type === 'datetime'
      ? CalendarDays
      : type === 'boolean'
        ? CheckSquare
        : type && type !== 'text'
          ? Hash
          : Type;
  return <Icon className="h-4 w-4 shrink-0 text-accent" />;
}

export function FieldPreview({
  target,
  overrides = [],
  onChange,
  disabled,
}: {
  target: SampleTarget;
  overrides?: DataRawTableColumnTypeOverride[];
  onChange?: (value: DataRawTableColumnTypeOverride[] | undefined) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const copy = useWorkspaceCopy();
  const label = useDataFieldTypeLabel();
  // Sample the *effective* import recipe, including unsaved changes from the wizard.
  const sample = useFieldSample(
    'filePath' in target && target.config.sourceKind !== 'cloud'
      ? {
          ...target,
          config: {
            ...target.config,
            columnTypeOverrides: overrides.length ? overrides : undefined,
          },
        }
      : target
  );
  const [query, setQuery] = useState('');
  const columns = sample?.data?.columns ?? [];
  const types = new Map(sample?.data?.columnTypes?.map((c) => [c.name, c.type]));
  const trimmedQuery = query.trim().toLowerCase();
  const filtered = columns
    .map((name, i) => ({ name, index: i + 1 }))
    .filter(({ name }) => !trimmedQuery || name.toLowerCase().includes(trimmedQuery));
  return (
    <section className="dw-card dw-fields" data-testid="field-inference">
      <header>
        <Columns3 className="h-5 w-5 shrink-0 text-accent" />
        <h3 className="shrink-0">{copy.inference}</h3>
        <span className="dw-count shrink-0">{columns.length}</span>
        <span className="dw-fields-note truncate text-xs text-text-muted">{copy.sampleNote}</span>
        <DataTableSearch
          className="ml-auto"
          value={query}
          placeholder={copy.search}
          onChange={setQuery}
        />
      </header>
      <div className="min-h-0 flex-1 overflow-auto">
        {!filtered.length ? (
          <p className="p-5 text-sm text-text-secondary" role="status">
            {sample?.error ||
              (!sample
                ? t('data.rawTables.editor.columnsLoading')
                : t('data.rawTables.editor.columnsEmpty'))}
          </p>
        ) : (
          <table className="w-full table-fixed text-left text-sm">
            <thead>
              <tr>
                {[copy.order, copy.column, copy.type, `${copy.sample} 1`, `${copy.sample} 2`].map(
                  (text) => (
                    <th key={text}>{text}</th>
                  )
                )}
              </tr>
            </thead>
            <tbody>
              {filtered.map(({ name, index }) => {
                const inferred = types.get(name);
                const override = overrides.find((o) => o.name === name);
                const type = override?.type ?? inferred;
                return (
                  <tr key={name}>
                    <td>{index}</td>
                    <td title={name}>{name}</td>
                    <td>
                      {onChange ? (
                        <GlassSelect
                          ariaLabel={`${name} · ${copy.type}`}
                          value={override?.type ?? 'auto'}
                          disabled={disabled}
                          options={[
                            {
                              value: 'auto',
                              label: override
                                ? t('data.rawTables.editor.columnTypesAuto')
                                : `${t('data.rawTables.editor.columnTypesAuto')} · ${label(inferred)}`,
                            },
                            ...DATA_FIELD_TYPES.map((value) => ({ value, label: label(value) })),
                          ]}
                          onValueChange={(value) => {
                            const next = overrides.filter((o) => o.name !== name);
                            if (value !== 'auto') next.push({ name, type: value as DataFieldType });
                            onChange(next.length ? next : undefined);
                          }}
                          triggerIcon={<FieldIcon type={type} />}
                          triggerClassName="w-full justify-between"
                        />
                      ) : (
                        <span className="flex items-center gap-2">
                          <FieldIcon type={type} />
                          {label(type)}
                        </span>
                      )}
                    </td>
                    {[0, 1].map((i) => {
                      const value = sample?.data?.rows[i]?.[name];
                      const text = value == null ? '—' : String(value);
                      return (
                        <td key={i} title={text}>
                          {text}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      <footer>
        <Info size={16} className="shrink-0" />
        <span className="truncate">{onChange ? copy.hint : copy.readOnly}</span>
        {trimmedQuery ? (
          <span
            className="ml-auto shrink-0 tabular-nums text-text-muted"
            data-testid="field-inference-match-count"
          >
            {filtered.length} / {columns.length}
          </span>
        ) : null}
      </footer>
    </section>
  );
}
