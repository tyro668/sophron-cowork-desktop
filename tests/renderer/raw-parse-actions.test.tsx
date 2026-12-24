// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useState } from 'react';
import type {
  DataRawTableConfig,
  DataRawTableExcelConfig,
  DataRawTableFolderConfig,
} from '../../src/renderer/types';
import { SheetStrategyRow } from '../../src/renderer/components/data-view/raw-source-wizard/FolderAndOptionsPanels';
import { ParsingDetailSection } from '../../src/renderer/components/data-view/raw-table-editor/ParsingDetailSection';
import i18n from './i18n-test';
afterEach(cleanup);
const folder: DataRawTableFolderConfig = {
  sourceKind: 'folder',
  mergeMode: 'append_same_schema',
  schemaStrategy: 'align_by_name',
  fileRange: 'excel_csv',
  skipEmptyFiles: true,
  keepSourceFileName: true,
  sheetSelector: { by: 'index', index: 7 },
  excludedFiles: ['bad.xlsx'],
};
const excel: DataRawTableExcelConfig = {
  sourceKind: 'excel',
  sheetNames: ['A', 'B', 'C'],
  sheetName: 'A',
  headerMode: 'auto',
  headerRow: 1,
  mergeSheets: ['A', 'B'],
  mergeHeaderRows: { B: 4 },
};
function parse(start: DataRawTableConfig, disabled = false) {
  let current = start;
  const update = vi.fn();
  function Host() {
    const [state, set] = useState(start);
    current = state;
    return (
      <ParsingDetailSection
        localSourceKind={state.sourceKind}
        localConfig={state}
        excelConfig={state.sourceKind === 'excel' ? state : excel}
        folderConfig={state.sourceKind === 'folder' ? state : folder}
        disabled={disabled}
        onUpdateConfig={(next) => {
          set(next);
          update(next);
        }}
        loadSourceColumns={async () => []}
      />
    );
  }
  render(<Host />);
  return { read: () => current, update };
}
function wizard() {
  const update = vi.fn();
  function Host() {
    const [index, set] = useState(7);
    return (
      <SheetStrategyRow
        tr={(k) => k}
        files={[]}
        by="index"
        setBy={vi.fn()}
        name=""
        setName={vi.fn()}
        index={index}
        setIndex={(n) => {
          update(n);
          set(n);
        }}
      />
    );
  }
  render(<Host />);
  return { update };
}
const f = (id: string) => screen.getByTestId('raw-table-folder-' + id) as HTMLInputElement;
const btn = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
async function choose(c: string | Element, label: string) {
  fireEvent.keyDown(typeof c === 'string' ? screen.getByRole('combobox', { name: c }) : c, {
    key: 'Enter',
  });
  fireEvent.click(await screen.findByRole('option', { name: label }));
}
const edit = (el: Element, value: string) => fireEvent.change(el, { target: { value } });
it.each(['向导', '解析详情'])(
  '%s：序号非法不改变目标工作表，最大安全整数封顶，清空回到首表',
  (view) => {
    const wizardMode = view === '向导';
    const { update } = wizardMode ? wizard() : parse(folder);
    const el = wizardMode ? screen.getByTestId('raw-source-selector-index') : f('sheet-index');
    for (const value of ['-2', '1.2', '1e5', '9z8', '9007199254740992']) {
      edit(el, value);
      expect((el as HTMLInputElement).value).toBe('7');
      expect(update).not.toHaveBeenCalled();
    }
    fireEvent.click(btn('+'));
    expect((el as HTMLInputElement).value).toBe('8');
    fireEvent.click(btn('-'));
    expect((el as HTMLInputElement).value).toBe('7');
    edit(el, String(Number.MAX_SAFE_INTEGER));
    expect(btn('+').disabled).toBe(true);
    fireEvent.click(btn('+'));
    expect((el as HTMLInputElement).value).toBe(String(Number.MAX_SAFE_INTEGER));
    edit(el, '');
    expect((el as HTMLInputElement).value).toBe('1');
    expect(btn('-').disabled).toBe(true);
  }
);
it('解析详情：目录配方组合、切换全部工作表保留按名定位，不丢排除文件', async () => {
  const { read } = parse(folder);
  await choose('Sheet', 'By sheet name');
  edit(f('sheet-name'), 'Orders');
  fireEvent.click(f('sheet-all'));
  expect(f('sheet-name').disabled).toBe(true);
  expect(read()).toMatchObject({ sheetStrategy: 'all' });
  fireEvent.click(f('sheet-all'));
  fireEvent.click(f('recursive'));
  fireEvent.click(f('all-text'));
  await choose('File types', '*.xlsx, *.xls');
  await choose('File order', 'File name (natural order)');
  await choose('Column alignment', 'By column order');
  await choose('Header row', 'Use row number');
  edit(f('header-row'), '5');
  await choose('System columns', 'None');
  edit(f('password'), 'temporary');
  expect(read()).toMatchObject({
    sheetSelector: { by: 'name', name: 'Orders' },
    sheetStrategy: 'selector',
    fileRange: 'excel',
    recursive: false,
    fieldStrategy: 'all_text',
    sortBy: 'natural',
    schemaStrategy: 'align_by_index',
    headerMode: 'manual',
    headerRow: 5,
    systemFields: 'none',
    password: 'temporary',
    excludedFiles: ['bad.xlsx'],
  });
  edit(f('password'), '');
  expect(read()).toMatchObject({ password: undefined });
});
it('解析详情：忙态不能更改目录配方', () => {
  const { update } = parse(folder, true);
  for (const el of [
    btn('+'),
    btn('-'),
    ...screen.getAllByRole('combobox'),
    ...['recursive', 'all-text', 'sheet-all', 'password', 'sheet-index'].map(f),
  ]) {
    expect((el as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(el);
  }
  expect(update).not.toHaveBeenCalled();
});
const manual = String(i18n.t('data.rawTables.editor.manualSpecify'));
it('解析详情：合并工作表头按页独立，回到自动识别只去除当前页手工行号', async () => {
  const { read } = parse(excel);
  const select = (idx: number, val: string) => choose(screen.getAllByRole('combobox')[idx], val);
  await select(1, manual);
  edit(screen.getByRole('spinbutton'), '2');
  expect(read()).toMatchObject({ mergeHeaderRows: { A: 2, B: 4 } });
  await select(0, 'B');
  expect((screen.getByRole('spinbutton') as HTMLInputElement).value).toBe('4');
  await select(1, 'Smart detect');
  expect(read()).toEqual({ ...excel, sheetName: 'B', mergeHeaderRows: { A: 2 } });
  expect(screen.queryByRole('spinbutton')).toBeNull();
});
it('解析详情：单工作表的表头起始行至少为一', async () => {
  const { read } = parse({ ...excel, mergeSheets: undefined, mergeHeaderRows: undefined });
  await choose(screen.getAllByRole('combobox')[1], manual);
  const row = screen.getByRole('spinbutton');
  edit(row, '3');
  expect(read()).toMatchObject({ headerMode: 'manual', headerRow: 3 });
  edit(row, '0');
  expect(read()).toMatchObject({ headerRow: 1 });
});
it('解析详情：CSV 变更编码保留分隔符和表头', async () => {
  const csv = {
    sourceKind: 'csv',
    header: 'auto',
    dataRegion: 'auto',
    delimiter: 'auto',
    encoding: 'auto',
  } as const;
  const { read } = parse(csv);
  await choose(screen.getAllByRole('combobox')[0], 'UTF-8');
  expect(read()).toEqual({ ...csv, encoding: 'utf-8' });
  await choose(
    screen.getAllByRole('combobox')[0],
    String(i18n.t('data.rawTables.editor.csvEncodingGbk'))
  );
  expect(read()).toEqual({ ...csv, encoding: 'gbk' });
});
it.each([
  excel,
  folder,
  {
    sourceKind: 'csv',
    header: 'auto',
    dataRegion: 'auto',
    delimiter: 'auto',
    encoding: 'auto',
  } as const,
])('N411 手工覆盖字段保留 $sourceKind 其余配置', (start) => {
  const { read } = parse(start);
  fireEvent.click(screen.getByText(i18n.t('data.rawTables.editor.addColumnType')));
  expect(read()).toEqual({ ...start, columnTypeOverrides: [{ name: '', type: 'text' }] });
});
import { RawTableGenerationConsole } from '../../src/renderer/components/data-view/raw-table-generation-console';
it('N412 生成记录分开折叠，复制包含历史与当前', () => {
  const copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
  render(
    <RawTableGenerationConsole
      log={{
        meta: [],
        history: [{ title: 'old version', status: 'success', lines: ['old output'] }],
        steps: [{ phase: 'verify', stream: 'checked 5 rows', notes: [], status: 'done' }],
        stepTitles: { verify: 'new version' },
        startedAt: 10,
      }}
      isStreaming={false}
      t={(k) => k}
    />
  );
  expect(screen.queryByText('old output')).toBeNull();
  expect(screen.queryByText('checked 5 rows')).toBeNull();
  fireEvent.click(screen.getByText('old version'));
  expect(screen.getByText('old output')).toBeTruthy();
  fireEvent.click(screen.getByText('new version'));
  expect(screen.getByText('checked 5 rows')).toBeTruthy();
  fireEvent.click(screen.getByText('data.rawTables.editor.copyLog'));
  const log = copy.mock.calls[0][0];
  expect(log).toContain('old output');
  expect(log).toContain('checked 5 rows');
  copy.mockRestore();
});
