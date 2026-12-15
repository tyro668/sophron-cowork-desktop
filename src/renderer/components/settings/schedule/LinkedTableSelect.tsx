import { useEffect, useState } from 'react';
import { Table2 } from 'lucide-react';
import { dataClient } from '../../../features/data/api/data-client';
import type { DataRawSource, DataRawTable, DataResultTable } from '../../../types';
import { TableTreeSelect, type TableSelectProps } from '../../data-view/table-tree-select';

export function LinkedTableSelect(
  props: TableSelectProps & { rawTables: DataRawTable[]; resultTables: DataResultTable[] }
) {
  const [sources, setSources] = useState<DataRawSource[]>([]);
  const { rawTables } = props;
  useEffect(() => {
    if (!rawTables.some((row) => row.sourceId) || !dataClient.has('listRawSources')) return;
    let active = true;
    // Source metadata enriches the workbook hierarchy. A failed lookup must not block binding a table.
    void dataClient
      .listRawSources()
      .then((rows) => {
        if (active) setSources(rows);
      })
      .catch(() => {
        if (active) setSources([]);
      });
    return () => {
      active = false;
    };
  }, [rawTables]);
  return (
    <TableTreeSelect
      {...props}
      mode="both"
      sources={sources}
      triggerIcon={<Table2 size={16} className="shrink-0 text-text-secondary" />}
      triggerClassName="min-h-9 rounded-xl border border-border bg-surface px-3 disabled:cursor-not-allowed disabled:opacity-60"
    />
  );
}
