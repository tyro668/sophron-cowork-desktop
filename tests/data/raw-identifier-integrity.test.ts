import { afterEach, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as XLSX from '../../src/main/utils/xlsx';
import {
  createDataPipelineStore,
  type DataPipelineStore,
} from '../../src/main/data/data-pipeline-store';
import type { DataRawTable, DataRawTableColumnTypeOverride } from '../../src/shared/contracts';

let root: string;
let store: DataPipelineStore;
function setup() {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'raw-identifiers-'));
  store = createDataPipelineStore(path.join(root, 'db.duckdb'));
}
afterEach(() => {
  store?.close();
  if (root) fs.rmSync(root, { recursive: true, force: true });
});
const codes = ['0001', '01', '1'];
const rows = [
  ['code', 'receipt', 'qty', 'date', 'rate', 'flag'],
  ...codes.map((code, i) => [code, `62220200000000000${i + 1}`, i + 1, '2026-12-01', 0.125, true]),
];
function excel(name: string, sheets: Record<string, unknown[][]>) {
  const book = XLSX.utils.book_new();
  for (const [key, data] of Object.entries(sheets)) {
    const sheet = XLSX.utils.aoa_to_sheet(data);
    for (let r = 2; r <= data.length; r++) if (sheet[`E${r}`]) sheet[`E${r}`].z = '0%';
    XLSX.utils.book_append_sheet(book, sheet, key);
  }
  const file = path.join(root, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  XLSX.writeFile(book, file);
  return file;
}
function fileFor(ext: string) {
  if (ext === 'xlsx') return excel('orders.xlsx', { sales: rows });
  const p = path.join(root, 'orders.csv');
  fs.writeFileSync(p, rows.map((r) => r.join(',')).join('\n'));
  return p;
}
async function check(table: DataRawTable, expected: string[], storage = 'VARCHAR') {
  const source = await store.previewRawTableSource({
    filePath: table.sourcePath,
    sourceKind: table.sourceKind,
    config: table.inputConfig,
  });
  const saved = await store.previewRawTable({ id: table.id });
  expect(source.columnTypes).toEqual(saved.columnTypes);
  expect(source.rows).toEqual(saved.rows);
  expect(saved.columnTypes[0].storageType).toBe(storage);
  expect(saved.rows.map((r) => r.code)).toEqual(expected);
  return saved;
}
async function change(table: DataRawTable, columnTypeOverrides: DataRawTableColumnTypeOverride[]) {
  if (table.inputConfig.sourceKind === 'cloud') throw new Error('expected local');
  return store.updateRawTable({
    id: table.id,
    config: { ...table.inputConfig, columnTypeOverrides },
  });
}
for (const ext of ['xlsx', 'csv']) {
  it(`${ext}: preserves distinct identifiers and the underlying numeric, date and boolean types`, async () => {
    setup();
    const table = await store.importRawTable({ filePath: fileFor(ext) });
    const saved = await check(table, codes);
    expect(saved.columnTypes.map((c) => c.type)).toEqual([
      'text',
      'text',
      'integer',
      'date',
      expect.stringMatching(/decimal|float/),
      'boolean',
    ]);
    expect(saved.rows[0].receipt).toBe('622202000000000001');
    expect(Number(saved.rows[0].rate)).toBeCloseTo(0.125, 6);
  });
  it(`${ext}: casts on explicit request, then restores raw text even for ordinary digits after a reopen`, async () => {
    setup();
    const table = await store.importRawTable({ filePath: fileFor(ext) });
    const cast = await change(table, [{ name: 'code', type: 'integer' }]);
    await check(cast, ['1', '1', '1'], 'BIGINT');
    await change(cast, [
      { name: 'code', type: 'text' },
      { name: 'qty', type: 'text' },
    ]);
    store.close();
    store = createDataPipelineStore(path.join(root, 'db.duckdb'));
    const reopened = (await store.getRawTableRecord(table.id))!;
    const saved = await check(reopened, codes);
    expect(saved.columnTypes[2].storageType).toBe('VARCHAR');
    const out = await store.createResultTable({ name: 'consumer' });
    await store.updateResultTable({ id: out.id, sourceRawTableId: table.id });
    const downstream = await store.previewRawTable({ id: out.id });
    expect(downstream.rows).toEqual(saved.rows);
    expect(downstream.columnTypes).toEqual(saved.columnTypes);
  });
}
it('CSV: an identifier after the inference window is not lost, a late non-number is not silently nulled', async () => {
  setup();
  const filePath = path.join(root, 'late.csv');
  fs.writeFileSync(filePath, 'k,v\n' + '1,2\n'.repeat(22000) + '0001,late\n');
  const { id } = await store.importRawTable({ filePath });
  const last = await store.previewRawTable({ id, offset: 22000, limit: 1 });
  expect(last.rows).toEqual([{ k: '0001', v: 'late' }]);
});
it('CSV: explicit text retains the original lexical form including decimal places', async () => {
  setup();
  const filePath = path.join(root, 'prices.csv');
  fs.writeFileSync(filePath, 'price,n\n12.3400,1\n');
  const t = await store.importRawTable({ filePath });
  const converted = await change(t, [{ name: 'price', type: 'text' }]);
  expect((await store.previewRawTable({ id: converted.id })).rows[0].price).toBe('12.3400');
});
for (const fieldStrategy of ['auto', 'all_text'] as const)
  it(`stacked sheets: preview and storage agree (${fieldStrategy})`, async () => {
    setup();
    const sourcePath = excel('s.xlsx', {
      east: [rows[0], rows[1]],
      west: [rows[0], rows[2], rows[3]],
    });
    const created = await store.createRawSource({
      sourcePath,
      buildMode: 'excel_merge_sheets',
      sheets: ['east', 'west'],
      fieldStrategy,
    });
    const preview = await check((await store.getRawTableRecord(created.tables[0].id))!, codes);
    if (fieldStrategy === 'all_text')
      expect(preview.columnTypes.every((c) => c.type === 'text')).toBe(true);
    else expect(preview.columnTypes[2].type).toBe('integer');
  });
it('folder: a code column with unpadded values in one file does not exclude that file', async () => {
  setup();
  const sourcePath = path.join(root, 'files');
  fs.mkdirSync(sourcePath);
  fs.writeFileSync(path.join(sourcePath, 'a.csv'), 'k,门店编码,qty\n0001,0001,2\n01,01,3\n');
  excel('files/b.xlsx', {
    west: [
      ['k', '门店编码', 'qty'],
      ['1', '1', 4],
    ],
  });
  const scan = await store.scanRawSource({ sourcePath });
  expect(scan.merge?.fileCount).toBe(2);
  const table = (await store.createRawSource({ sourcePath, buildMode: 'folder_merge' })).tables[0];
  expect(table.fileCount).toBe(2);
  const saved = await store.previewRawTable({ id: table.id });
  expect(saved.rows.map((row) => row.k)).toEqual(codes);
  expect(saved.rows.map((row) => row.门店编码)).toEqual(codes);
  expect(saved.columnTypes[0].storageType).toBe('VARCHAR');
});
it('folder: compatibility and import use the same recursion on the selected sheet', async () => {
  setup();
  const sourcePath = path.join(root, 'books');
  for (const f of ['1', '2', 'sub/3'])
    excel(`books/${f}.xlsx`, { intro: [['note'], ['ignore']], sales: rows });
  for (const recursive of [false, true]) {
    const options = { sourcePath, recursive, sheetSelector: { by: 'index' as const, index: 2 } };
    const scan = await store.scanRawSource(options);
    const table = (
      await store.createRawSource({
        ...options,
        buildMode: 'folder_merge',
        tableName: `merged-${recursive}`,
      })
    ).tables[0];
    expect(scan.merge?.fileCount).toBe(recursive ? 3 : 2);
    expect(scan.files.length).toBe(table.fileCount);
    expect(scan.merge?.rowCount).toBe(table.rowCount);
    expect(scan.files.every((f) => f.usedSheet === 'sales')).toBe(true);
  }
});

it('Excel: native numbers, date serials and padded display formats stay distinct', async () => {
  setup();
  const filePath = path.join(root, 'formatted.xlsx');
  const book = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([
    ['code', 'qty', 'date', 'rate', 'literal'],
    [1, 1, 45000, 0.0123456789, '10%'],
  ]);
  sheet.A2.z = '0000';
  sheet.C2.z = 'm/d/yy';
  sheet.D2.z = '0%';
  XLSX.utils.book_append_sheet(book, sheet, 's');
  XLSX.writeFile(book, filePath);
  const { id } = await store.importRawTable({ filePath });
  const result = await store.previewRawTable({ id });
  expect(result.rows[0]).toMatchObject({
    code: '0001',
    qty: '1',
    date: '2023-03-15',
    literal: '10%',
  });
  expect(result.columnTypes.map((c) => c.type)).toEqual([
    'text',
    'integer',
    'date',
    'float',
    'text',
  ]);
  expect(result.rows[0].rate).toBeCloseTo(0.0123456789, 10);
});
it('CSV: a late fraction is not rounded to an integer', async () => {
  setup();
  const filePath = path.join(root, 'fraction.csv');
  fs.writeFileSync(filePath, 'qty,val\n' + '1,2\n'.repeat(1200) + '3,1.25\n');
  const { id } = await store.importRawTable({ filePath });
  expect((await store.previewRawTable({ id, offset: 1200, limit: 1 })).rows[0].val).toBe(1.25);
});

it('an explicit Excel text override keeps the display token, not the underlying fraction', async () => {
  setup();
  const t = await store.importRawTable({ filePath: fileFor('xlsx') });
  const edited = await change(t, [{ name: 'rate', type: 'text' }]);
  const saved = await check(edited, codes);
  expect(saved.rows[0].rate).toBe('13%');
});
