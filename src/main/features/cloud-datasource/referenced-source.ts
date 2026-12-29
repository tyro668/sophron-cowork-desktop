/**
 * 云数据源上报 / 取数源：本地文件有变更时使用私有快照，不更新共享的原始表。
 */
import type {
  CloudDatasourceTablePreview,
  CloudDatasourceTableRef,
} from '../../../shared/contracts';
import {
  isCloudDatasourceRefNameConfirmed,
  isRawTableUnavailable,
} from '../../../shared/contracts';
import type { ReferenceRead, ReferenceSnapshot } from '../../data/store/services/raw-table-service';
import type { ExcelMetaPayload } from '../../local-agent/excel/analyzer';
import type { ExcelTableInfo, TableRows } from '../../local-agent/excel/local-excel-source';
import {
  MemoryExcelVersionStore,
  stageVersion,
  type ExcelVersionStore,
  type UnchangedFile,
} from '../../local-agent/excel/local-excel-source';
import { recordToCells, speTypesFromColumns } from './field-mapping';

export interface CloudTableStorePort {
  importRawTable: (
    input: import('../../../shared/contracts').DataImportRawTableInput
  ) => Promise<import('../../../shared/contracts').DataRawTable>;
  getRawTableRecord: (
    id: string
  ) => Promise<import('../../../shared/contracts').DataRawTable | null>;
  getResultTableRecord: (
    id: string
  ) => Promise<import('../../../shared/contracts').DataResultTable | null>;
  readReferencedTable: (
    kind: 'raw' | 'result',
    id: string,
    request: ReferenceRead
  ) => Promise<ReferenceSnapshot>;
}

export function createCloudTableStoreAdapter(
  requireStore: () => CloudTableStorePort
): CloudTableStorePort {
  return {
    importRawTable: (input) => requireStore().importRawTable(input),
    getRawTableRecord: (id) => requireStore().getRawTableRecord(id),
    getResultTableRecord: (id) => requireStore().getResultTableRecord(id),
    readReferencedTable: (kind, id, request) =>
      requireStore().readReferencedTable(kind, id, request),
  };
}

export type StoredTableRef = Pick<
  CloudDatasourceTableRef,
  'reportName' | 'kind' | 'tableId' | 'nameConfirmed'
>;

export async function resolveTableRef(
  store: CloudTableStorePort,
  ref: StoredTableRef
): Promise<CloudDatasourceTableRef> {
  try {
    if (ref.kind === 'raw') {
      const raw = await store.getRawTableRecord(ref.tableId);
      if (!raw) {
        return { ...ref, status: 'missing', statusReason: '原始表已删除' };
      }
      if (isRawTableUnavailable(raw)) {
        return {
          ...ref,
          displayName: raw.name,
          status: 'missing',
          statusReason: 'E_SOURCE_MEMBER_MISSING',
          rowCount: raw.rowCount,
          columnCount: raw.columnCount,
        };
      }
      if (raw.health) {
        return {
          ...ref,
          displayName: raw.name,
          status: 'abnormal',
          statusReason: raw.health.reason,
          rowCount: raw.rowCount,
          columnCount: raw.columnCount,
        };
      }
      return {
        ...ref,
        displayName: raw.name,
        status: 'ok',
        rowCount: raw.rowCount,
        columnCount: raw.columnCount,
      };
    }
    const result = await store.getResultTableRecord(ref.tableId);
    if (!result) {
      return { ...ref, status: 'missing', statusReason: '结果表已删除' };
    }
    try {
      const described = await store.readReferencedTable('result', ref.tableId, {
        mode: 'describe',
      });
      if (!described.materialized) {
        return {
          ...ref,
          displayName: result.name,
          status: 'unmaterialized',
          statusReason: '结果表尚未物化',
          rowCount: result.rowCount,
          columnCount: result.columnCount,
        };
      }
    } catch {
      return {
        ...ref,
        displayName: result.name,
        status: 'unmaterialized',
        statusReason: '结果表尚未物化',
        rowCount: result.rowCount,
        columnCount: result.columnCount,
      };
    }
    return {
      ...ref,
      displayName: result.name,
      status: 'ok',
      rowCount: result.rowCount,
      columnCount: result.columnCount,
    };
  } catch (error) {
    return {
      ...ref,
      status: 'missing',
      statusReason: error instanceof Error ? error.message : String(error),
    };
  }
}

function infoOf(ref: StoredTableRef, index: number): ExcelTableInfo {
  return {
    id: ref.reportName,
    manual: true,
    type: 'excel',
    directoryPath: '',
    sortIndex: index,
  };
}

export class ReferencedTableSource {
  readonly versionStore: ExcelVersionStore;

  constructor(
    public sourceName: string,
    private refs: StoredTableRef[],
    private readonly store: CloudTableStorePort | undefined,
    versionStore?: ExcelVersionStore
  ) {
    this.versionStore = versionStore ?? new MemoryExcelVersionStore();
  }

  setRefs(refs: StoredTableRef[]): void {
    this.refs = refs;
  }

  private requireStore(): CloudTableStorePort {
    if (!this.store) throw new Error('数据仓库尚未就绪');
    return this.store;
  }

  private refOf(
    tableId: string,
    options?: { includePending?: boolean }
  ): { ref: StoredTableRef; index: number } {
    const index = this.refs.findIndex((item) => item.reportName === tableId);
    if (index < 0) throw new Error(`can not found table ${tableId}`);
    const ref = this.refs[index];
    if (!options?.includePending && !isCloudDatasourceRefNameConfirmed(ref)) {
      throw new Error(`can not found table ${tableId}`);
    }
    return { ref, index };
  }

  async listTables(errors?: Map<string, string>): Promise<ExcelTableInfo[]> {
    if (!this.store) return [];
    const out: ExcelTableInfo[] = [];
    for (const [index, ref] of this.refs.entries()) {
      if (!isCloudDatasourceRefNameConfirmed(ref)) continue;
      const resolved = await resolveTableRef(this.store, ref);
      if (resolved.status === 'ok') {
        out.push(infoOf(ref, index));
      } else if (errors && resolved.statusReason) {
        errors.set(ref.reportName, resolved.statusReason);
      }
    }
    return out;
  }

  async getTable(
    tableId: string,
    options?: { includePending?: boolean }
  ): Promise<ExcelTableInfo | undefined> {
    const index = this.refs.findIndex((item) => item.reportName === tableId);
    if (index < 0) return undefined;
    const ref = this.refs[index];
    if (!options?.includePending && !isCloudDatasourceRefNameConfirmed(ref)) return undefined;
    if (!this.store) return infoOf(ref, index);
    const resolved = await resolveTableRef(this.store, ref);
    if (resolved.status === 'missing') return undefined;
    return infoOf(ref, index);
  }

  private async load(ref: StoredTableRef, request: ReferenceRead = { mode: 'describe' }) {
    const snapshot = await this.requireStore().readReferencedTable(ref.kind, ref.tableId, request);
    if (!snapshot.materialized) {
      throw new Error(`结果表尚未物化，无法上报：${ref.reportName}`);
    }
    return snapshot;
  }

  async rowCount(table: ExcelTableInfo): Promise<number> {
    return (await this.load(this.refOf(table.id).ref)).rowCount;
  }

  async queryMeta(table: ExcelTableInfo, messageId?: string): Promise<ExcelMetaPayload> {
    const { ref } = this.refOf(table.id);
    return this.metadata(ref, await this.load(ref), messageId);
  }

  private metadata(
    ref: StoredTableRef,
    snapshot: ReferenceSnapshot,
    messageId?: string
  ): ExcelMetaPayload {
    if (snapshot.columns.length === 0) {
      throw new Error(
        `文件 [${ref.reportName}] 的数据为空，可能的原因有: sheet数据为空或不存在; 表头行超过数据总行数`
      );
    }
    return {
      messageId,
      error: false,
      hasNext: false,
      tableColumns: snapshot.columns,
      tableColumnTypes: speTypesFromColumns(snapshot.columnTypes),
      skipSync: false,
    };
  }

  async queryStructure(
    table: ExcelTableInfo,
    fetchBean: { update?: boolean; forceOverwrite?: boolean },
    messageId?: string
  ): Promise<ExcelMetaPayload> {
    const { ref } = this.refOf(table.id);
    const snapshot = await this.load(ref);
    if (fetchBean.update && !fetchBean.forceOverwrite && this.matchesVersion(table.id, snapshot)) {
      return { messageId, error: false, hasNext: false, skipSync: true };
    }
    return this.metadata(ref, snapshot, messageId);
  }

  private matchesVersion(tableId: string, snapshot: ReferenceSnapshot): boolean {
    const files = this.versionStore.get(tableId);
    const old = files?.[0];
    return (
      Array.isArray(files) &&
      files.length === 1 &&
      old?.acknowledged === true &&
      old.modifyTime === snapshot.updatedAt &&
      old.fileName === snapshot.versionKey
    );
  }

  async isUnchanged(table: ExcelTableInfo): Promise<boolean> {
    const { ref } = this.refOf(table.id);
    try {
      return this.matchesVersion(table.id, await this.load(ref));
    } catch {
      return false;
    }
  }

  async topRows(
    table: ExcelTableInfo,
    messageId?: string,
    limit = 100,
    options?: { includePending?: boolean }
  ): Promise<{ meta: ExcelMetaPayload; rows: (string | null)[][] }> {
    const { ref } = this.refOf(table.id, options);
    const snapshot = await this.load(ref, { mode: 'sample', limit });
    return {
      meta: this.metadata(ref, snapshot, messageId),
      rows: snapshot.rows.map((row) => recordToCells(row, snapshot.columns)),
    };
  }

  async readTable(table: ExcelTableInfo): Promise<TableRows> {
    const { meta, rows } = await this.topRows(table, undefined, Number.MAX_SAFE_INTEGER);
    const head = (meta.tableColumns ?? []).map((name) => ({
      data: name,
      type: 'STRING' as const,
    }));
    return { head: head as TableRows['head'], rows };
  }

  async writeFullData(
    table: ExcelTableInfo,
    header: number | string[],
    writeRow: (row: (string | null)[]) => Promise<void>,
    stage?: (files: UnchangedFile[]) => void
  ): Promise<number> {
    const { ref } = this.refOf(table.id);
    const headerSize = typeof header === 'number' ? header : header.length;
    const snapshot = await this.load(ref, {
      mode: 'stream',
      header,
      writeRow: async (row) => {
        const next = row.slice(0, headerSize);
        while (next.length < headerSize) next.push(null);
        await writeRow(next);
      },
    });
    stageVersion(
      this.versionStore,
      table.id,
      [{ fileName: snapshot.versionKey, modifyTime: snapshot.updatedAt }],
      stage
    );
    return snapshot.rowCount;
  }

  async previewTable(
    table: ExcelTableInfo,
    sampleSize = 50
  ): Promise<Omit<CloudDatasourceTablePreview, 'tableName'>> {
    const { ref } = this.refOf(table.id, { includePending: true });
    const snapshot = await this.load(ref, {
      mode: 'sample',
      limit: sampleSize,
      localPreview: true,
    });
    const meta = this.metadata(ref, snapshot);
    return {
      columns: snapshot.columns,
      columnTypes: meta.tableColumnTypes ?? [],
      rowCount: snapshot.rowCount,
      rows: snapshot.rows.map((row) => recordToCells(row, snapshot.columns)),
      freshness: snapshot.freshness,
    };
  }
}
