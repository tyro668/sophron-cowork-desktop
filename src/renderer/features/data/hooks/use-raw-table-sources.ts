import { useEffect, useState } from 'react';
import { dataClient } from '../api/data-client';
import type { DataRawSource, DataRawTable } from '../../../types';

const EMPTY_SOURCES: DataRawSource[] = [];

export function useRawTableSources(rawTables: DataRawTable[]) {
  const [sources, setSources] = useState(EMPTY_SOURCES);
  useEffect(() => {
    if (!rawTables.some((row) => row.sourceId) || !dataClient.has('listRawSources')) {
      setSources(EMPTY_SOURCES);
      return;
    }
    let active = true;
    // Source metadata enriches the workbook hierarchy. A failed lookup must not block binding a table.
    void dataClient
      .listRawSources()
      .then((rows) => {
        if (active) setSources(rows);
      })
      .catch(() => {
        if (active) setSources(EMPTY_SOURCES);
      });
    return () => {
      active = false;
    };
  }, [rawTables]);
  return sources;
}
