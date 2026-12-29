/**
 * Table file exports — Csv / Excel data files.
 * The IPC layer selects the destination before any rows are read.
 */
import { createWorkbook } from '../../xlsx-table';
import { writeTableFile } from './table-file-writer';
import type { DataExportTableInput } from '../../../../shared/contracts';
import { quoteIdentifier, toNumber } from '../../operators';
import { csvCell } from '../input-source';
import type { DataStoreContext } from '../data-store-context';
import type { RawTableRepository } from '../repositories/raw-table-repository';

const EXPORT_MAX_ROWS = 200_000;

export interface PreparedTableExport {
  fileName: string;
  content: string | Buffer;
}

interface TableRowsSnapshot {
  columns: string[];
  rows: Record<string, unknown>[];
}

function sanitizeFileName(name: string): string {
  // eslint-disable-next-line no-control-regex
  const cleaned = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
  return cleaned.length > 0 ? cleaned : 'table';
}

export class TableExportService {
  constructor(
    private readonly ctx: DataStoreContext,
    private readonly rawTables: RawTableRepository
  ) {}

  private async lookup(input: DataExportTableInput) {
    await this.ctx.ensureMetadataReady();
    const rawTable =
      input.tableKind === 'result'
        ? await this.rawTables.requireResultTable(input.id)
        : await this.rawTables.requireInputRawTable(input.id);
    return rawTable;
  }
  async fileName(input: DataExportTableInput) {
    const table = await this.lookup(input);
    return `${sanitizeFileName(table.name)}.${input.format}`;
  }
  private async source(input: DataExportTableInput) {
    const rawTable = await this.lookup(input);
    await this.ctx.ensureReady();
    if (!(await this.ctx.physicalTableExists(rawTable.tableName))) {
      throw new Error(`Data table is not materialized: ${input.id}`);
    }
    await this.checkSize(rawTable.tableName);
    return rawTable;
  }
  async exportToFile(input: DataExportTableInput, destination: string) {
    const { tableName } = await this.source(input);
    const schema = await this.ctx.getTableColumnTypes(tableName);
    const stream = await this.ctx
      .requireConnection()
      .stream(`SELECT * FROM ${quoteIdentifier(tableName)}`);
    await writeTableFile(destination, input.format, {
      columns: schema.map((c) => c.name),
      types: schema.map((c) => c.storageType),
      batches: stream.yieldRowsJson(),
    });
  }

  async buildTableExport(input: DataExportTableInput): Promise<PreparedTableExport> {
    const rawTable = await this.source(input);
    const baseName = sanitizeFileName(rawTable.name);

    if (input.format === 'csv') {
      const snapshot = await this.readRows(rawTable.tableName);
      const csv =
        [
          snapshot.columns.map(csvCell).join(','),
          ...snapshot.rows.map((row) =>
            snapshot.columns.map((column) => csvCell(row[column])).join(',')
          ),
        ].join('\n') + '\n';
      return { fileName: `${baseName}.csv`, content: csv };
    }

    if (input.format === 'xlsx') {
      const snapshot = await this.readRows(rawTable.tableName);
      const types = new Map(
        (await this.ctx.getTableColumnTypes(rawTable.tableName)).map((column) => [
          column.name,
          column.storageType,
        ])
      );
      const workbook = createWorkbook(
        snapshot.columns,
        snapshot.columns.map((c) => types.get(c))
      );
      workbook.append(snapshot.rows.map((row) => snapshot.columns.map((c) => row[c])));
      const buffer = workbook.finish();
      return { fileName: `${baseName}.xlsx`, content: buffer };
    }
    throw new Error(`Unsupported export format: ${String(input.format)}`);
  }

  private async checkSize(tableName: string) {
    const maxRows = EXPORT_MAX_ROWS;
    const totalRows = toNumber(
      (
        await this.ctx.queryRows<{ count: number | string }>(
          `SELECT count(*) AS count FROM ${quoteIdentifier(tableName)}`
        )
      )[0]?.count
    );
    if (totalRows > maxRows) {
      throw new Error(`Data table has ${totalRows} rows, above export limit ${maxRows}`);
    }
  }
  private async readRows(tableName: string): Promise<TableRowsSnapshot> {
    const rows = await this.ctx.queryRows<Record<string, unknown>>(
      `SELECT * FROM ${quoteIdentifier(tableName)}`
    );
    return {
      columns: await this.ctx.getTableColumns(tableName),
      rows,
    };
  }
}
