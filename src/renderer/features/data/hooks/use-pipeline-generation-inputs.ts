import { formatIpcError } from '../../../utils/ipc-error';
import { useEffect, useState } from 'react';
import { useRawTableSources } from './use-raw-table-sources';
import type { DataGroup, DataRawTable } from '../../../types';
import { dataClient } from '../api/data-client';

/** Load all selectable input tables, independently of workspace filters/pages. */
export function usePipelineGenerationInputs(enabled: boolean) {
  const [tables, setTables] = useState<DataRawTable[]>([]);
  const [groups, setGroups] = useState<DataGroup[]>([]);
  const sources = useRawTableSources(tables);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled || !dataClient.has('getDashboard')) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    const load = async () => {
      const result: DataRawTable[] = [];
      for (;;) {
        const page = await dataClient.getDashboard({
          includeSummary: false,
          includePipelines: false,
          includeRawTables: true,
          includeResultTables: false,
          rawTableLimit: 200,
          rawTableOffset: result.length,
        });
        if (cancelled) return;
        if (!result.length) setGroups(page.groups ?? []);
        result.push(...page.rawTables);
        if (page.rawTables.length < 200) break;
      }
      setTables(result);
    };
    void load()
      .catch((err) => {
        if (!cancelled) setError(formatIpcError(err, String(err)));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled]);
  return { tables, groups, sources, loading, error };
}
