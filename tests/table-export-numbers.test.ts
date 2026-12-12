import { it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import { TableExportService } from '../src/main/data/store/services/table-export-service';
import type { DataStoreContext } from '../src/main/data/store/data-store-context';
import type { RawTableRepository } from '../src/main/data/store/repositories/raw-table-repository';

it('exports safe BIGINT/DECIMAL cells as numbers without coercing text IDs or large integers', async () => {
  const types = ['BIGINT', 'VARCHAR', 'BIGINT', 'DECIMAL(10,2)'];
  const columns = ['amount', 'code', 'wide', 'price'];
  const ctx = {
    ensureMetadataReady: async () => {},
    ensureReady: async () => {},
    physicalTableExists: async () => true,
    getTableColumns: async () => columns,
    getTableColumnTypes: async () => columns.map((name, i) => ({ name, storageType: types[i] })),
    queryRows: async (sql: string) =>
      sql.includes('count(*)')
        ? [{ count: 2 }]
        : ['7', '11'].map((amount) => ({
            amount,
            code: '00012',
            wide: '9007199254740993',
            price: '12.25',
          })),
  } as unknown as DataStoreContext;
  const repo = {
    requireResultTable: async () => ({ name: 'test', tableName: 't' }),
  } as unknown as RawTableRepository;
  const { content } = await new TableExportService(ctx, repo).buildTableExport({
    id: 't',
    tableKind: 'result',
    format: 'xlsx',
  });
  const sheet = XLSX.read(content, { type: 'buffer' }).Sheets.data;
  expect(sheet.A2.v + sheet.A3.v).toBe(18);
  expect(sheet.B2.v).toBe('00012');
  expect(sheet.C2.v).toBe('9007199254740993');
  expect(sheet.D2.v).toBe(12.25);
});
