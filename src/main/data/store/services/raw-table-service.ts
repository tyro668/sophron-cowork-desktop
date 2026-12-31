import type { DataDeleteTarget } from '../../../../shared/contracts';
import { isImportedLibrary } from '../../../migration/libraries';
import { matchesDeleteTarget } from '../workspace-list';
import { dataOperationMessage } from '../../../utils/harness-messages';
import { RawTableError } from '../../../../shared/contracts/data/issues';
/** Input/output table materialization: import, update, preview, export. */
import type {
  DataWorkflowNode,
  DataRawTableColumnTypeOverride,
  DataRawTableConfig,
  DataRawTableFolderConfig,
  DataRawTablePreview,
  DataRawTableSourceKind,
  DataRawTable,
  DataImportRawTableInput,
  DataResultTable,
  DataPreviewRawTableSourceInput,
  DataPreviewRawTableInput,
  DataUpdateRawTableInput,
  DataUpdateResultTableInput,
} from '../../../../shared/contracts';
import { normalizeCsvEncoding, withCsvReadPath } from '../csv-encoding';
import { duckDbTypeForDataFieldType } from '../../../../shared/data-field-types';
import {
  compileTypedProjection,
  quoteIdentifier,
  toNumber,
  quoteValueIdentifier,
} from '../../operators';
import { DataStoreContext, type MetadataWrite } from '../data-store-context';
import {
  resultTableConfigJson,
  tableNameFromId,
  DataRawTableCsvExport,
} from '../data-store-records';
import {
  normalizeImportSourcePath,
  normalizeRawTableConfig,
  normalizeStoredRawTableConfig,
  normalizeRawTableSourceKind,
  normalizePreviewLimit,
  normalizePreviewOffset,
  normalizePreviewRow,
  PreparedRawTableImport,
  buildUnionSqlFromTempTablesWithStrategy,
  LOCAL_AGENT_SYSTEM_FIELDS,
  csvCell,
  rawTableNameFromPath,
  defaultExcelConfig,
  defaultFolderConfig,
  getImportSourceFiles,
  inferWorkbookColumnTypes,
  isExcelFile,
  normalizeCsvExportMaxRows,
  normalizeWorkbookValueForDuckDb,
  ParsedWorkbookRows,
  parseWorkbookRows,
  readImportRelationForPath,
} from '../input-source';
import { notifyRawTablesDeleted } from '../raw-table-deleted-hook';
import { RawTableRepository } from '../repositories/raw-table-repository';
import {
  TableReplacementCoordinator,
  type TableReplacement,
} from './table-replacement-coordinator';
import { stringConfigValue } from '../workflow-model';
import { TableCommitJournal } from '../repositories/table-commit-journal';
import { RawSourceRepository } from '../repositories/raw-source-repository';
import { NormalizerService } from './normalizer-service';
import * as fs from 'fs';
import { createHash } from 'node:crypto';
import { isRawTableUnavailable } from '../../../../shared/contracts';
import { basename, dirname, relative } from 'path';
import type { DataColumnTypeInfo } from '../../../../shared/data-field-types';
import type { DataRawFolderMergeReport } from '../../../../shared/contracts';
import { getWorkbookSheetNames, resolveSheetBySelector } from '../input-source';
import { v4 as uuidv4 } from 'uuid';
import { evaluatePass } from '../../../../shared/fix-error';

const REFRESH_MIN_ROW_RATIO = 0.5;
const REFRESH_SAMPLE_ROWS = 500;

/** Same source, same settings: a refresh (automation, file watch, 刷新) rather than a user edit. */
function isRefreshOf(
  rawTable: DataRawTable,
  sourcePath: string,
  sourceKind: DataRawTableSourceKind,
  config: DataRawTableConfig | undefined
): boolean {
  if (sourcePath !== rawTable.sourcePath || sourceKind !== rawTable.sourceKind) return false;
  if (!config) return true;
  const comparable = (value: DataRawTableConfig) => {
    const copy = { ...(value as unknown as Record<string, unknown>) };
    delete copy.sheetNames;
    delete copy.mergeReport;
    delete copy.missingMergeSheets;
    return JSON.stringify(copy);
  };
  // Do not reopen the workbook to compare settings. A missing sheet would
  // otherwise be replaced with the first remaining one before validation.
  return (
    comparable(normalizeStoredRawTableConfig(config, sourceKind, sourcePath)) ===
    comparable(normalizeStoredRawTableConfig(rawTable.inputConfig, sourceKind, sourcePath))
  );
}

function mergePreservedPassword(
  next: DataRawTableConfig | undefined,
  previous: DataRawTableConfig
): DataRawTableConfig | undefined {
  if (!next) return next;
  if (
    (next.sourceKind === 'excel' || next.sourceKind === 'folder') &&
    (previous.sourceKind === 'excel' || previous.sourceKind === 'folder') &&
    !next.password &&
    next.hasPassword !== false &&
    previous.password
  ) {
    return { ...next, password: previous.password, hasPassword: true };
  }
  return next;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export interface BoundTableSnapshot {
  materialized: boolean;
  name: string;
  tableName: string;
  sourceId?: string | null;
  sourcePath?: string;
  sourceKind?: string;
  updatedAt: number;
  healthReason?: string;
  columns: string[];
  columnTypes: DataColumnTypeInfo[];
  rowCount: number;
}

export type ReferenceRead =
  | { mode: 'describe' }
  | { mode: 'sample'; limit: number; localPreview?: boolean }
  | {
      mode: 'stream';
      header: number | string[];
      writeRow: (row: (string | null)[]) => Promise<void>;
    };

export interface ReferenceSnapshot {
  materialized: boolean;
  columns: string[];
  columnTypes: DataColumnTypeInfo[];
  rowCount: number;
  rows: Array<Record<string, string | number | boolean | null>>;
  freshness: 'materialized' | 'source' | 'fallback';
  versionKey: string;
  updatedAt: number;
}

function fileStamp(path: string) {
  const stat = fs.statSync(path, { bigint: true });
  const stamp = JSON.stringify([
    path,
    String(stat.ino),
    String(stat.size),
    String(stat.mtimeNs),
    String(stat.ctimeNs),
  ]);
  return { stat, stamp };
}

/** Version the entire file set, not the random TEMP name or just the newest file.
 * Store only an opaque revision in cloud settings, never local paths. */
function sourceRevision(raw: DataRawTable, importRevision?: string) {
  const files = getImportSourceFiles(raw.sourcePath, raw.sourceKind, raw.inputConfig);
  const hash = createHash('sha256');
  // updatedAt also advances on a rename, so it cannot prove that a local
  // file was imported. Reuse rows only for the untouched original import.
  // Never widen the existing automatic invocation policy for user scripts:
  // a rename alone must not run a published normalizer.
  const custom = raw.inputConfig.dataProcessing?.strategy === 'customize';
  let newerFile = false;
  let changed = !!raw.health || raw.createdAt !== raw.updatedAt || raw.sourceKind === 'folder';
  for (const path of raw.sourceKind === 'folder' ? [raw.sourcePath, ...files] : files) {
    const { stat, stamp } = fileStamp(path);
    hash.update(stamp);
    if (
      (path !== raw.sourcePath || raw.sourceKind !== 'folder') &&
      Number(stat.mtimeMs) > raw.updatedAt
    )
      newerFile = true;
    if (!importRevision && Math.max(Number(stat.mtimeMs), Number(stat.ctimeMs)) >= raw.createdAt)
      changed = true;
  }
  const revision = hash.digest('hex');
  if (importRevision && importRevision !== revision) changed = true;
  return { changed: custom ? newerFile : changed, key: `${raw.tableName}:${revision}` };
}

function hasLocalInput(table: DataRawTable) {
  return (
    Boolean(table.sourcePath) &&
    table.sourceKind !== 'cloud' &&
    !isCloudRawTableConfig(table.inputConfig) &&
    !/^(duckdb|raw-table):\/\//.test(table.sourcePath)
  );
}

function checkSelectedSheets(table: DataRawTable) {
  const config = table.inputConfig;
  if (config.sourceKind !== 'excel') return;
  const names = getWorkbookSheetNames(table.sourcePath, config.password);
  const selected = config.mergeSheets?.length ? config.mergeSheets : [config.sheetName];
  const missing = selected.find((sheet) => sheet && !names.includes(sheet));
  if (missing) throw new Error(dataOperationMessage('missingSheet', { sheet: missing }));
}

export class RawTableService {
  /** Fired after a staged table commit completes — 'reimport' carries a raw
   * table id, 'rebind_output' a result table id. Listener errors are swallowed. */
  onTableCommitted?: (tableId: string, operation: 'reimport' | 'rebind_output') => void;
  private readonly replacements: TableReplacementCoordinator;
  constructor(
    private readonly ctx: DataStoreContext,
    private readonly rawTables: RawTableRepository,
    private readonly normalizerService: NormalizerService,
    tableCommits: TableCommitJournal,
    private readonly sources?: RawSourceRepository
  ) {
    this.replacements = new TableReplacementCoordinator(ctx, tableCommits, (id, operation) =>
      this.onTableCommitted?.(id, operation)
    );
  }
  async importRawTable(input: DataImportRawTableInput): Promise<DataRawTable> {
    return this.ctx.runExclusive(() => this.importRawTableUnsafe(input), 'importRawTable');
  }
  private async importRawTableUnsafe(input: DataImportRawTableInput): Promise<DataRawTable> {
    await this.ctx.ensureReady();
    const sourcePath = normalizeImportSourcePath(input.filePath);
    const id = uuidv4();
    const tableName = tableNameFromId('rawTable', id);
    try {
      const sourceKind = normalizeRawTableSourceKind(input.sourceKind, sourcePath);
      // Capture the stamp before reading. File clocks and Date.now() need not agree,
      // and a file replaced during import must not inherit the old snapshot.
      const importRevision =
        sourceKind === 'csv' || sourceKind === 'excel'
          ? createHash('sha256').update(fileStamp(sourcePath).stamp).digest('hex')
          : undefined;
      const prepared = await this.createRawTableTableFromSource(
        tableName,
        sourcePath,
        sourceKind,
        input.config
      );
      const now = this.ctx.now();
      const name = input.name?.trim() || rawTableNameFromPath(sourcePath);
      await this.rawTables.insertRawTable({
        id,
        name,
        sourcePath,
        sourceKind,
        configJson: JSON.stringify({ ...prepared.config, importRevision }),
        fileCount: prepared.fileCount,
        tableName,
        rowCount: prepared.rowCount,
        columnCount: prepared.columnCount,
        createdAt: now,
        updatedAt: now,
      });
      await this.attachToSource(id, name, sourcePath, sourceKind, prepared.config, input);
      return this.rawTables.requireRawTable(id);
    } catch (error) {
      await this.ctx.dropTableIfExists(tableName);
      throw error;
    }
  }
  /** Every input table belongs to a source; a plain import gets its own single-table source. */
  private async attachToSource(
    id: string,
    name: string,
    sourcePath: string,
    sourceKind: DataRawTableSourceKind,
    config: DataRawTableConfig,
    input: DataImportRawTableInput
  ): Promise<void> {
    if (!this.sources) return;
    if (input.sourceId) {
      await this.sources.attachMember({
        rawTableId: id,
        sourceId: input.sourceId,
        memberKey: input.memberKey ?? null,
      });
      return;
    }
    const sheet = config.sourceKind === 'excel' ? config.sheetName : null;
    const sourceId = uuidv4();
    const cloud = isCloudRawTableConfig(config);
    await this.sources.insertSource({
      id: sourceId,
      name,
      sourcePath,
      sourceKind: cloud ? 'cloud' : sourceKind,
      buildMode: cloud
        ? 'cloud_table'
        : sourceKind === 'excel'
          ? config.sourceKind === 'excel' && config.mergeSheets
            ? 'excel_merge_sheets'
            : 'excel_single'
          : sourceKind === 'folder'
            ? 'folder_merge'
            : 'single',
      config: {
        autoInclude: false,
        ...(config.sourceKind === 'excel'
          ? { sheets: config.mergeSheets ?? (sheet ? [sheet] : []) }
          : {}),
        ...(config.sourceKind === 'folder' && config.sheetSelector
          ? { sheetSelector: config.sheetSelector }
          : {}),
        lastScannedAt: this.ctx.now(),
      },
      at: this.ctx.now(),
    });
    await this.sources.attachMember({ rawTableId: id, sourceId, memberKey: sheet });
  }
  async updateRawTable(input: DataUpdateRawTableInput): Promise<DataRawTable> {
    return this.ctx.runExclusive(
      () => this.updateRawTableUnsafe(input),
      `updateRawTable:${input.id}`
    );
  }
  private async updateRawTableUnsafe(input: DataUpdateRawTableInput): Promise<DataRawTable> {
    await this.ctx.ensureMetadataReady();
    const rawTable = await this.rawTables.requireRawTable(input.id);
    // A cloud binding must be materialized by the cloud import service first.
    // A config-only save may change processing settings, never relabel stale rows.
    if (!input.filePath && input.config?.sourceKind === 'cloud') {
      const previous =
        rawTable.inputConfig.sourceKind === 'cloud' || rawTable.inputConfig.sourceKind === 'csv'
          ? rawTable.inputConfig.cloudMirror
          : undefined;
      const next = input.config.cloudMirror;
      if (
        !previous ||
        previous.tableId !== next.tableId ||
        previous.spaceId !== next.spaceId ||
        previous.projectId !== next.projectId
      ) {
        throw new Error('Use cloud import to change the linked cloud table');
      }
    }
    const name = input.name?.trim();
    const shouldReimport =
      Boolean(input.filePath) || Boolean(input.config) || Boolean(input.sourceKind);
    const sourcePath = input.filePath
      ? normalizeImportSourcePath(input.filePath)
      : shouldReimport
        ? rawTable.sourcePath
        : null;

    if (!sourcePath) {
      if (name && name !== rawTable.name) {
        await this.rawTables.renameRawTable(rawTable.id, name, this.ctx.now());
      }
      return this.rawTables.requireRawTable(rawTable.id);
    }

    await this.replacements.replace([
      {
        rawTableId: rawTable.id,
        targetTable: rawTable.tableName,
        operation: 'reimport',
        stage: (table) => this.stageReimport(table, rawTable, sourcePath, input),
      },
    ]);
    return this.rawTables.requireRawTable(rawTable.id);
  }

  /** Build and validate private rows only. Never clear an old warning or
   * publish source settings until the entire replacement set commits. */
  private async stageReimport(
    replacementTable: string,
    rawTable: DataRawTable,
    sourcePath: string,
    input: DataUpdateRawTableInput,
    batch?: { retainedInputs?: string }
  ): Promise<MetadataWrite[]> {
    const sourceKind = normalizeRawTableSourceKind(
      input.sourceKind ?? rawTable.sourceKind,
      sourcePath
    );
    const incomingConfig = mergePreservedPassword(input.config, rawTable.inputConfig);
    const refresh = Boolean(batch) || isRefreshOf(rawTable, sourcePath, sourceKind, incomingConfig);
    let prepared: PreparedRawTableImport;
    try {
      // File watchers and direct refreshes must validate the same selection
      // as workflow refreshes. Only an explicit edit may change the sheet.
      if (refresh) checkSelectedSheets(rawTable);
      prepared = await this.createRawTableTableFromSource(
        replacementTable,
        sourcePath,
        sourceKind,
        incomingConfig ?? rawTable.inputConfig
      );
      if (refresh) {
        const problem = await this.inspectRefresh(rawTable, replacementTable, prepared.rowCount);
        if (problem) throw new RawTableError('E_RAW_TABLE_ABNORMAL', problem);
      }
    } catch (error) {
      if (refresh) await this.markAbnormal(rawTable.id, errorText(error), batch?.retainedInputs);
      throw error;
    }
    const now = Math.max(rawTable.updatedAt + 1, this.ctx.now());
    const writes: MetadataWrite[] = [
      this.rawTables.buildReimportUpdate({
        id: rawTable.id,
        name: input.name?.trim() || rawTable.name,
        sourcePath,
        sourceKind,
        configJson: JSON.stringify(prepared.config),
        fileCount: prepared.fileCount,
        rowCount: prepared.rowCount,
        columnCount: prepared.columnCount,
        updatedAt: now,
      }),
    ];
    if (this.sources && isCloudRawTableConfig(prepared.config)) {
      writes.push(this.sources.buildCloudSourceUpdate(rawTable.id));
    }
    if (this.sources && rawTable.sourceId && prepared.config.sourceKind === 'folder') {
      const owner = await this.sources.getSource(rawTable.sourceId);
      if (owner && owner.buildMode === 'folder_merge') {
        const fc = prepared.config;
        writes.push(
          this.sources.buildConfigUpdate(
            owner.id,
            {
              ...owner.config,
              fileRange: fc.fileRange,
              sheetSelector: fc.sheetSelector,
              recursive: fc.recursive !== false,
              sortBy: fc.sortBy,
              schemaStrategy: fc.schemaStrategy,
              sheetStrategy: fc.sheetStrategy,
              headerMode: fc.headerMode,
              headerRow: fc.headerRow,
              fieldStrategy: fc.fieldStrategy,
              systemFields: fc.systemFields,
            },
            now
          )
        );
      }
    }
    return writes;
  }
  private async markAbnormal(id: string, reason: string, retainedInputs?: string): Promise<void> {
    await this.rawTables.setRawTableHealth(id, {
      status: 'abnormal',
      retainedInputs,
      reason: reason.slice(0, 500),
      at: this.ctx.now(),
    });
  }

  /**
   * Refresh checks on the staged table before it replaces the current one: the shared result
   * criteria (evaluatePass: rows, header repeats, placeholder columns, …), the previous
   * columns still present and still filled, and no sharp row drop.
   */
  private async inspectRefresh(
    rawTable: DataRawTable,
    stagingTable: string,
    rowCount: number
  ): Promise<string | null> {
    const previousRows = rawTable.rowCount;
    if (previousRows === 0) return null;
    const [previousColumns, columns] = await Promise.all([
      this.ctx.getTableColumns(rawTable.tableName).catch(() => [] as string[]),
      this.ctx.getTableColumns(stagingTable),
    ]);
    if (rowCount === 0) return `刷新后 0 行（上次 ${previousRows} 行）`;
    const missing = previousColumns.filter((column) => !columns.includes(column));
    if (missing.length > 0) return `刷新后缺少列：${missing.slice(0, 6).join('、')}`;
    if (previousRows >= 10 && rowCount < previousRows * REFRESH_MIN_ROW_RATIO)
      return `行数从 ${previousRows} 降到 ${rowCount}`;
    const sample = async (table: string) =>
      (
        await this.ctx.queryRows<Record<string, unknown>>(
          `SELECT * FROM ${quoteIdentifier(table)} LIMIT ${REFRESH_SAMPLE_ROWS}`
        )
      ).map((row) => {
        const record: Record<string, string> = {};
        for (const [key, value] of Object.entries(row))
          record[key] = value === null || value === undefined ? '' : String(value);
        return record;
      });
    const before = await sample(rawTable.tableName).catch(() => []);
    const filledBefore = previousColumns.filter((column) =>
      before.some((row) => String(row[column] ?? '').trim() !== '')
    );
    const verdict = evaluatePass({
      ok: true,
      columns,
      rows: await sample(stagingTable),
      totalRows: rowCount,
      expectedColumns: filledBefore.map((name) => ({ name })),
    });
    return verdict.ok
      ? null
      : (verdict.reason ?? '结果检查未通过').replace(/^通过但结果异常：/, '');
  }

  async updateResultTable(input: DataUpdateResultTableInput): Promise<DataResultTable> {
    return this.ctx.runExclusive(
      () => this.updateResultTableUnsafe(input),
      `updateResultTable:${input.id}`
    );
  }
  private async updateResultTableUnsafe(
    input: DataUpdateResultTableInput
  ): Promise<DataResultTable> {
    await this.ctx.ensureMetadataReady();
    const resultTable = await this.rawTables.requireResultTable(input.id);
    const name = input.name?.trim();
    const nextName = name && name !== resultTable.name ? name : null;
    const hasSourceRawTableChange =
      Object.prototype.hasOwnProperty.call(input, 'sourceRawTableId') &&
      (input.sourceRawTableId ?? null) !== resultTable.sourceRawTableId;

    if (!nextName && !hasSourceRawTableChange) {
      return resultTable;
    }

    if (hasSourceRawTableChange && input.sourceRawTableId) {
      const sourceRawTable = await this.rawTables.requireInputRawTable(input.sourceRawTableId);
      await this.ctx.ensureReady();
      if (!(await this.ctx.physicalTableExists(sourceRawTable.tableName))) {
        throw new Error(`Input table is not materialized: ${sourceRawTable.id}`);
      }
      await this.replacements.replace([
        {
          rawTableId: resultTable.id,
          operation: 'rebind_output',
          targetTable: resultTable.tableName,
          stage: async (stagingTable) => {
            await this.ctx.runSql(
              `CREATE TABLE ${quoteIdentifier(stagingTable)} AS SELECT * FROM ${quoteIdentifier(
                sourceRawTable.tableName
              )}`
            );
            const rowCount = await this.ctx.countRows(stagingTable);
            const columnCount = (await this.ctx.getTableColumns(stagingTable)).length;
            return [
              this.rawTables.buildResultRebindUpdate({
                id: resultTable.id,
                name: nextName,
                sourcePath: `raw-table://${sourceRawTable.id}`,
                configJson: resultTableConfigJson(sourceRawTable.id, resultTable.cloudAction),
                rowCount,
                columnCount,
                updatedAt: this.ctx.now(),
              }),
            ];
          },
        },
      ]);
      return this.rawTables.requireResultTable(input.id);
    }

    if (hasSourceRawTableChange) {
      await this.rawTables.updateResultTableMetadata({
        id: resultTable.id,
        name: nextName,
        sourcePath: `duckdb://outputs/${resultTable.tableName}`,
        configJson: resultTableConfigJson(undefined, resultTable.cloudAction),
        updatedAt: this.ctx.now(),
      });
      return this.rawTables.requireResultTable(input.id);
    }

    if (nextName) {
      await this.rawTables.renameRawTable(resultTable.id, nextName, this.ctx.now());
    }
    return this.rawTables.requireResultTable(input.id);
  }
  recoverPendingTableCommits(): Promise<void> {
    return this.replacements.recover();
  }
  async previewRawTableSource(input: DataPreviewRawTableSourceInput): Promise<DataRawTablePreview> {
    // Builds and drops TEMP tables on the shared connection — DDL must
    // serialize with commits, so previews hold the exclusive section.
    return this.ctx.runExclusive(
      () => this.previewRawTableSourceUnsafe(input),
      `previewRawTableSource:${input.filePath ?? 'rawTable'}`
    );
  }
  private async previewRawTableSourceUnsafe(
    input: DataPreviewRawTableSourceInput
  ): Promise<DataRawTablePreview> {
    await this.ctx.ensureReady();
    const sourcePath = normalizeImportSourcePath(input.filePath);
    const sourceKind = normalizeRawTableSourceKind(input.sourceKind, sourcePath);
    const config = normalizeRawTableConfig(input.config, sourceKind, sourcePath);
    const limit = normalizePreviewLimit(input.limit);
    const offset = normalizePreviewOffset(input.offset);
    if (config.dataProcessing?.strategy === 'customize') {
      return this.normalizerService.previewPublishedRawTableNormalizerVersion({
        sourcePath,
        sourceKind,
        config,
        limit,
        offset,
      });
    }
    const tempTables: string[] = [];
    let previewTable: string | null = null;
    try {
      tempTables.push(
        ...(await this.buildSourceTempTables(sourcePath, sourceKind, config, 'rawTable_preview'))
          .tempTables
      );
      if (tempTables.length === 0) {
        throw new Error('No Excel or Csv files were found for the input table');
      }

      const unionSql = await this.unionSqlFor(tempTables, config);
      previewTable = tableNameFromId('rawTable_preview_union', uuidv4());
      await this.ctx.runSql(`CREATE TEMP TABLE ${quoteIdentifier(previewTable)} AS ${unionSql}`);
      const countRows = await this.ctx.queryRows<{ count: number | string }>(
        `SELECT count(*) AS count FROM ${quoteIdentifier(previewTable)}`
      );
      const totalRows = toNumber(countRows[0]?.count);
      const { columnTypes, projection } = await this.rawProjection(previewTable, config);
      const rows = await this.ctx.queryRows<Record<string, unknown>>(
        `SELECT ${projection} FROM ${quoteIdentifier(previewTable)} LIMIT ${limit} OFFSET ${offset}`
      );
      return {
        columns: columnTypes.map((c) => c.name),
        columnTypes,
        rows: rows.map(normalizePreviewRow),
        fileCount: tempTables.length,
        limit,
        offset,
        totalRows,
      };
    } finally {
      if (previewTable) {
        await this.ctx.dropTableIfExists(previewTable).catch(() => undefined);
      }
      for (const tempTable of tempTables) {
        await this.ctx.dropTableIfExists(tempTable).catch(() => undefined);
      }
    }
  }
  async previewRawTable(input: DataPreviewRawTableInput): Promise<DataRawTablePreview> {
    await this.ctx.ensureMetadataReady();
    const rawTable = await this.rawTables.requireRawTable(input.id);
    await this.ctx.ensureReady();
    const limit = normalizePreviewLimit(input.limit);
    const offset = normalizePreviewOffset(input.offset);
    const tableName = quoteIdentifier(rawTable.tableName);
    if (!(await this.ctx.physicalTableExists(rawTable.tableName))) {
      if (isImportedLibrary()) throw new Error(dataOperationMessage('migrationUnloaded'));
      return {
        columns: [],
        columnTypes: [],
        rows: [],
        fileCount: rawTable.fileCount,
        limit,
        offset,
        totalRows: 0,
      };
    }
    const countRows = await this.ctx.queryRows<{ count: number | string }>(
      `SELECT count(*) AS count FROM ${tableName}`
    );
    const rows = await this.ctx.queryRows<Record<string, unknown>>(
      `SELECT * FROM ${tableName} LIMIT ${limit} OFFSET ${offset}`
    );
    return {
      columns: await this.ctx.getTableColumns(rawTable.tableName),
      columnTypes: await this.ctx.getTableColumnTypes(rawTable.tableName),
      rows: rows.map(normalizePreviewRow),
      fileCount: rawTable.fileCount,
      limit,
      offset,
      totalRows: toNumber(countRows[0]?.count),
    };
  }
  async exportRawTableCsv(input: {
    tableKind: 'raw' | 'result';
    id: string;
    maxRows?: number;
  }): Promise<DataRawTableCsvExport> {
    await this.ctx.ensureMetadataReady();
    const rawTable =
      input.tableKind === 'result'
        ? await this.rawTables.requireResultTable(input.id)
        : await this.rawTables.requireInputRawTable(input.id);
    await this.ctx.ensureReady();
    if (!(await this.ctx.physicalTableExists(rawTable.tableName))) {
      throw new Error(`Data table is not materialized: ${input.id}`);
    }

    const rowCount = await this.ctx.countRows(rawTable.tableName);
    const maxRows = normalizeCsvExportMaxRows(input.maxRows);
    if (rowCount > maxRows) {
      throw new Error(`Data table has ${rowCount} rows, above export limit ${maxRows}`);
    }

    const columns = await this.ctx.getTableColumns(rawTable.tableName);
    const rows = await this.ctx.queryRows<Record<string, unknown>>(
      `SELECT * FROM ${quoteIdentifier(rawTable.tableName)}`
    );
    const csv = [
      columns.map(csvCell).join(','),
      ...rows.map((row) => columns.map((column) => csvCell(row[column])).join(',')),
    ].join('\n');

    return {
      tableKind: input.tableKind,
      id: rawTable.id,
      name: rawTable.name,
      tableName: rawTable.tableName,
      columns,
      rowCount,
      columnCount: columns.length,
      csv: `${csv}\n`,
    };
  }
  async deleteRawTable(
    id: string,
    options?: { keepEmptySource?: boolean; silent?: boolean; expected?: DataDeleteTarget }
  ): Promise<boolean> {
    const deleted = await this.ctx.runExclusive(async () => {
      await this.ctx.ensureReady();
      if (options?.expected && !(await matchesDeleteTarget(this.ctx, id, false, options.expected)))
        return false;
      const rawTable = await this.rawTables.getRawTable(id);
      if (!rawTable) {
        return false;
      }
      // Physical drop first: if the process dies before the row delete, the
      // leftover metadata row is a ghost that deleteRawTable can retry. The
      // reverse order would orphan an invisible physical table.
      await this.ctx.dropTableIfExists(rawTable.tableName);
      await this.rawTables.deleteRawTableRow(id);
      if (!options?.keepEmptySource) await this.sources?.deleteEmptySources();
      return true;
    }, `deleteRawTable:${id}`);
    if (deleted && !options?.silent) await notifyRawTablesDeleted([id]);
    return deleted;
  }
  async createRawTableTableFromSource(
    tableName: string,
    sourcePath: string,
    sourceKind: DataRawTableSourceKind,
    inputConfig?: DataRawTableConfig,
    temporary = false
  ): Promise<PreparedRawTableImport> {
    const config = normalizeRawTableConfig(inputConfig, sourceKind, sourcePath);
    if (config.dataProcessing?.strategy === 'customize') {
      return this.normalizerService.createRawTableTableFromPublishedNormalizer(
        tableName,
        sourcePath,
        sourceKind,
        config,
        temporary
      );
    }
    const tempTables: string[] = [];
    try {
      const built = await this.buildSourceTempTables(
        sourcePath,
        sourceKind,
        config,
        'rawTable_import'
      );
      tempTables.push(...built.tempTables);
      if (tempTables.length === 0 && built.report) {
        throw new Error(
          `No file in the folder can be merged (${built.report.missingSheetFiles.length} missing the sheet, ${built.report.typeConflictFiles.length} with type conflicts)`
        );
      }

      await this.createRawTableTableFromTempTables(tableName, tempTables, config, temporary);
      const rowCount = await this.ctx.countRows(tableName);
      const columnCount = (await this.ctx.getTableColumns(tableName)).length;
      const nextConfig: DataRawTableConfig =
        built.report && config.sourceKind === 'folder'
          ? { ...config, mergeReport: built.report }
          : config;
      return {
        rowCount,
        columnCount,
        fileCount: tempTables.length,
        config: nextConfig,
      };
    } finally {
      for (const tempTable of tempTables) {
        await this.ctx.dropTableIfExists(tempTable).catch(() => undefined);
      }
    }
  }
  /**
   * Temp tables for one raw table: one per file (folder merge), one per sheet (Excel sheet
   * merge, with a `_sheet` column) or a single one. Folder merge reads the configured sheet of
   * each Excel file, adds `_来源文件`, leaves out files without that sheet and files whose column
   * types conflict with the rest; missing columns are filled with nulls by the UNION BY NAME.
   */
  async buildSourceTempTables(
    sourcePath: string,
    sourceKind: DataRawTableSourceKind,
    config: DataRawTableConfig,
    prefix: string
  ): Promise<{ tempTables: string[]; report: DataRawFolderMergeReport | null }> {
    // The caller can clean up only after a successful return. Track the names
    // before each CREATE: a partially built folder may fail on a later member.
    const owned: string[] = [];
    try {
      return await this.buildOwnedSourceTables(sourcePath, sourceKind, config, prefix, owned);
    } catch (error) {
      for (const name of owned) await this.ctx.dropTableIfExists(name).catch(() => undefined);
      throw error;
    }
  }

  private async buildOwnedSourceTables(
    sourcePath: string,
    sourceKind: DataRawTableSourceKind,
    config: DataRawTableConfig,
    prefix: string,
    owned: string[]
  ): Promise<{ tempTables: string[]; report: DataRawFolderMergeReport | null }> {
    const allocate = (suffix: string) => {
      const name = tableNameFromId(prefix, `${uuidv4()}_${suffix}`);
      owned.push(name);
      return name;
    };
    const tempTables: string[] = [];
    if (config.sourceKind === 'excel' && config.mergeSheets && config.mergeSheets.length > 1) {
      // Validate exactly the parsed data used for this import. Do not silently
      // union a renamed or missing Excel column, even during unattended refresh.
      let expected: string[] | undefined;
      for (const [index, sheetName] of config.mergeSheets.entries()) {
        const headerRow = config.mergeHeaderRows?.[sheetName];
        const parsed = parseWorkbookRows(
          sourcePath,
          {
            ...config,
            sheetName,
            ...(typeof headerRow === 'number' ? { headerMode: 'manual' as const, headerRow } : {}),
          },
          'import'
        );
        validateSelectedSheet(parsed, sheetName, expected, config.mergeSheets?.[0]);
        expected = parsed.columns;
        const tempTable = allocate(String(index));
        tempTables.push(tempTable);
        const allText = config.fieldStrategy === 'all_text';
        await this.createTempTableFromWorkbookRows(
          tempTable,
          parsed,
          allText ? undefined : config.columnTypeOverrides,
          allText
        );
        await this.appendConstantColumn(tempTable, SHEET_SYSTEM_COLUMN, sheetName);
      }
      return { tempTables, report: null };
    }
    const importFiles = getImportSourceFiles(sourcePath, sourceKind, config);
    if (sourceKind !== 'folder') {
      for (const [index, filePath] of importFiles.entries()) {
        const tempTable = allocate(String(index));
        await this.createImportTempTable(tempTable, filePath, index, config);
        tempTables.push(tempTable);
      }
      return { tempTables, report: null };
    }
    const folderConfig = config.sourceKind === 'folder' ? config : defaultFolderConfig();
    const excluded = new Set(folderConfig.excludedFiles ?? []);
    const report: DataRawFolderMergeReport = {
      includedFiles: [],
      missingSheetFiles: [],
      typeConflictFiles: [],
      filledColumns: [],
    };
    const perFile: Array<{ file: string; table: string; types: DataColumnTypeInfo[] }> = [];
    const allSheets = folderConfig.sheetStrategy === 'all';
    const password = folderConfig.password;
    let subIndex = 0;
    for (const [index, filePath] of importFiles.entries()) {
      const file = relative(sourcePath, filePath) || basename(filePath);
      if (excluded.has(file)) continue;
      const sheetNames = isExcelFile(filePath)
        ? allSheets
          ? getWorkbookSheetNames(filePath, password)
          : [
              resolveSheetBySelector(
                folderConfig.sheetSelector,
                getWorkbookSheetNames(filePath, password)
              ),
            ].filter((name): name is string => Boolean(name))
        : [null];
      if (isExcelFile(filePath) && sheetNames.length === 0) {
        report.missingSheetFiles.push(file);
        continue;
      }
      for (const sheetName of sheetNames) {
        let fileConfig: DataRawTableConfig = config;
        if (isExcelFile(filePath)) {
          const excel = defaultExcelConfig(filePath, password);
          fileConfig = {
            ...excel,
            sheetName: sheetName ?? excel.sheetName,
            headerMode: folderConfig.headerMode === 'manual' ? 'manual' : 'auto',
            headerRow: folderConfig.headerRow ?? 1,
            password,
            fieldStrategy: folderConfig.fieldStrategy,
            columnTypeOverrides: folderConfig.columnTypeOverrides,
          };
        }
        const tempTable = allocate(`${index}_${subIndex}`);
        subIndex += 1;
        await this.createImportTempTable(tempTable, filePath, index, fileConfig);
        if (folderConfig.skipEmptyFiles && (await this.ctx.countRows(tempTable)) === 0) {
          await this.ctx.dropTableIfExists(tempTable);
          continue;
        }
        const types = await this.folderCompatibilityTypes(tempTable, folderConfig);
        await this.castTempTableToVarchar(tempTable, owned);
        await this.appendFolderSystemColumns(tempTable, {
          sourcePath,
          filePath,
          file,
          sheetName: sheetName ?? '',
          folderConfig,
        });
        perFile.push({ file, table: tempTable, types });
      }
    }
    const skipConflicts = folderConfig.schemaStrategy !== 'align_by_index';
    const conflicts = skipConflicts
      ? findTypeConflicts(perFile.map((f) => ({ file: f.file, types: f.types })))
      : new Map<string, string[]>();
    for (const entry of perFile) {
      const columns = conflicts.get(entry.file);
      if (columns) {
        report.typeConflictFiles.push({ file: entry.file, columns });
        await this.ctx.dropTableIfExists(entry.table);
        continue;
      }
      if (!report.includedFiles.includes(entry.file)) report.includedFiles.push(entry.file);
      tempTables.push(entry.table);
    }
    report.filledColumns = findFilledColumns(
      perFile
        .filter((f) => !conflicts.has(f.file))
        .map((f) => ({ file: f.file, columns: f.types.map((t) => t.name) }))
    );
    return { tempTables, report };
  }
  // Compare digit-only identifiers with unpadded integer columns from other files.
  // This is a compatibility hint only; never cast the padded values to make them match.
  async folderCompatibilityTypes(
    table: string,
    config?: DataRawTableFolderConfig
  ): Promise<Array<DataColumnTypeInfo & { digitText?: boolean }>> {
    if (config?.fieldStrategy === 'all_text') return this.ctx.getTableColumnTypes(table);
    const types = await this.ctx.inferTableColumnTypes(table, config?.columnTypeOverrides);
    const checks = types.flatMap((column, index) => {
      if (column.type !== 'text') return [];
      const text = `trim(${quoteIdentifier(column.name)})`;
      return [`bool_and(regexp_full_match(${text}, '[0-9]+')) AS k${index}`];
    });
    if (!checks.length) return types;
    const [keys] = await this.ctx.queryRows<Record<string, boolean>>(
      `SELECT ${checks.join(', ')} FROM ${quoteIdentifier(table)}`
    );
    return types.map((column, index) =>
      keys?.[`k${index}`] ? { ...column, digitText: true } : column
    );
  }
  /** Folder files are stacked as text, then the merged table is re-typed once. */
  private async castTempTableToVarchar(tableName: string, owned: string[]): Promise<void> {
    const types = await this.ctx.getTableColumnTypes(tableName);
    if (types.every((column) => column.storageType.toUpperCase() === 'VARCHAR')) return;
    const casted = tableNameFromId('rawTable_cast', uuidv4());
    owned.push(casted);
    const projection = types
      .map(
        (column) =>
          `CAST(${quoteValueIdentifier(column.name)} AS VARCHAR) AS ${quoteValueIdentifier(column.name)}`
      )
      .join(', ');
    await this.ctx.runSql(
      `CREATE TEMP TABLE ${quoteIdentifier(casted)} AS SELECT ${projection} FROM ${quoteIdentifier(tableName)}`
    );
    await this.ctx.dropTableIfExists(tableName);
    await this.ctx.runSql(
      `ALTER TABLE ${quoteIdentifier(casted)} RENAME TO ${quoteIdentifier(tableName)}`
    );
  }
  async appendConstantColumn(tableName: string, columnName: string, value: string): Promise<void> {
    const existing = new Set(
      (await this.ctx.getTableColumns(tableName)).map((column) => column.toLowerCase())
    );
    if (existing.has(columnName.toLowerCase())) return;
    await this.ctx.runSql(
      `ALTER TABLE ${quoteIdentifier(tableName)} ADD COLUMN ${quoteValueIdentifier(columnName)} VARCHAR`
    );
    await this.ctx.runSql(
      `UPDATE ${quoteIdentifier(tableName)} SET ${quoteValueIdentifier(columnName)} = $value`,
      { value }
    );
  }
  async createImportTempTable(
    tableName: string,
    filePath: string,
    index: number,
    config: DataRawTableConfig
  ): Promise<void> {
    const columnTypeOverrides =
      config.sourceKind === 'cloud' ||
      ('fieldStrategy' in config && config.fieldStrategy === 'all_text')
        ? undefined
        : config.columnTypeOverrides;
    if (isExcelFile(filePath)) {
      const workbookConfig =
        config.sourceKind === 'excel'
          ? config
          : {
              ...defaultExcelConfig(filePath, 'password' in config ? config.password : undefined),
              password: 'password' in config ? config.password : undefined,
            };
      await this.createTempTableFromWorkbookRows(
        tableName,
        parseWorkbookRows(filePath, workbookConfig, 'import'),
        columnTypeOverrides,
        'fieldStrategy' in config && config.fieldStrategy === 'all_text'
      );
      return;
    }

    const parameterName = `sourcePath${index}`;
    const relation = readImportRelationForPath(filePath, parameterName);
    const castClauses = (columnTypeOverrides ?? []).map(
      (override) =>
        `TRY_CAST(${quoteValueIdentifier(override.name)} AS ${duckDbTypeForDataFieldType(override.type)}) AS ${quoteValueIdentifier(override.name)}`
    );
    const selectSql =
      castClauses.length > 0
        ? `SELECT * REPLACE (${castClauses.join(', ')}) FROM ${relation}`
        : `SELECT * FROM ${relation}`;
    await withCsvReadPath(
      filePath,
      config.sourceKind === 'csv' ? normalizeCsvEncoding(config.encoding) : 'auto',
      (readPath) =>
        this.ctx.runSql(`CREATE TEMP TABLE ${quoteIdentifier(tableName)} AS ${selectSql}`, {
          [parameterName]: readPath,
        })
    );
  }
  async appendSourceFileNameColumn(tableName: string, filePath: string): Promise<void> {
    const existingColumns = new Set(
      (await this.ctx.getTableColumns(tableName)).map((column) => column.toLowerCase())
    );
    let columnName = 'source_file_name';
    let suffix = 2;
    while (existingColumns.has(columnName.toLowerCase())) {
      columnName = `source_file_name_${suffix}`;
      suffix += 1;
    }
    await this.ctx.runSql(
      `ALTER TABLE ${quoteIdentifier(tableName)} ADD COLUMN ${quoteValueIdentifier(columnName)} VARCHAR`
    );
    await this.ctx.runSql(
      `UPDATE ${quoteIdentifier(tableName)} SET ${quoteValueIdentifier(columnName)} = $sourceFileName`,
      { sourceFileName: basename(filePath) }
    );
  }
  async createTempTableFromWorkbookRows(
    tableName: string,
    parsed: ParsedWorkbookRows,
    columnTypeOverrides?: DataRawTableColumnTypeOverride[],
    allText = false
  ): Promise<void> {
    if (parsed.columns.length === 0) {
      throw new Error('Excel workbook has no readable columns');
    }

    const overrideMap = new Map(
      (columnTypeOverrides ?? []).map((override) => [override.name, override.type])
    );
    const inferredTypes = inferWorkbookColumnTypes(parsed);
    const resolvedTypes = parsed.columns.map((column, index) =>
      allText ? ('text' as const) : (overrideMap.get(column) ?? inferredTypes[index])
    );
    const columnSql = parsed.columns
      .map(
        (column, index) =>
          `${quoteValueIdentifier(column)} ${duckDbTypeForDataFieldType(resolvedTypes[index])}`
      )
      .join(', ');
    await this.ctx.runSql(`CREATE TEMP TABLE ${quoteIdentifier(tableName)} (${columnSql})`);

    if (parsed.rows.length === 0) {
      return;
    }

    const columnList = parsed.columns.map(quoteValueIdentifier).join(', ');
    const placeholders = parsed.columns
      .map((column, index) =>
        overrideMap.has(column)
          ? `TRY_CAST($value${index} AS ${duckDbTypeForDataFieldType(resolvedTypes[index])})`
          : `$value${index}`
      )
      .join(', ');
    const sql = `INSERT INTO ${quoteIdentifier(tableName)} (${columnList}) VALUES (${placeholders})`;
    for (const row of parsed.rows) {
      const values: Record<string, string | number | null> = {};
      for (let index = 0; index < parsed.columns.length; index += 1) {
        const value = row[index];
        values[`value${index}`] = normalizeWorkbookValueForDuckDb(value, resolvedTypes[index]);
      }
      await this.ctx.runSql(sql, values);
    }
  }
  async createRawTableTableFromTempTables(
    tableName: string,
    tempTables: string[],
    config?: DataRawTableConfig,
    temporary = false
  ): Promise<void> {
    if (tempTables.length === 0) {
      throw new Error('No Excel or Csv files were found for the input table');
    }

    const unionSql = await this.unionSqlFor(tempTables, config);
    const unionTable = tableNameFromId('rawTable_import_union', uuidv4());
    try {
      await this.ctx.runSql(`CREATE TEMP TABLE ${quoteIdentifier(unionTable)} AS ${unionSql}`);
      const { projection } = await this.rawProjection(unionTable, config);
      await this.ctx.runSql(
        `CREATE ${temporary ? 'TEMP ' : ''}TABLE ${quoteIdentifier(tableName)} AS SELECT ${projection} FROM ${quoteIdentifier(unionTable)}`
      );
    } finally {
      await this.ctx.dropTableIfExists(unionTable).catch(() => undefined);
    }
  }

  // Preview and commit use the same type decisions. Excel has already resolved the
  // entire sheet, and an all-text import must not be inferred a second time.
  private async rawProjection(table: string, config?: DataRawTableConfig) {
    if (
      config?.sourceKind === 'excel' ||
      (config && 'fieldStrategy' in config && config.fieldStrategy === 'all_text')
    ) {
      return { columnTypes: await this.ctx.getTableColumnTypes(table), projection: '*' };
    }
    const overrides =
      config && 'columnTypeOverrides' in config ? config.columnTypeOverrides : undefined;
    const columnTypes = await this.ctx.inferTableColumnTypes(
      table,
      overrides,
      config?.sourceKind === 'csv'
    );
    const projection =
      columnTypes
        .map((column) => compileTypedProjection(column, quoteIdentifier(column.name)))
        .join(', ') || '*';
    return { columnTypes, projection };
  }

  private async unionSqlFor(tempTables: string[], config?: DataRawTableConfig): Promise<string> {
    const strategy =
      config?.sourceKind === 'folder' && config.schemaStrategy === 'align_by_index'
        ? 'align_by_index'
        : 'align_by_name';
    if (strategy === 'align_by_index') {
      const columnNames: string[][] = [];
      for (const tempTable of tempTables) {
        columnNames.push(await this.ctx.getTableColumns(tempTable));
      }
      return buildUnionSqlFromTempTablesWithStrategy(tempTables, strategy, columnNames);
    }
    return buildUnionSqlFromTempTablesWithStrategy(tempTables, 'align_by_name');
  }

  private async appendFolderSystemColumns(
    tableName: string,
    input: {
      sourcePath: string;
      filePath: string;
      file: string;
      sheetName: string;
      folderConfig: DataRawTableFolderConfig;
    }
  ): Promise<void> {
    const fields = input.folderConfig.systemFields;
    if (fields === 'none') return;
    if (fields === 'local_agent') {
      const relDir = relative(input.sourcePath, dirname(input.filePath)).split(/[\\/]/).join('/');
      const folderName = relDir
        ? `${basename(input.sourcePath)}/${relDir}`
        : basename(input.sourcePath);
      await this.appendConstantColumn(tableName, LOCAL_AGENT_SYSTEM_FIELDS[0], folderName);
      await this.appendConstantColumn(
        tableName,
        LOCAL_AGENT_SYSTEM_FIELDS[1],
        basename(input.filePath)
      );
      await this.appendConstantColumn(tableName, LOCAL_AGENT_SYSTEM_FIELDS[2], input.sheetName);
      return;
    }
    if (input.folderConfig.keepSourceFileName !== false || fields === 'source_file') {
      await this.appendConstantColumn(
        tableName,
        SOURCE_FILE_SYSTEM_COLUMN,
        input.file.split(/[\\/]/).join('/')
      );
    }
    if (input.folderConfig.sheetStrategy === 'all' && input.sheetName) {
      await this.appendConstantColumn(tableName, SHEET_SYSTEM_COLUMN, input.sheetName);
    }
  }
  async describeBoundTable(tableKind: 'raw' | 'result', id: string): Promise<BoundTableSnapshot> {
    await this.ctx.ensureMetadataReady();
    const record =
      tableKind === 'result'
        ? await this.rawTables.getResultTableRecord(id)
        : await this.rawTables.getRawTableRecord(id);
    if (!record) {
      throw new Error(tableKind === 'result' ? '结果表不存在' : '原始表不存在');
    }
    await this.ctx.ensureReady();
    const materialized = await this.ctx.physicalTableExists(record.tableName);
    const columns = materialized ? await this.ctx.getTableColumns(record.tableName) : [];
    const columnTypes = materialized ? await this.ctx.getTableColumnTypes(record.tableName) : [];
    const rowCount = materialized ? await this.ctx.countRows(record.tableName) : 0;
    const healthReason =
      tableKind === 'raw' && 'health' in record && record.health ? record.health.reason : undefined;
    return {
      materialized,
      name: record.name,
      tableName: record.tableName,
      sourceId: tableKind === 'raw' ? (record as { sourceId?: string | null }).sourceId : undefined,
      sourcePath: tableKind === 'raw' ? (record as { sourcePath?: string }).sourcePath : undefined,
      sourceKind: tableKind === 'raw' ? (record as { sourceKind?: string }).sourceKind : undefined,
      updatedAt: record.updatedAt,
      healthReason,
      columns,
      columnTypes,
      rowCount,
    };
  }

  async previewBoundTable(
    tableKind: 'raw' | 'result',
    id: string,
    limit = 100,
    offset = 0
  ): Promise<{
    materialized: boolean;
    name: string;
    columns: string[];
    columnTypes: DataColumnTypeInfo[];
    rows: Array<Record<string, string | number | boolean | null>>;
    rowCount: number;
  }> {
    return this.previewSnapshot(await this.describeBoundTable(tableKind, id), limit, offset);
  }

  private async previewSnapshot(described: BoundTableSnapshot, limit: number, offset: number) {
    if (!described.materialized) {
      return {
        materialized: false,
        name: described.name,
        columns: [],
        columnTypes: [],
        rows: [],
        rowCount: 0,
      };
    }
    const safeLimit = Math.max(1, Math.min(500, Math.floor(limit)));
    const safeOffset = Math.max(0, Math.floor(offset));
    const rows = await this.ctx.queryRows<Record<string, unknown>>(
      `SELECT * FROM ${quoteIdentifier(described.tableName)} LIMIT ${safeLimit} OFFSET ${safeOffset}`
    );
    return {
      materialized: true,
      name: described.name,
      columns: described.columns,
      columnTypes: described.columnTypes,
      rows: rows.map(normalizePreviewRow),
      rowCount: described.rowCount,
    };
  }

  async iterateBoundTableRows(
    tableKind: 'raw' | 'result',
    id: string,
    writeRow: (row: (string | null)[]) => Promise<void>
  ): Promise<{ columns: string[]; rowCount: number; materialized: boolean }> {
    return this.iterateSnapshot(await this.describeBoundTable(tableKind, id), writeRow);
  }

  private async iterateSnapshot(
    described: BoundTableSnapshot,
    writeRow: (row: (string | null)[]) => Promise<void>
  ) {
    if (!described.materialized) {
      return { columns: described.columns, rowCount: 0, materialized: false };
    }
    const pageSize = 1000;
    let offset = 0;
    let written = 0;
    for (;;) {
      const rows = await this.ctx.queryRows<Record<string, unknown>>(
        `SELECT * FROM ${quoteIdentifier(described.tableName)} LIMIT ${pageSize} OFFSET ${offset}`
      );
      if (rows.length === 0) break;
      for (const row of rows) {
        const values = described.columns.map((column) => {
          const value = row[column];
          if (value === null || value === undefined) return null;
          return String(value);
        });
        await writeRow(values);
        written += 1;
      }
      offset += rows.length;
      if (rows.length < pageSize) break;
    }
    return { columns: described.columns, rowCount: written, materialized: true };
  }

  /** Called inside the pipeline's exclusive section. Refresh only the referenced members,
   * never reconcile a whole folder (which can add or delete unrelated tables). */
  async prepareWorkflowInputsUnsafe(
    nodes: DataWorkflowNode[],
    fallback: string | null | undefined,
    refresh: boolean
  ): Promise<void> {
    const sources = new Map<string, DataRawTable>();
    const inputs = nodes.filter((node) => node.type === 'input' && node.config.disabled !== true);
    // Resolve every eligible binding before staging. Keep historical fallback
    // references, and trim strings just like the workflow compiler.
    const resolveReference = ({ config, label, id }: DataWorkflowNode) => {
      if (config.source === 'pipeline') return fallback;
      if (config.source && config.source !== 'rawTable') return null;
      const ref =
        stringConfigValue(config.rawTableId) || stringConfigValue(config.sourceRawTableId);
      if (ref) return ref;
      if (config.source !== 'rawTable') return fallback;
      const legacy = stringConfigValue(config.name) || stringConfigValue(config.alias);
      if (!legacy)
        throw new Error(dataOperationMessage('inputSourceRequired', { name: label || id }));
      return legacy;
    };
    // An explicit opt-in to use last data applies only to imported runs. It
    // must never let a latest run refresh the other inputs around a gap.
    for (const node of nodes.length ? inputs : [undefined]) {
      const ref = node ? resolveReference(node) : fallback;
      if (!ref) continue;
      const table = await this.rawTables.requireWorkflowInput(
        ref,
        node?.label || node?.id || ref,
        !refresh && node?.config.allowMissingSourceMember === true
      );
      sources.set(table.id, table);
    }
    // A failed *source* read need not invalidate the entire last committed
    // materialization. But never trust a legacy abnormal table or allow a
    // detached reimport to turn a previously retained batch into a mixed one.
    const tables = Array.from(sources.values());
    const signature = createHash('sha256')
      .update(
        JSON.stringify(
          tables
            .map((t) => [t.id, t.tableName, t.updatedAt])
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        )
      )
      .digest('hex');
    const unverified = tables.find((t) => t.health && t.health.retainedInputs !== signature);
    if (!refresh) {
      if (unverified) throw new RawTableError('E_RAW_TABLE_ABNORMAL', unverified.health!.reason);
      return;
    }
    const plans: TableReplacement[] = [];
    for (const table of tables) {
      const config = table.inputConfig;
      if (!hasLocalInput(table)) continue;
      plans.push({
        rawTableId: table.id,
        targetTable: table.tableName,
        operation: 'reimport',
        stage: async (staging) => {
          try {
            return await this.stageReimport(
              staging,
              table,
              table.sourcePath,
              {
                id: table.id,
                config,
              },
              { retainedInputs: unverified ? undefined : signature }
            );
          } catch (error) {
            throw new Error(
              dataOperationMessage('refreshFailed', { name: table.name, reason: errorText(error) }),
              { cause: error }
            );
          }
        },
      });
    }
    await this.replacements.replace(plans);
  }

  /** The store holds its exclusive scope through the last row. A cloud request
   * never calls updateRawTable, records health, or publishes a commit event. */
  async readReferencedTable(
    kind: 'raw' | 'result',
    id: string,
    request: ReferenceRead
  ): Promise<ReferenceSnapshot> {
    await this.ctx.ensureReady();
    const input = kind === 'raw' ? await this.rawTables.requireReferenceInput(id) : null;
    const raw = input?.table ?? null;
    if (isRawTableUnavailable(raw)) throw new Error(`E_SOURCE_MEMBER_MISSING: ${id}`);
    const bound = await this.describeBoundTable(kind, id);
    let snapshot = bound;
    let versionKey = bound.tableName;
    let freshness: ReferenceSnapshot['freshness'] = 'materialized';
    let temp: string | undefined;
    try {
      if (raw && hasLocalInput(raw)) {
        try {
          const revision = sourceRevision(raw, input?.importRevision);
          versionKey = revision.key;
          if (
            !revision.changed &&
            raw.inputConfig.dataProcessing?.strategy === 'customize' &&
            (raw.health || !bound.materialized)
          ) {
            throw new Error('E_REFERENCE_NOT_VERIFIED');
          }
          if (revision.changed || !bound.materialized) {
            temp = tableNameFromId('reference_read', uuidv4());
            snapshot = await this.prepareReference(raw, bound, temp);
            if (sourceRevision(raw).key !== revision.key) throw new Error('E_REFERENCE_CHANGED');
            freshness = 'source';
          }
        } catch (cause) {
          // Only a human preview can label a stale snapshot. Protocol requests
          // have no staleness field, so never substitute old data for a failed read.
          if (request.mode !== 'sample' || !request.localPreview || !bound.materialized) {
            throw new Error(dataOperationMessage('referenceReadFailed', { name: raw.name }), {
              cause,
            });
          }
          snapshot = bound;
          freshness = 'fallback';
        }
      }
      const { columns, columnTypes, materialized, updatedAt } = snapshot;
      const output: ReferenceSnapshot = {
        columns,
        columnTypes,
        materialized,
        updatedAt,
        versionKey,
        freshness,
        rowCount: snapshot.rowCount,
        rows: [],
      };
      if (materialized && request.mode === 'sample') {
        output.rows = (await this.previewSnapshot(snapshot, request.limit, 0)).rows;
      } else if (materialized && request.mode === 'stream') {
        const { header } = request;
        if (
          Array.isArray(header) &&
          (header.length !== columns.length ||
            header.some((name, index) => name !== columns[index]))
        ) {
          throw new Error(dataOperationMessage('referenceSchemaChanged'));
        }
        output.rowCount = (await this.iterateSnapshot(snapshot, request.writeRow)).rowCount;
      }
      return output;
    } finally {
      if (temp) await this.ctx.dropTableIfExists(temp);
    }
  }

  private async prepareReference(
    raw: DataRawTable,
    bound: BoundTableSnapshot,
    tableName: string
  ): Promise<BoundTableSnapshot> {
    checkSelectedSheets(raw);
    const { rowCount } = await this.createRawTableTableFromSource(
      tableName,
      raw.sourcePath,
      raw.sourceKind,
      raw.inputConfig,
      true
    );
    const problem = await this.inspectRefresh(raw, tableName, rowCount);
    if (problem) throw new RawTableError('E_RAW_TABLE_ABNORMAL', problem);
    const columnTypes = await this.ctx.getTableColumnTypes(tableName);
    return {
      ...bound,
      materialized: true,
      tableName,
      rowCount,
      columnTypes,
      columns: columnTypes.map((col) => col.name),
    };
  }
}

/** System column naming the file each merged row came from. */

export const SOURCE_FILE_SYSTEM_COLUMN = '_来源文件';
/** System column naming the sheet each merged row came from. */
export const SHEET_SYSTEM_COLUMN = '_sheet';

type TypeFamily = 'number' | 'date' | 'boolean' | 'text';
function typeFamily(type: string): TypeFamily {
  if (type === 'integer' || type === 'float' || type === 'decimal') return 'number';
  if (type === 'date' || type === 'datetime') return 'date';
  if (type === 'boolean') return 'boolean';
  return 'text';
}

/**
 * A file conflicts when one of its columns has a different type family than most files
 * (ties go to the earliest file). Columns only some files have are not conflicts.
 */
export function findTypeConflicts(
  files: Array<{ file: string; types: Array<{ name: string; type: string; digitText?: boolean }> }>
): Map<string, string[]> {
  const digitText = new Set(
    files.flatMap(({ types }) => types.filter((c) => c.digitText).map((c) => c.name))
  );
  const byColumn = new Map<string, Array<{ file: string; family: TypeFamily }>>();
  for (const entry of files) {
    for (const column of entry.types) {
      const list = byColumn.get(column.name) ?? [];
      const family =
        column.type === 'integer' && digitText.has(column.name) ? 'text' : typeFamily(column.type);
      list.push({ file: entry.file, family });
      byColumn.set(column.name, list);
    }
  }
  const conflicts = new Map<string, string[]>();
  for (const [column, list] of byColumn) {
    if (list.length < 2) continue;
    const counts = new Map<TypeFamily, number>();
    for (const item of list) counts.set(item.family, (counts.get(item.family) ?? 0) + 1);
    if (counts.size < 2) continue;
    let winner = list[0].family;
    for (const [family, count] of counts) {
      if (count > (counts.get(winner) ?? 0)) winner = family;
    }
    for (const item of list) {
      if (item.family === winner) continue;
      conflicts.set(item.file, [...(conflicts.get(item.file) ?? []), column]);
    }
  }
  return conflicts;
}

/** Columns some merged files lack (their values become null), with the files that lack them. */
export function findFilledColumns(
  files: Array<{ file: string; columns: string[] }>
): Array<{ name: string; missingInFiles: string[] }> {
  const all: string[] = [];
  for (const entry of files) {
    for (const column of entry.columns) if (!all.includes(column)) all.push(column);
  }
  return all
    .filter((column) => column !== SOURCE_FILE_SYSTEM_COLUMN)
    .map((name) => ({
      name,
      missingInFiles: files.filter((f) => !f.columns.includes(name)).map((f) => f.file),
    }))
    .filter((entry) => entry.missingInFiles.length > 0);
}

/** Cloud-space mirrors (cloud binding or a cached cloud CSV) form their own source kind. */
export function isCloudRawTableConfig(config: DataRawTableConfig | null | undefined): boolean {
  if (!config) return false;
  if (config.sourceKind === 'cloud') return true;
  return Boolean((config as { cloudMirror?: unknown }).cloudMirror);
}

export function validateSelectedSheet(
  parsed: ParsedWorkbookRows,
  sheetName: string,
  expected?: readonly string[],
  firstSheet?: string
): void {
  if (parsed.sheetName !== sheetName)
    throw new Error(`E_SHEET_NOT_FOUND: 找不到工作表“${sheetName}”`);
  if (!parsed.rows.length) throw new Error(`E_EMPTY_SHEET: 工作表“${sheetName}”没有数据行`);
  if (
    expected &&
    (parsed.columns.length !== expected.length ||
      parsed.columns.some((name, index) => name !== expected[index]))
  ) {
    // Neither sheet is authoritative: the first one may have drifted too.
    const at = Math.min(expected.length, parsed.columns.length);
    const changed = parsed.columns.findIndex((name, i) => name !== expected[i]);
    const index = changed < 0 ? at : changed;
    const label = (name?: string) => {
      if (name === undefined) return '（无此列）';
      const text = name.replace(/\s+/g, ' ').trim();
      return `“${Array.from(text).slice(0, 60).join('')}${Array.from(text).length > 60 ? '…' : ''}”`;
    };
    throw new Error(
      `E_MERGE_COLUMNS: 合并表头不一致，第${index + 1}列：${label(firstSheet)} 为 ${label(expected[index])}，${label(sheetName)} 为 ${label(parsed.columns[index])}。请核对两张工作表的表头行、列名和顺序。`
    );
  }
}
