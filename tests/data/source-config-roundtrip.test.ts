import { RawTablesCommandService } from '../../src/main/data/raw-tables-command-service';
import { afterEach, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import * as XLSX from '../../src/main/utils/xlsx';
import * as office from '../../src/main/local-agent/excel/office-crypto';
import { createDataPipelineStore } from '../../src/main/data/data-pipeline-store';
import {
  parseRawTableConfig,
  sanitizeRawTableForIpc,
  normalizeRawTableConfig,
} from '../../src/main/data/store/input-source';
import { toExcelTableConfig } from '../../src/main/features/cloud-datasource/legacy-table-import';
import {
  CloudDatasourceService,
  MemoryCloudDatasourceStore,
} from '../../src/main/features/cloud-datasource/service';
import { silentLocalAgentLogger } from '../../src/main/local-agent/logger';
import { buildJoinConflictConfig, readJoinUiConfig } from '../../src/shared/operator-config/join';
import type {
  DataRawTableExcelConfig,
  DataRawTableFolderConfig,
  DataRawTableCustomizeProcessingConfig,
} from '../../src/shared/contracts';

const dirs: string[] = [];
function temp() {
  const path = mkdtempSync(join(tmpdir(), 'source-qa-'));
  dirs.push(path);
  return path;
}
afterEach(() => {
  vi.restoreAllMocks();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
const placeholder = randomUUID();
const processing: DataRawTableCustomizeProcessingConfig = {
  strategy: 'customize',
  rulePrompt: '保留第一行',
  modelConfigSetId: 'local',
  model: 'qa',
  selectedSkillNames: ['retain'],
  artifactId: 'rule',
  artifactVersionId: 'v1',
  artifactVersionStatus: 'draft',
  fileTreeHash: 'tree',
  dependencyLockHash: 'deps',
  sourceSummaryHash: 'summary',
  runtime: { language: 'node', environment: 'npm', nodeVersion: '22' },
  entrypoint: { command: ['node', 'local.js'], cwd: '.' },
  dependencyPrepare: {
    steps: [{ command: ['local-only'], cwd: '.' }],
    preparedRuntime: 'local',
    lockFiles: ['fixture.lock'],
  },
};
const excel: DataRawTableExcelConfig = {
  sourceKind: 'excel',
  sheetName: '乙',
  sheetNames: ['甲', '乙'],
  headerMode: 'manual',
  headerRow: 2,
  fieldStrategy: 'all_text',
  mergeSheets: ['甲', '乙'],
  mergeHeaderRows: { 甲: 1, 乙: 2 },
  missingMergeSheets: ['甲'],
  columnTypeOverrides: [{ name: '金额', type: 'decimal' }],
  dataProcessing: processing,
  password: placeholder,
};
it('Excel: stored fields, custom processing, merge and password survive reload, IPC omits password', () => {
  const restored = parseRawTableConfig(JSON.stringify(excel), 'excel', 'qa.xlsx');
  expect(restored).toEqual({ ...excel, hasPassword: true });
  const safe = sanitizeRawTableForIpc({ inputConfig: restored });
  expect(safe.inputConfig).not.toHaveProperty('password');
  expect(JSON.stringify(safe)).not.toContain(placeholder);
  expect(safe.inputConfig).toMatchObject({ hasPassword: true, fieldStrategy: 'all_text' });
  expect(restored).toHaveProperty('password', placeholder);
});
it('Excel: sheet enumeration passes the supplied password to the reader and drops stale header rows', () => {
  const file = join(temp(), 'test.xlsx');
  const book = XLSX.utils.book_new();
  for (const name of excel.sheetNames)
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['金额'], [10]]), name);
  XLSX.writeFile(book, file);
  const read = vi.spyOn(office, 'decryptOfficeFile');
  const result = normalizeRawTableConfig(
    { ...excel, mergeHeaderRows: { 甲: 0, 乙: 2, 丙: 1 } },
    'excel',
    file
  );
  expect(read).toHaveBeenCalledWith(expect.any(Buffer), placeholder);
  expect(result).toMatchObject({
    sheetName: '乙',
    sheetNames: ['甲', '乙'],
    fieldStrategy: 'all_text',
  });
  expect(result).toHaveProperty('mergeHeaderRows', { 乙: 2 });
});
it('Folder: raw config reload keeps exclusions, field options and merge report, IPC omits password', () => {
  const folder: DataRawTableFolderConfig = {
    sourceKind: 'folder',
    mergeMode: 'append_same_schema',
    schemaStrategy: 'align_by_index',
    fileRange: 'excel',
    skipEmptyFiles: false,
    keepSourceFileName: false,
    sheetSelector: { by: 'index', index: 2 },
    sheetStrategy: 'selector',
    excludedFiles: ['skip.xlsx'],
    mergeReport: {
      includedFiles: ['ok.xlsx'],
      missingSheetFiles: ['skip.xlsx'],
      typeConflictFiles: [],
      filledColumns: [],
    },
    columnTypeOverrides: excel.columnTypeOverrides,
    dataProcessing: processing,
    recursive: false,
    sortBy: 'natural',
    headerMode: 'manual',
    headerRow: 2,
    fieldStrategy: 'all_text',
    systemFields: 'none',
    password: placeholder,
  };
  const restored = parseRawTableConfig(JSON.stringify(folder), 'folder', 'qa');
  expect(restored).toEqual({ ...folder, hasPassword: true });
  const safe = sanitizeRawTableForIpc({ inputConfig: restored });
  expect(safe.inputConfig).not.toHaveProperty('password');
  expect(safe.inputConfig).toHaveProperty('hasPassword', true);
});
it('Source: folder import and reopen keep explicit false and non-default choices in metadata', async () => {
  const d = temp();
  const folder = join(d, 'files');
  mkdirSync(folder);
  writeFileSync(join(folder, 'one.csv'), 'name,amount\na,2\n');
  const db = join(d, 'qa.duckdb');
  const options = {
    fileRange: 'csv',
    recursive: false,
    sortBy: 'natural',
    schemaStrategy: 'align_by_index',
    sheetStrategy: 'all',
    fieldStrategy: 'all_text',
    systemFields: 'none',
    headerMode: 'manual',
    headerRow: 1,
    autoInclude: false,
    excludedFiles: ['skip.csv'],
    fileSheetOverrides: { 'skip.xlsx': '乙' },
    sheetSelector: { by: 'index', index: 2 },
  } as const;
  const store = createDataPipelineStore(db);
  let id: string;
  try {
    const result = await store.createRawSource({
      sourcePath: folder,
      buildMode: 'folder_merge',
      ...options,
      excludedFiles: [...options.excludedFiles],
    });
    id = result.source.id;
    expect(result.tables[0].rowCount).toBe(1);
  } finally {
    store.close();
  }
  const reopened = createDataPipelineStore(db);
  try {
    const s = (await reopened.listRawSources()).find((s) => s.id === id);
    expect(s?.config).toMatchObject(options);
    expect(s?.config.lastScannedAt).toBeGreaterThan(0);
    expect(s?.config.knownMembers).toBeDefined();
    expect(s?.config).not.toHaveProperty('password');
  } finally {
    reopened.close();
  }
});
it('Source: selected sheets and membership are preserved for merged worksheets', async () => {
  const dir = temp();
  const file = join(dir, 'file.xlsx');
  const book = XLSX.utils.book_new();
  for (const name of ['A', 'B', 'C'])
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['a'], [1]]), name);
  XLSX.writeFile(book, file);
  const store = createDataPipelineStore(join(dir, 'qa.duckdb'));
  try {
    const result = await store.createRawSource({
      sourcePath: file,
      buildMode: 'excel_merge_sheets',
      sheets: ['A', 'C'],
      fieldStrategy: 'all_text',
      password: placeholder,
    });
    const config = result.source.config;
    expect(config.sheets).toEqual(['A', 'C']);
    expect(config).not.toHaveProperty('password');
    expect(result.tables[0].rowCount).toBe(2);
    const t = await store.getRawTableRecord(result.tables[0].id);
    expect(t?.inputConfig).toMatchObject({ fieldStrategy: 'all_text', hasPassword: true });
    expect(JSON.stringify(sanitizeRawTableForIpc(t!))).not.toContain(placeholder);
  } finally {
    store.close();
  }
});
it('CSV and cloud: preserve mirror metadata, encoding and automatic processing; invalid config falls back safely', () => {
  const cloudMirror = { tableId: 'local', contentHash: 'test' };
  const dataProcessing = { strategy: 'auto' };
  const csv = {
    sourceKind: 'csv',
    header: 'auto',
    dataRegion: 'auto',
    encoding: 'gbk',
    delimiter: 'auto',
    cloudMirror,
    dataProcessing,
  };
  expect(parseRawTableConfig(JSON.stringify(csv), 'csv', 'test.csv')).toEqual(csv);
  expect(parseRawTableConfig('{', 'csv', 'test.csv')).toMatchObject({
    encoding: 'auto',
    dataProcessing,
  });
  expect(parseRawTableConfig(JSON.stringify(csv), 'cloud', '')).toEqual({
    sourceKind: 'cloud',
    cloudMirror,
    dataProcessing,
  });
  expect(() => normalizeRawTableConfig(undefined, 'cloud', '')).toThrow(
    'Cloud tableId is required'
  );
});
it('Legacy: paths, range and strategy conversion retain local import settings with explicit defaults', () => {
  const source = {
    tableName: ' QA ',
    strategy: 1,
    fieldStrategy: 1,
    readStrategy: 1,
    appendStrategy: 1,
    relativeFilePath: 'dir/test.xlsx',
    headerRowNumber: 0,
    sheetStrategy: 1,
    sheetNumber: -1,
    sheetName: '乙',
    password: placeholder,
  };
  expect(toExcelTableConfig(source)).toEqual({
    ...source,
    tableName: 'QA',
    relativeFilePath: '/dir/test.xlsx',
    sheetNumber: 1,
    headerRowNumber: 1,
  });
});
it('Summary: import local config without connecting, show only a masked identity', () => {
  const start = Date.now();
  const connect = vi.fn(() => {
    throw new Error('unexpected connection');
  });
  const svc = new CloudDatasourceService({
    store: new MemoryCloudDatasourceStore({ autoConnect: false }),
    logger: silentLocalAgentLogger,
    createAgent: connect,
  });
  try {
    svc.importConfigText(
      [
        'server:',
        '  protocol: "http"',
        '  port: 2124',
        '  agentId: "0123456789abcdef"',
        `  token: "${placeholder}"`,
        '  host: "127.0.0.1"',
        '  path: "/gw"',
      ].join('\n'),
      '/temp/demo.yaml'
    );
    const state = svc.getState();
    expect(state.config).toMatchObject({
      agentIdMasked: '0123****cdef',
      protocol: 'http',
      host: '127.0.0.1',
      port: 2124,
      path: '/gw',
      fileName: 'demo.yaml',
      hasToken: true,
    });
    expect(state.config?.importedAt).toBeGreaterThanOrEqual(start);
    expect(JSON.stringify(state)).not.toContain(placeholder);
    expect(connect).not.toHaveBeenCalled();
  } finally {
    svc.stop();
  }
});
it('Join: read conditions, preserved fields and write only active suffix or prefix strategy', () => {
  const conditions = [{ left: 'a.id', right: 'b.id', operator: '=' }];
  const keep = [{ side: 'left', wildcard: true }];
  const cfg = readJoinUiConfig({
    joinType: 'inner',
    conditions,
    keep,
    conflict: { strategy: 'suffix', leftSuffix: ' _a ', rightSuffix: ' _b ', rightPrefix: ' old ' },
  });
  expect(cfg).toMatchObject({ joinType: 'inner', conditions, keep });
  expect(buildJoinConflictConfig(cfg.conflict)).toEqual({
    strategy: 'suffix',
    leftSuffix: '_a',
    rightSuffix: '_b',
  });
  expect(
    buildJoinConflictConfig({ ...cfg.conflict, strategy: 'right_prefix', rightPrefix: ' new_ ' })
  ).toEqual({ strategy: 'right_prefix', rightPrefix: 'new_' });
});
it('Commands: create, update and list do not echo the workbook password to consumers', async () => {
  const dir = temp();
  const file = join(dir, 'one.xlsx');
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['name'], ['a']]), '甲');
  XLSX.writeFile(book, file);
  const store = createDataPipelineStore(join(dir, 'workspace.duckdb'));
  try {
    const commands = new RawTablesCommandService(store, {} as never);
    const created = await commands.createRawTable({
      filePath: file,
      sourceKind: 'excel',
      config: {
        sourceKind: 'excel',
        sheetName: '甲',
        sheetNames: ['甲'],
        headerMode: 'auto',
        headerRow: 1,
        password: placeholder,
      },
    });
    const changed = await commands.updateRawTable({ id: created.rawTable.id, name: 'renamed' });
    const listed = await commands.listRawTables();
    expect(listed.total).toBe(1);
    for (const table of [created.rawTable, changed.rawTable, listed.rawTables[0]]) {
      expect(table.inputConfig).toHaveProperty('hasPassword', true);
      expect(table.inputConfig).not.toHaveProperty('password');
      expect(JSON.stringify(table)).not.toContain(placeholder);
    }
    expect((await store.getRawTableRecord(created.rawTable.id))?.inputConfig).toHaveProperty(
      'password',
      placeholder
    );
  } finally {
    store.close();
  }
});
