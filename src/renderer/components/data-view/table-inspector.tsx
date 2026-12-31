import { useTranslation } from 'react-i18next';
import { Columns3, FileSpreadsheet, SlidersHorizontal, Table2 } from 'lucide-react';
import { useDataFieldTypeLabel } from '../../hooks/useDataFieldTypeLabel';
import type { DataRawTable, DataResultTable } from '../../types';
import { FieldIcon, useFieldSample } from './field-preview';
import { getCloudMirror, formatCloudMirrorLocation } from './shared';
import { useWorkspaceCopy } from './use-workspace-copy';

export function TableInspector({
  table,
  group,
  onEdit,
  onPreview,
  busy,
}: {
  table: DataRawTable | DataResultTable;
  group?: string;
  onEdit: () => void;
  onPreview: () => void;
  busy: boolean;
}) {
  const { t } = useTranslation();
  const copy = useWorkspaceCopy();
  const label = useDataFieldTypeLabel();
  const raw = 'sourceKind' in table ? table : null;
  const mirror = getCloudMirror(raw);
  const path = mirror
    ? formatCloudMirrorLocation(mirror)
    : raw?.sourceKind === 'cloud'
      ? t('data.rawTables.sources.cloud')
      : raw?.sourcePath;
  const unloaded = table.materialized === false;
  const size = t('data.rawSources.excel.sheetMeta', {
    rows: table.rowCount,
    cols: table.columnCount,
  });
  const sample = useFieldSample(unloaded ? null : { id: table.id, updatedAt: table.updatedAt });
  const data = sample?.data;
  const types = new Map(data?.columnTypes?.map((c) => [c.name, c.type]));
  const pipelines = table.relatedPipelineNames?.join(', ');
  const Icon = raw ? FileSpreadsheet : Table2;
  const metadata = [
    [raw ? t('data.columns.source') : copy.input, raw ? path?.split(/[\\/]/).pop() : pipelines],
    [copy.size, unloaded ? t('migration.previous', { size }) : size],
    [copy.group, group || t('data.groups.ungrouped')],
    [
      t('data.columns.updatedAt'),
      table.updatedAt
        ? new Date(table.updatedAt).toLocaleString(undefined, {
            dateStyle: 'short',
            timeStyle: 'short',
          })
        : '—',
    ],
  ];
  return (
    <aside className="dw-card dw-inspector" data-testid="table-inspector">
      <header>
        <span className="dw-symbol">
          <Icon size={22} />
        </span>
        <h3 className="truncate" title={table.name}>
          {table.name}
        </h3>
      </header>
      <div className="min-h-0 flex-1 overflow-auto">
        <dl>
          {metadata.map(([name, value], i) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd title={i === 0 && path ? path : value}>{value || '—'}</dd>
            </div>
          ))}
        </dl>
        <h4>
          <Columns3 size={18} className="text-accent" />
          {copy.fields}
        </h4>
        {data?.columns.length ? (
          <dl>
            {data.columns.map((name) => (
              <div key={name}>
                <dt className="min-w-0 text-text-primary">
                  <FieldIcon type={types.get(name)} />
                  <span title={name} className="truncate">
                    {name}
                  </span>
                </dt>
                <dd>{label(types.get(name))}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="py-4 text-sm text-text-muted">
            {unloaded
              ? t(raw ? 'migration.reconnect' : 'migration.rebuild')
              : sample?.error ||
                t(
                  sample
                    ? 'data.rawTables.editor.columnsEmpty'
                    : 'data.rawTables.editor.columnsLoading'
                )}
          </p>
        )}
        {raw && pipelines && (
          <dl>
            <div>
              <dt>{copy.output}</dt>
              <dd title={pipelines}>{pipelines}</dd>
            </div>
          </dl>
        )}
      </div>
      <footer>
        <button
          type="button"
          disabled={busy}
          title={t('data.rawTables.actions.edit')}
          onClick={onEdit}
        >
          <SlidersHorizontal size={16} />
          {t('data.rawSources.config.tabConfig')}
        </button>
        <button
          type="button"
          disabled={busy || unloaded}
          title={t('data.rawTables.actions.preview')}
          onClick={onPreview}
        >
          <Table2 size={16} />
          {copy.view}
        </button>
      </footer>
    </aside>
  );
}

export function TableListFoot({ count, groups }: { count: number; groups: number }) {
  const { t } = useTranslation();
  const copy = useWorkspaceCopy();
  return (
    <footer className="dw-list-foot">
      {t('data.totalCount', { count })} · {groups} {copy.groupCount}
    </footer>
  );
}
