import { createContext, useContext, type ReactNode } from 'react';
import { Database, Table2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useRawTableSources } from '../../../features/data/hooks/use-raw-table-sources';
import type { DataGroup, DataRawSource, DataRawTable, DataResultTable } from '../../../types';
import { TableTreeSelect, type TableSelectProps } from '../../data-view/table-tree-select';
import { RawTableTreeSelect } from '../../data-view/raw-table-tree-select';
import { ResultTableTreeSelect } from '../../data-view/result-table-tree-select';

const TreeContext = createContext<{ groups: DataGroup[]; sources: DataRawSource[] }>({
  groups: [],
  sources: [],
});

/** Share one workbook lookup across the trigger and every step in the action chain. */
export function AutomationTableProvider({
  groups = [],
  rawTables,
  children,
}: {
  groups?: DataGroup[];
  rawTables: DataRawTable[];
  children: ReactNode;
}) {
  const sources = useRawTableSources(rawTables);
  return <TreeContext.Provider value={{ groups, sources }}>{children}</TreeContext.Provider>;
}

const triggerClassName =
  'min-h-9 rounded-xl border border-border bg-surface px-3 disabled:cursor-not-allowed disabled:opacity-60';

export function LinkedTableSelect(
  props: Omit<TableSelectProps, 'groups'> & {
    rawTables: DataRawTable[];
    resultTables: DataResultTable[];
  }
) {
  const { groups, sources } = useContext(TreeContext);
  return (
    <TableTreeSelect
      {...props}
      mode="both"
      groups={groups}
      sources={sources}
      triggerIcon={<Table2 size={16} className="shrink-0 text-text-secondary" />}
      triggerClassName={triggerClassName}
    />
  );
}

type ActionField = Pick<
  TableSelectProps,
  'ariaLabel' | 'value' | 'onValueChange' | 'fallbackLabel'
>;

export function ActionRawTableSelect({
  createLabel,
  ...props
}: ActionField & {
  rawTables: DataRawTable[];
  createLabel?: string;
}) {
  const { t } = useTranslation();
  const { groups, sources } = useContext(TreeContext);
  // An empty binding means create on execution, not a synthetic table ID.
  return (
    <RawTableTreeSelect
      {...props}
      groups={groups}
      sources={sources}
      allowClear
      clearLabel={createLabel}
      fallbackLabel={props.value ? props.fallbackLabel : createLabel}
      placeholder={t('schedule.rawTablePlaceholder')}
      triggerIcon={<Database size={15} className="shrink-0 text-text-secondary" />}
      triggerClassName={triggerClassName}
    />
  );
}

export function ActionResultTableSelect(props: ActionField & { resultTables: DataResultTable[] }) {
  const { t } = useTranslation();
  const { groups } = useContext(TreeContext);
  return (
    <ResultTableTreeSelect
      {...props}
      groups={groups}
      allowClear
      placeholder={t('schedule.resultTablePlaceholder')}
      triggerIcon={<Table2 size={15} className="shrink-0 text-text-secondary" />}
      triggerClassName={triggerClassName}
    />
  );
}
