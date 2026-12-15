import { TableTreeSelect, type TableSelectProps, type RawOptions } from './table-tree-select';
export type RawTableTreeSelectProps = TableSelectProps & RawOptions;
export function RawTableTreeSelect(props: RawTableTreeSelectProps) {
  return <TableTreeSelect {...props} mode="raw" />;
}
