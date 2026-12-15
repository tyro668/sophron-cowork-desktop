import { TableTreeSelect, type TableSelectProps, type ResultOptions } from './table-tree-select';
export type ResultTableTreeSelectProps = TableSelectProps & ResultOptions;
export function ResultTableTreeSelect(props: ResultTableTreeSelectProps) {
  return <TableTreeSelect {...props} mode="result" />;
}
