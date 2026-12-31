/** data_raw_tables row access (input tables + output tables). */
import type {
  DataCreateResultTableInput,
  DataRawTable,
  DataRawTableHealth,
  DataResultTable,
} from '../../../../shared/contracts';
import { DataStoreContext, type MetadataWrite } from '../data-store-context';
import {
  DataRawTableRow,
  RESULT_TABLE_CONFIG_KIND,
  resultTableConfigJson,
  storedRawTableSourceKindSql,
  tableNameFromId,
  mapRawTableRow,
  mapResultTableRow,
  resultTableConfigPredicateSql,
} from '../data-store-records';
import { dataOperationMessage } from '../../../utils/harness-messages';
import { v4 as uuidv4 } from 'uuid';

// Retained input signatures and delete snapshots use updated_at as a version.
// Compare inside the write, even for renames, rebinds and output replacements:
// neither a repeated tick nor a clock correction may resurrect an old version.
const nextVersionSql = 'CASE WHEN updated_at >= $updatedAt THEN updated_at + 1 ELSE $updatedAt END';

export class RawTableRepository {
  constructor(private readonly ctx: DataStoreContext) {}
  async createResultTable(input: DataCreateResultTableInput = {}): Promise<DataResultTable> {
    await this.ctx.ensureMetadataReady();
    return this.createResultTableMetadata(input.name?.trim() || 'Output table', this.ctx.now());
  }
  async createResultTableMetadata(name: string, timestamp: number): Promise<DataResultTable> {
    const id = uuidv4();
    const tableName = tableNameFromId('output', id);
    await this.ctx.metaRunSql(
      `
          INSERT INTO data_raw_tables (
            id, name, source_path, source_kind, config_json, file_count,
            table_name, row_count, column_count, created_at, updated_at
          )
          VALUES (
            $id, $name, $sourcePath, 'output', $configJson, 0,
            $tableName, 0, 0, $createdAt, $updatedAt
          )
        `,
      {
        id,
        name,
        sourcePath: `duckdb://outputs/${tableName}`,
        configJson: resultTableConfigJson(),
        tableName,
        createdAt: timestamp,
        updatedAt: timestamp,
      }
    );
    return this.requireResultTable(id);
  }
  async getRawTableRecord(id: string): Promise<DataRawTable | null> {
    await this.ctx.ensureMetadataReady();
    try {
      return await this.requireInputRawTable(id);
    } catch {
      return null;
    }
  }
  async findRawTableByAutomationSyncKey(syncKey: string): Promise<DataRawTable | null> {
    await this.ctx.ensureMetadataReady();
    const rows = await this.ctx.metaQueryRows<DataRawTableRow>(
      `SELECT * FROM data_raw_tables WHERE ${storedRawTableSourceKindSql()} IN ('cloud', 'csv') AND config_json LIKE $pattern ESCAPE '\\'`,
      { pattern: `%${JSON.stringify(syncKey).replace(/[%_\\]/g, '\\$&')}%` }
    );
    return (
      rows
        .map(mapRawTableRow)
        .find(
          (table) =>
            (table.inputConfig.sourceKind === 'cloud' || table.inputConfig.sourceKind === 'csv') &&
            table.inputConfig.cloudMirror?.automationSyncKey === syncKey
        ) ?? null
    );
  }
  async findRawTableRecordByName(name: string): Promise<DataRawTable | null> {
    await this.ctx.ensureMetadataReady();
    const normalizedName = name.trim().toLowerCase();
    if (!normalizedName) return null;
    const rows = await this.ctx.metaQueryRows<DataRawTableRow>(
      `
          SELECT *
          FROM data_raw_tables
          WHERE lower(name) = $name
            AND ${storedRawTableSourceKindSql()} <> 'output'
          ORDER BY updated_at DESC, created_at DESC
          LIMIT 1
        `,
      { name: normalizedName }
    );
    return rows[0] ? mapRawTableRow(rows[0]) : null;
  }
  async getResultTableRecord(id: string): Promise<DataResultTable | null> {
    await this.ctx.ensureMetadataReady();
    return this.getResultTable(id);
  }
  async updateAutoResultTableMetadata(
    id: string,
    name: string,
    updatedAt: number
  ): Promise<DataResultTable> {
    const resultTable = await this.getResultTable(id);
    if (!resultTable) {
      return this.createResultTableMetadata(name, updatedAt);
    }
    if (resultTable.name !== name) {
      await this.ctx.metaRunSql(
        `
            UPDATE data_raw_tables
            SET name = $name,
                updated_at = ${nextVersionSql}
            WHERE id = $id
          `,
        { id, name, updatedAt }
      );
    }
    return this.requireResultTable(id);
  }
  async findRawTableByReference(reference: string): Promise<DataRawTable | null> {
    const rows = await this.ctx.metaQueryRows<DataRawTableRow>(
      `
          SELECT *
          FROM data_raw_tables
          WHERE id = $reference
             OR name = $reference
             OR table_name = $reference
          LIMIT 1
        `,
      { reference }
    );
    return rows[0] ? mapRawTableRow(rows[0]) : null;
  }
  /** Preflight and materialization must agree on missing and deleted members. */
  async requireWorkflowInput(
    reference: string,
    label: string,
    allowLast: boolean
  ): Promise<DataRawTable> {
    const rawTable = await this.findRawTableByReference(reference);
    if (!rawTable) {
      throw new Error(
        `E_INPUT_TABLE_DELETED: ${dataOperationMessage('inputTableDeleted', { name: label })}`
      );
    }
    if (rawTable.memberStatus !== 'missing' || allowLast) return rawTable;
    let sourceName = '';
    if (rawTable.sourceId) {
      const rows = await this.ctx.metaQueryRows<{ name: string }>(
        'SELECT name FROM data_raw_sources WHERE id = $id',
        { id: rawTable.sourceId }
      );
      sourceName = rows[0]?.name ? String(rows[0].name) : '';
    }
    const where = [sourceName, rawTable.memberKey].filter(Boolean).join(' / ');
    const detail = dataOperationMessage('missingWorkflowMember', {
      name: rawTable.name,
      where: where ? ` (${where})` : '',
    });
    throw new Error(`E_SOURCE_MEMBER_MISSING: ${detail}`);
  }
  buildOutputMetadataWrite(
    tableName: string,
    rowCount: number,
    columnCount: number,
    outputResultTableId?: string
  ): MetadataWrite {
    if (outputResultTableId) {
      return [
        `
            UPDATE data_raw_tables
            SET source_path = $sourcePath,
                source_kind = 'output',
                file_count = 0,
                table_name = $tableName,
                row_count = $rowCount,
                column_count = $columnCount,
                updated_at = ${nextVersionSql}
            WHERE id = $id
          `,
        {
          id: outputResultTableId,
          sourcePath: `duckdb://outputs/${tableName}`,
          tableName,
          rowCount,
          columnCount,
          updatedAt: this.ctx.now(),
        },
      ];
    }

    return [
      `
          DELETE FROM data_raw_tables
          WHERE table_name = $tableName
            AND ${storedRawTableSourceKindSql()} = 'output'
            AND coalesce(config_json, '') NOT LIKE '%"kind":"${RESULT_TABLE_CONFIG_KIND}"%'
        `,
      { tableName },
    ];
  }
  async getRawTable(id: string): Promise<DataRawTable | null> {
    const rows = await this.ctx.metaQueryRows<DataRawTableRow>(
      'SELECT * FROM data_raw_tables WHERE id = $id LIMIT 1',
      { id }
    );
    return rows[0] ? mapRawTableRow(rows[0]) : null;
  }
  async requireRawTable(id: string): Promise<DataRawTable> {
    const rawTable = await this.getRawTable(id);
    if (!rawTable) {
      throw new Error(`RawTable not found: ${id}`);
    }
    return rawTable;
  }
  async requireInputRawTable(id: string): Promise<DataRawTable> {
    return mapRawTableRow(await this.requireInputRow(id));
  }
  // The stamp belongs to this materialization, not editable import options.
  // Keep it private and read it together with the table in one query.
  async requireReferenceInput(id: string) {
    const row = await this.requireInputRow(id);
    let importRevision: string | undefined;
    try {
      const stamp: unknown = JSON.parse(row.config_json ?? '{}')?.importRevision;
      if (typeof stamp === 'string') importRevision = stamp;
    } catch {
      // Preserve the existing fallback for invalid legacy configuration.
    }
    return { table: mapRawTableRow(row), importRevision };
  }
  private async requireInputRow(id: string) {
    const rows = await this.ctx.metaQueryRows<DataRawTableRow>(
      `
          SELECT *
          FROM data_raw_tables
          WHERE id = $id
            AND ${storedRawTableSourceKindSql()} <> 'output'
          LIMIT 1
        `,
      { id }
    );
    if (!rows[0]) {
      throw new Error(`Input table not found: ${id}`);
    }
    return rows[0];
  }
  async getResultTable(id: string): Promise<DataResultTable | null> {
    const rows = await this.ctx.metaQueryRows<DataRawTableRow>(
      `
          SELECT
            d.*,
            ${this.ctx.resultTableRelatedPipelineNamesSql('d')} AS related_pipeline_names,
            ${this.ctx.resultTableRelatedPipelineIdsSql('d')} AS related_pipeline_ids
          FROM data_raw_tables d
          WHERE d.id = $id
            AND ${resultTableConfigPredicateSql('d')}
          LIMIT 1
        `,
      { id }
    );
    return rows[0] ? mapResultTableRow(rows[0]) : null;
  }

  async findResultTableByPhysicalName(tableName: string): Promise<DataResultTable | null> {
    await this.ctx.ensureMetadataReady();
    const rows = await this.ctx.metaQueryRows<{ id: string }>(
      `SELECT id FROM data_raw_tables WHERE table_name = $tableName
       AND ${resultTableConfigPredicateSql()} ORDER BY id LIMIT 1`,
      { tableName }
    );
    return rows[0] ? this.getResultTable(rows[0].id) : null;
  }
  async requireResultTable(id: string): Promise<DataResultTable> {
    const resultTable = await this.getResultTable(id);
    if (!resultTable) {
      throw new Error(`Output table not found: ${id}`);
    }
    return resultTable;
  }

  /**
   * Whether a user-managed (explicit) result-table rawTable row claims this
   * physical table. Such rows mark resources a pipeline may reference but never
   * owns — pipeline deletion must leave them alone.
   */
  async hasExplicitResultTableForTableName(tableName: string): Promise<boolean> {
    const rows = await this.ctx.metaQueryRows<{ id: string }>(
      `SELECT d.id FROM data_raw_tables d
       WHERE d.table_name = $tableName
         AND ${resultTableConfigPredicateSql('d')}
       LIMIT 1`,
      { tableName }
    );
    return rows.length > 0;
  }
  async insertRawTable(row: {
    id: string;
    name: string;
    sourcePath: string;
    sourceKind: string;
    configJson: string;
    fileCount: number;
    tableName: string;
    rowCount: number;
    columnCount: number;
    createdAt: number;
    updatedAt: number;
  }): Promise<void> {
    await this.ctx.metaRunSql(
      `
          INSERT INTO data_raw_tables (
            id, name, source_path, source_kind, config_json, file_count,
            table_name, row_count, column_count, created_at, updated_at
          )
          VALUES (
            $id, $name, $sourcePath, $sourceKind, $configJson, $fileCount,
            $tableName, $rowCount, $columnCount, $createdAt, $updatedAt
          )
        `,
      {
        id: row.id,
        name: row.name,
        sourcePath: row.sourcePath,
        sourceKind: row.sourceKind,
        configJson: row.configJson,
        fileCount: row.fileCount,
        tableName: row.tableName,
        rowCount: row.rowCount,
        columnCount: row.columnCount,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      }
    );
  }
  /** Merge-sheets table: records sheets missing at the last refresh (no re-import). */
  async setMissingMergeSheets(id: string, sheets: string[]): Promise<void> {
    const rows = await this.ctx.metaQueryRows<{ config_json: string | null }>(
      'SELECT config_json FROM data_raw_tables WHERE id = $id LIMIT 1',
      { id }
    );
    if (!rows[0]) return;
    let config: Record<string, unknown>;
    try {
      config = JSON.parse(rows[0].config_json || '{}') as Record<string, unknown>;
    } catch {
      return;
    }
    if (sheets.length) config.missingMergeSheets = sheets;
    else delete config.missingMergeSheets;
    await this.ctx.metaRunSql('UPDATE data_raw_tables SET config_json = $config WHERE id = $id', {
      config: JSON.stringify(config),
      id,
    });
  }

  async renameRawTable(id: string, name: string, updatedAt: number): Promise<void> {
    await this.ctx.metaRunSql(
      `
          UPDATE data_raw_tables
          SET name = $name,
              updated_at = ${nextVersionSql}
          WHERE id = $id
        `,
      { id, name, updatedAt }
    );
  }
  /** 数据异常 marker (null clears it after a successful refresh). */
  async setRawTableHealth(id: string, health: DataRawTableHealth | null): Promise<void> {
    await this.ctx.metaRunSql('UPDATE data_raw_tables SET health_json = $health WHERE id = $id', {
      id,
      health: health ? JSON.stringify(health) : null,
    });
  }
  buildReimportUpdate(row: {
    id: string;
    name: string;
    sourcePath: string;
    sourceKind: string;
    configJson: string;
    fileCount: number;
    rowCount: number;
    columnCount: number;
    updatedAt: number;
  }): MetadataWrite {
    return [
      `
          UPDATE data_raw_tables
          SET name = $name,
              source_path = $sourcePath,
              source_kind = $sourceKind,
              config_json = $configJson,
              file_count = $fileCount,
              health_json = NULL,
              row_count = $rowCount,
              column_count = $columnCount,
              updated_at = ${nextVersionSql}
          WHERE id = $id
        `,
      row,
    ];
  }
  buildResultRebindUpdate(row: {
    id: string;
    name: string | null;
    sourcePath: string;
    configJson: string;
    rowCount: number;
    columnCount: number;
    updatedAt: number;
  }): MetadataWrite {
    return [
      `
          UPDATE data_raw_tables
          SET name = coalesce($name, name),
              source_path = $sourcePath,
              source_kind = 'output',
              config_json = $configJson,
              file_count = 0,
              row_count = $rowCount,
              column_count = $columnCount,
              updated_at = ${nextVersionSql}
          WHERE id = $id
        `,
      row,
    ];
  }
  async updateResultTableMetadata(row: {
    id: string;
    name: string | null;
    sourcePath: string;
    configJson: string;
    updatedAt: number;
  }): Promise<void> {
    await this.ctx.metaRunSql(
      `
          UPDATE data_raw_tables
          SET name = coalesce($name, name),
              source_path = $sourcePath,
              source_kind = 'output',
              config_json = $configJson,
              file_count = 0,
              updated_at = ${nextVersionSql}
          WHERE id = $id
        `,
      {
        id: row.id,
        name: row.name,
        sourcePath: row.sourcePath,
        configJson: row.configJson,
        updatedAt: row.updatedAt,
      }
    );
  }
  async updateRawTableSourcePath(id: string, sourcePath: string, at: number): Promise<void> {
    await this.ctx.metaRunSql(
      `UPDATE data_raw_tables SET source_path = $sourcePath, updated_at = ${nextVersionSql} WHERE id = $id`,
      { id, sourcePath, updatedAt: at }
    );
  }
  async deleteRawTableRow(id: string): Promise<void> {
    await this.ctx.metaRunSql('DELETE FROM data_raw_tables WHERE id = $id', { id });
  }
  async deleteRawTableRowsByTableName(tableName: string): Promise<void> {
    await this.ctx.metaRunSql('DELETE FROM data_raw_tables WHERE table_name = $tableName', {
      tableName,
    });
  }
}
