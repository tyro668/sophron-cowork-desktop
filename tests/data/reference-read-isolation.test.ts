import { afterEach, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import Database from 'better-sqlite3';
import { createDataPipelineStore } from '../../src/main/data/data-pipeline-store';
import type { DataStoreContext } from '../../src/main/data/store/data-store-context';
import {
  createCloudTableStoreAdapter,
  ReferencedTableSource,
} from '../../src/main/core/cloud-datasource/referenced-source';
import * as XLSX from '../../src/main/utils/xlsx';
import {
  CloudDatasourceService,
  MemoryCloudDatasourceStore,
} from '../../src/main/core/cloud-datasource/service';
import { silentLocalAgentLogger as logger } from '../../src/main/local-agent/logger';
import {
  EXCEL_SYNC_STREAM_OPTIONS,
  ExcelSourceHandlers,
} from '../../src/main/local-agent/handlers/excel-source-handlers';
import {
  createTableContentS3DispatchHandler,
  type TableContentProvider,
} from '../../src/main/local-agent/handlers/table-content-s3-dispatch';
import {
  AgentSyncStatus as Status,
  type SyncStatusRequest,
} from '../../src/main/local-agent/types';
import type { SyncTask } from '../../src/main/local-agent/sync/sync-task';
import { lz4FrameDecode } from '../../src/main/local-agent/lz4';

const cleanup: Array<() => void> = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const close of cleanup.splice(0)) close();
});

async function fixture(excel = false, simulateClockSkew = false) {
  const dir = mkdtempSync(join(tmpdir(), 'reference-read-'));
  const raw = new Database(join(dir, 'meta.sqlite'));
  const data = createDataPipelineStore(join(dir, 'tables.duckdb'), {
    metadataDb: { raw } as never,
  });
  cleanup.push(() => {
    data.close();
    raw.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const path = join(dir, excel ? 'orders.xlsx' : 'orders.csv');
  const ctx = (data as unknown as { ctx: DataStoreContext }).ctx;
  const sheets = (values: string[]) => {
    const wb = XLSX.utils.book_new();
    values.forEach((value, i) =>
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.aoa_to_sheet([
          ['key', 'amount'],
          [String(i + 1).padStart(3, '0'), value],
        ]),
        `M${i + 1}`
      )
    );
    XLSX.writeFile(wb, path);
  };
  if (excel) sheets(['12.75', '7.15']);
  else writeFileSync(path, 'key,amount\n001,12.75\n');
  // A downloaded file can already have a backdated mtime when it is first imported.
  if (simulateClockSkew) utimesSync(path, 2, 2);
  const clock = simulateClockSkew
    ? vi.spyOn(ctx, 'now').mockReturnValue(Date.now() + 5000)
    : undefined;
  const imported = (
    await data.createRawSource(
      excel
        ? {
            sourcePath: path,
            buildMode: 'excel_merge_sheets',
            sheets: ['M1', 'M2'],
            mergeHeaderRows: { M1: 1, M2: 1 },
            fieldStrategy: 'all_text',
            tableName: 'Orders',
          }
        : {
            sourcePath: path,
            buildMode: 'single',
            columnTypeOverrides: [
              { name: 'key', type: 'text' },
              { name: 'amount', type: 'text' },
            ],
          }
    )
  ).tables[0];
  clock?.mockRestore();
  const id = imported.id;
  const source = new ReferencedTableSource(
    'demo',
    [{ reportName: 'sales', kind: 'raw', tableId: id, nameConfirmed: true }],
    createCloudTableStoreAdapter(() => data)
  );
  const table = (await source.getTable('sales'))!;
  const events: string[] = [];
  data.setTableCommitListener((id) => events.push(id));
  const local = async () => ({
    record: await data.getRawTableRecord(id),
    rows: (await data.previewBoundTable('raw', id)).rows,
  });
  const before = await local();
  const pristine = async () => {
    expect(await local()).toEqual(before);
    expect(events).toEqual([]);
    expect(
      await ctx.queryRows(
        "select table_name from duckdb_tables() where starts_with(table_name, 'reference_read_') or starts_with(table_name, 'rawTable_import_') or starts_with(table_name, 'rawTable_cast_')"
      )
    ).toEqual([]);
  };
  return { data, ctx, path, source, table, events, id, local, pristine, sheets };
}

it('reads merged sheet values for the cloud only; the snapshot never replaces the local import', async () => {
  const { source, table, pristine, sheets } = await fixture(true);
  sheets(['41.01', '14.99']);
  const preview = await source.previewTable(table, 1);
  expect(preview.freshness).toBe('source');
  expect(preview.rowCount).toBe(2);
  expect(preview.rows).toHaveLength(1);
  const { tableColumns: cols } = await source.queryMeta(table);
  expect(cols).toEqual(preview.columns);
  const rows: string[][] = [];
  await source.writeFullData(table, cols!, async (row) => {
    rows.push([String(row[cols!.indexOf('key')]), String(row[cols!.indexOf('amount')])]);
  });
  expect(rows).toEqual([
    ['001', '41.01'],
    ['002', '14.99'],
  ]);
  await pristine();
  sheets(['55.00']);
  expect((await source.previewTable(table)).freshness).toBe('fallback');
  await expect(source.queryMeta(table)).rejects.toThrow();
  await pristine();
});

it('serves fresh metadata, counts, rows and skipSync; only explicit refresh updates the shared table', async () => {
  const { source, table, pristine, path, data, id, events, local } = await fixture();
  const write = vi.fn(async () => {});
  await source.writeFullData(table, 2, write);
  expect(await source.isUnchanged(table)).toBe(true);
  writeFileSync(path, 'key,amount,note\n001,41.01,ok\n002,14.99,test\n');
  expect((await source.queryStructure(table, { update: true })).skipSync).toBe(false);
  expect(await source.rowCount(table)).toBe(2);
  const cols = ['key', 'amount', 'note'];
  const rows = [
    ['001', '41.01', 'ok'],
    ['002', '14.99', 'test'],
  ];
  expect((await source.topRows(table, undefined, 1)).rows).toEqual(rows.slice(0, 1));
  expect((await source.readTable(table)).rows).toEqual(rows);
  expect((await source.queryMeta(table)).tableColumns).toEqual(cols);
  expect(await source.isUnchanged(table)).toBe(false);
  await pristine();
  write.mockClear();
  await expect(source.writeFullData(table, ['amount', 'key', 'note'], write)).rejects.toThrow();
  expect(write).not.toHaveBeenCalled();
  expect(await source.isUnchanged(table)).toBe(false);
  await source.writeFullData(table, cols, write);
  expect(write.mock.calls).toEqual(rows.map((row) => [row]));
  expect((await source.queryStructure(table, { update: true })).skipSync).toBe(true);
  expect(
    (await source.queryStructure(table, { update: true, forceOverwrite: true })).skipSync
  ).toBe(false);
  expect(source.versionStore.get(table.id)?.[0]?.fileName).not.toContain(path);
  await pristine();
  await data.updateRawTable({ id, filePath: path });
  expect((await local()).rows.map((row) => row.amount)).toEqual(['41.01', '14.99']);
  expect(events).toEqual([id]);
});

it.each(['missing', 'bad-header'])(
  'labels last import for human preview on %s, fails closed on wire operations',
  async (reason) => {
    const { path, source, table, pristine } = await fixture();
    if (reason === 'missing') unlinkSync(path);
    else writeFileSync(path, 'key,wrong\n001,888\n');
    expect(await source.previewTable(table)).toMatchObject({
      freshness: 'fallback',
      rowCount: 1,
      rows: [['001', '12.75']],
    });
    await expect(source.queryMeta(table)).rejects.toThrow();
    await expect(source.queryStructure(table, { update: true })).rejects.toThrow();
    await expect(source.rowCount(table)).rejects.toThrow();
    await expect(source.topRows(table)).rejects.toThrow();
    const write = vi.fn(async () => {});
    await expect(source.writeFullData(table, 2, write)).rejects.toThrow();
    expect(write).not.toHaveBeenCalled();
    expect(source.versionStore.get(table.id)).toBeUndefined();
    await pristine();
  }
);

it('a source changing during staging cannot emit rows or leave a TEMP table', async () => {
  const { source, table, path, ctx, pristine } = await fixture();
  writeFileSync(path, 'key,amount\n001,41.01\n');
  const run = ctx.runSql.bind(ctx);
  let changed = false;
  vi.spyOn(ctx, 'runSql').mockImplementation(async (sql, args) => {
    await run(sql, args);
    if (!changed && sql.includes('CREATE TEMP TABLE "reference_read_')) {
      changed = true;
      writeFileSync(path, 'key,amount\n001,99.99\n002,5.00\n');
    }
  });
  const write = vi.fn(async () => {});
  await expect(source.writeFullData(table, 2, write)).rejects.toThrow();
  expect(changed).toBe(true);
  expect(write).not.toHaveBeenCalled();
  expect(source.versionStore.get(table.id)).toBeUndefined();
  await pristine();
});

it('pins the full stream across page boundaries, cleans up on sink failure and never remembers a failed read', async () => {
  const { source, table, path, pristine } = await fixture();
  const rows = Array.from({ length: 1002 }, (_, i) => [String(i).padStart(5, '0'), '41.01']);
  writeFileSync(path, 'key,amount\n' + rows.map((row) => row.join(',')).join('\n') + '\n');
  let count = 0;
  await expect(
    source.writeFullData(table, 2, async () => {
      if (++count === 1001) throw new Error('stop sink');
    })
  ).rejects.toThrow('stop sink');
  expect(count).toBe(1001);
  expect(source.versionStore.get(table.id)).toBeUndefined();
  await pristine();
  const received: (string | null)[][] = [];
  await source.writeFullData(table, 2, async (row) => {
    received.push(row);
    if (received.length === 999) writeFileSync(path, 'key,amount\n001,29.00\n');
  });
  expect(received).toEqual(rows);
  expect(await source.isUnchanged(table)).toBe(false);
  expect((await source.topRows(table)).rows).toEqual([['001', '29.00']]);
  await pristine();
});

it('a rename and backdated mtime do not mask a changed file', async () => {
  const { data, source, table, path, id, events, local } = await fixture();
  writeFileSync(path, 'key,amount\n001,41.01\n');
  utimesSync(path, 1, 1);
  await data.updateRawTable({ id, name: 'Renamed' });
  expect((await source.previewTable(table)).rows).toEqual([['001', '41.01']]);
  expect((await local()).rows[0].amount).toBe('12.75');
  expect(events).toEqual([]);
});

async function folderFixture() {
  const { path, data, pristine, ctx } = await fixture();
  const folder = join(dirname(path), 'folder');
  mkdirSync(folder);
  const one = join(folder, 'a.csv'),
    two = join(folder, 'b.csv');
  writeFileSync(one, 'key,amount\n001,12.75\n');
  writeFileSync(two, 'key,amount\n002,7.15\n');
  const { id } = (
    await data.createRawSource({
      sourcePath: folder,
      buildMode: 'folder_merge',
      fieldStrategy: 'all_text',
    })
  ).tables[0];
  const source = new ReferencedTableSource(
    'demo',
    [{ reportName: 'both', kind: 'raw', tableId: id, nameConfirmed: true }],
    createCloudTableStoreAdapter(() => data)
  );
  const table = (await source.getTable('both'))!;
  const local = async () => ({
    record: await data.getRawTableRecord(id),
    rows: (await data.previewBoundTable('raw', id)).rows,
  });
  const before = await local();
  return {
    source,
    table,
    ctx,
    one,
    two,
    check: async () => {
      expect(await local()).toEqual(before);
      await pristine();
    },
  };
}

it('detects changes to a non-newest folder member and removal without publishing a partial batch', async () => {
  const { source, table, one, two, check } = await folderFixture();
  const cols = (await source.queryMeta(table)).tableColumns!;
  const sync = async () => {
    const amounts: string[] = [];
    await source.writeFullData(table, cols, async (row) => {
      amounts.push(String(row[cols.indexOf('amount')]));
    });
    return amounts.sort();
  };
  expect(await sync()).toEqual(['12.75', '7.15']);
  expect(await source.isUnchanged(table)).toBe(true);
  writeFileSync(one, 'key,amount\n001,41.01\n');
  utimesSync(one, 1, 1);
  expect(await source.isUnchanged(table)).toBe(false);
  expect(await sync()).toEqual(['41.01', '7.15']);
  unlinkSync(two);
  expect(await source.isUnchanged(table)).toBe(false);
  expect(await sync()).toEqual(['41.01']);
  await check();
});

it('drops intermediate tables after a late folder import failure', async () => {
  const { source, table, ctx, check } = await folderFixture();
  let created = 0;
  const run = ctx.runSql.bind(ctx);
  vi.spyOn(ctx, 'runSql').mockImplementation(async (sql, args) => {
    await run(sql, args);
    if (sql.includes('CREATE TEMP TABLE "rawTable_import_') && ++created === 2)
      throw new Error('folder stage');
  });
  await expect(source.queryMeta(table)).rejects.toThrow();
  expect(created).toBe(2);
  await check();
});

it('serializes an explicit update behind an active reader, without advancing the version to that update', async () => {
  const { source, table, path, data, id, events, local } = await fixture();
  writeFileSync(path, 'key,amount\n001,41.01\n');
  let enter!: () => void, release!: () => void;
  const started = new Promise<void>((resolve) => {
    enter = resolve;
  });
  const resume = new Promise<void>((resolve) => {
    release = resolve;
  });
  const rows: (string | null)[][] = [];
  const stream = source.writeFullData(table, 2, async (row) => {
    rows.push(row);
    enter();
    await resume;
  });
  await Promise.race([started, stream]);
  writeFileSync(path, 'key,amount\n001,99.99\n');
  const update = data.updateRawTable({ id, filePath: path });
  try {
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(events).toEqual([]);
    expect(source.versionStore.get(table.id)).toBeUndefined();
  } finally {
    release();
    await Promise.all([stream, update]);
  }
  expect(rows).toEqual([['001', '41.01']]);
  expect(events).toEqual([id]);
  expect((await local()).rows[0].amount).toBe('99.99');
  expect(await source.isUnchanged(table)).toBe(false);
});

// Exercise real reference reads, dispatch, CSV/LZ4 and completion, without a socket or cloud.
async function uploadFixture() {
  const { data, path, id, pristine } = await fixture();
  const store = new MemoryCloudDatasourceStore();
  const open = () =>
    new CloudDatasourceService({
      store,
      logger,
      tableStore: createCloudTableStoreAdapter(() => data),
    });
  let service = open();
  const group = await service.addGroup({ sourceName: 'demo' });
  await service.addTableRefs(group, [{ tableId: id, kind: 'raw', reportName: 'sales' }]);
  await service.updateTableRef(group, 'sales', { reportName: 'sales' });
  const source = () => (service as unknown as { sources(): ReferencedTableSource[] }).sources()[0];
  const table = (await source().getTable('sales'))!;
  const providers = new Map<string, TableContentProvider>();
  const register = () =>
    new ExcelSourceHandlers(
      {
        registerTableContentProvider: (name: string, provider: TableContentProvider) =>
          providers.set(name, provider),
      } as never,
      { logger, registry: { get: source, all: () => [source()] } }
    ).registerProvider(source());
  register();
  const reopen = () => {
    service = open();
    register();
  };
  const version = () => store.read().versions.demo?.sales;
  const skip = async () => (await source().queryStructure(table, { update: true })).skipSync;
  let revision = 0;
  const change = (amount: string) => {
    writeFileSync(path, `key,amount\n001,${amount}\n`);
    const t = 1700000000 + ++revision;
    utimesSync(path, t, t);
  };
  type Phase = 'start' | 'part' | 'merge' | 'success';
  async function upload(hook: (phase: Phase) => Promise<void> = async () => {}) {
    const statuses: number[] = [];
    const csv: string[] = [];
    const client = {
      notifySyncStatus: async (request: SyncStatusRequest) => {
        if (request.syncStatus === Status.START_SYNC) await hook('start');
        if (request.syncStatus === Status.UPLOAD_SUCCESS) await hook('success');
        statuses.push(request.syncStatus!);
      },
      fetchNextPartUploadInfo: async () => ({}),
      multiPartUpload: async (_: unknown, __: unknown, bytes: Uint8Array) => {
        await hook('part');
        csv.push(Buffer.from(lz4FrameDecode(bytes)).toString('utf8'));
        return 'etag';
      },
      completePartUpload: async () => hook('merge'),
    };
    let done: Promise<void> | undefined;
    const dispatcher = { submit: (task: SyncTask) => (done = task.run()) };
    const dispatch = createTableContentS3DispatchHandler({
      client: client as never,
      dispatcher: dispatcher as never,
      providers,
      logger,
      streamOptions: EXCEL_SYNC_STREAM_OPTIONS,
    });
    await dispatch({
      event: 'dispatch',
      trace: {},
      messageId: 'reused',
      payload: { sourceName: 'demo', tableName: 'sales', path: 'file', uploadId: 'part' },
    });
    await done;
    return { statuses, csv };
  }
  return {
    upload,
    change,
    store,
    version,
    skip,
    source,
    table,
    reopen,
    pristine,
    remove: () => service.deleteTable(group, 'sales'),
    disconnect: () => service.disconnect(),
  };
}

function pauseUpload(at: string) {
  let release!: () => void;
  let ready!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  const reached = new Promise<void>((resolve) => {
    ready = resolve;
  });
  return {
    release,
    reached,
    hook: async (phase: string) => {
      if (phase === at) {
        ready();
        await wait;
      }
    },
  };
}

it.each(['part', 'merge', 'success'])(
  'keeps the last acknowledged version on %s failure, including after restart, and permits retry',
  async (fault) => {
    const f = await uploadFixture();
    await f.upload();
    const initial = structuredClone(f.version());
    expect(await f.skip()).toBe(true);
    f.change('41.01');
    const failed = await f.upload(async (phase) => {
      if (phase === fault) throw new Error(fault);
    });
    expect(failed.statuses).toEqual([Status.START_SYNC, Status.UPLOAD_FAILED]);
    expect(failed.csv).toEqual(fault === 'part' ? [] : ['001,41.01\r\n']);
    expect(f.version()).toEqual(initial);
    expect(await f.skip()).toBe(false);
    f.reopen();
    expect(await f.skip()).toBe(false);
    expect((await f.upload()).statuses).toEqual([Status.START_SYNC, Status.UPLOAD_SUCCESS]);
    f.reopen();
    expect(await f.skip()).toBe(true);
    expect(f.version()).not.toEqual(initial);
    await f.pristine();
  }
);

it('acknowledges the sent snapshot only after success, not the revision on disk at acknowledgement', async () => {
  const f = await uploadFixture();
  f.change('41.01');
  const pause = pauseUpload('success');
  const sent = f.upload(pause.hook);
  await pause.reached;
  try {
    expect(f.version()).toBeUndefined();
    expect(await f.skip()).toBe(false);
    f.change('14.99');
  } finally {
    pause.release();
  }
  expect((await sent).csv).toEqual(['001,41.01\r\n']);
  expect(f.version()?.[0].acknowledged).toBe(true);
  expect(await f.skip()).toBe(false);
  expect((await f.upload()).csv).toEqual(['001,14.99\r\n']);
  expect(await f.skip()).toBe(true);
  await f.pristine();
});

it.each(['start', 'merge', 'success'])(
  'a delayed %s from the previous attempt cannot overwrite a successful retry',
  async (phase) => {
    const f = await uploadFixture();
    const pause = pauseUpload(phase);
    const older = f.upload(pause.hook);
    await pause.reached;
    try {
      f.change('14.99');
      expect((await f.upload()).csv).toEqual(['001,14.99\r\n']);
      expect(await f.skip()).toBe(true);
    } finally {
      pause.release();
    }
    const result = await older;
    expect(result.statuses).toEqual([
      Status.START_SYNC,
      phase === 'success' ? Status.UPLOAD_SUCCESS : Status.UPLOAD_FAILED,
    ]);
    f.reopen();
    expect(await f.skip()).toBe(true);
    await f.pristine();
  }
);

it.each(['remove', 'disconnect', 'reopen', 'failed retry'])(
  'discards delayed notification after %s',
  async (action) => {
    const f = await uploadFixture();
    const pause = pauseUpload('success');
    const old = f.upload(pause.hook);
    await pause.reached;
    try {
      if (action === 'remove') await f.remove();
      if (action === 'disconnect') f.disconnect();
      if (action === 'reopen') f.reopen();
      if (action === 'failed retry') {
        const retry = await f.upload(async (phase) => {
          if (phase === 'start') throw new Error('start');
        });
        expect(retry.statuses).toEqual([Status.UPLOAD_FAILED]);
      }
    } finally {
      pause.release();
    }
    await old;
    expect(f.version()).toBeUndefined();
    await f.pristine();
  }
);

it('ignores a matching pre-acknowledgement entry until full upload, not a bare row write', async () => {
  const f = await uploadFixture();
  await f.upload();
  const { fileName, modifyTime } = f.version()![0];
  f.store.write({ versions: { demo: { sales: [{ fileName, modifyTime }] } } });
  f.reopen();
  expect(await f.skip()).toBe(false);
  await f.source().writeFullData(f.table, 2, async () => {});
  expect(await f.skip()).toBe(false);
  await f.upload();
  f.reopen();
  expect(await f.skip()).toBe(true);
  await f.pristine();
});

it('does not send a contradictory failure if caching an acknowledged upload throws', async () => {
  const f = await uploadFixture();
  vi.spyOn(f.store, 'write').mockImplementationOnce(() => {
    throw new Error('disk full');
  });
  expect((await f.upload()).statuses).toEqual([Status.START_SYNC, Status.UPLOAD_SUCCESS]);
  expect(await f.skip()).toBe(false);
  await f.pristine();
});

it('distinguishes an unchanged backdated file from a replacement despite clock skew', async () => {
  const { source, table, path, pristine, local } = await fixture(false, true);
  expect((await local()).record?.inputConfig).not.toHaveProperty('importRevision');
  expect((await source.previewTable(table)).freshness).toBe('materialized');
  writeFileSync(path, 'key,amount\n001,41.01\n');
  utimesSync(path, 1, 1);
  expect((await source.readTable(table)).rows).toEqual([['001', '41.01']]);
  await pristine();
});
