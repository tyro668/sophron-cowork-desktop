import { IPC_INPUT_SCHEMAS } from '../../src/shared/contracts/ipc/schemas';
import { afterEach, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { createDataPipelineStore } from '../../src/main/data/data-pipeline-store';
import type { DataStoreContext } from '../../src/main/data/store/data-store-context';
import { jflowTestWorkflow } from '../helpers/jflow-test-workflow';

const cleanup: Array<() => void> = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const close of cleanup.splice(0)) close();
});

async function fixture(sqlite = true) {
  const root = mkdtempSync(join(tmpdir(), 'batch-input-'));
  const left = join(root, 'orders.csv');
  const right = join(root, 'regions.csv');
  writeFileSync(left, 'item,price\na,12\n');
  writeFileSync(right, 'item,area\na,East\n');
  const open = () => {
    const raw = sqlite ? new Database(join(root, 'meta.sqlite')) : null;
    const data = createDataPipelineStore(
      join(root, 'work.duckdb'),
      raw ? { metadataDb: { raw } as never } : {}
    );
    const ctx = (data as unknown as { ctx: DataStoreContext }).ctx;
    return {
      data,
      raw,
      ctx,
      close: () => {
        data.close();
        raw?.close();
      },
    };
  };
  let db = open();
  cleanup.push(() => {
    db.close();
    rmSync(root, { recursive: true, force: true });
  });
  const orders = await db.data.importRawTable({ filePath: left });
  const regions = await db.data.importRawTable({ filePath: right });
  const flow = await db.data.createPipeline({ name: 'batch' });
  const result = await db.data.createResultTable({ name: 'summary' });
  const graph = jflowTestWorkflow(`source orders = @id('local:raw/${orders.id}')
source areas = @id('local:raw/${regions.id}')
orders | lookup areas on [item] get [area]
 | select [item], [price], [area]
 | write @new('summary')`);
  await db.data.savePipelineWorkflow(flow.id, {
    nodes: graph.nodes.map((n) =>
      n.type === 'output'
        ? { ...n, config: { outputResultTableId: result.id, mode: 'replace' } }
        : n
    ),
    edges: graph.edges,
  });
  await db.data.runPipeline(flow.id);
  const events: string[] = [];
  db.data.setTableCommitListener((id) => events.push(id));
  const valid = () => {
    writeFileSync(left, 'item,price\na,41\nb,15\n');
    writeFileSync(right, 'item,area\na,South\nb,Central\n');
  };
  valid();
  return {
    get db() {
      return db;
    },
    orders,
    regions,
    result,
    events,
    flow,
    left,
    right,
    valid,
    restart() {
      db.close();
      db = open();
      db.data.setTableCommitListener((id) => events.push(id));
    },
    run(latest = true, trial = false) {
      return db.data.runPipeline(flow.id, {
        refreshLocalInputs: latest,
        outputMode: trial ? 'temporary' : 'persisted',
      });
    },
    async check(previous: boolean) {
      const a = await db.data.previewRawTable({ id: orders.id });
      const b = await db.data.previewBoundTable('raw', regions.id);
      expect(a.rows.map((r) => Number(r.price))).toEqual(previous ? [12] : [41, 15]);
      expect(b.rows.map((r) => r.area)).toEqual(previous ? ['East'] : ['South', 'Central']);
      for (const table of [orders, regions]) {
        const info = await db.data.getRawTableRecord(table.id);
        expect(info?.rowCount).toBe(previous ? 1 : 2);
        if (previous) expect(info?.updatedAt).toBe(table.updatedAt);
      }
      const pending = await db.ctx.metaQueryRows(
        `SELECT * FROM data_table_commits WHERE state NOT IN ('completed','failed')`
      );
      expect(pending).toHaveLength(0);
      expect(
        await db.ctx.queryRows(
          `SELECT table_name FROM information_schema.tables WHERE starts_with(table_name,'rawTable_update_') OR starts_with(table_name,'table_backup_')`
        )
      ).toHaveLength(0);
    },
  };
}

it.each([true, false])(
  'rolls back late source validation, keeps notifications and metadata atomic (SQLite: %s)',
  async (sqlite) => {
    const t = await fixture(sqlite);
    writeFileSync(t.right, 'item,other\na,x\n');
    await expect(t.run()).rejects.toThrow(/regions/);
    await t.check(true);
    expect((await t.db.data.getRawTableRecord(t.regions.id))?.health?.status).toBe('abnormal');
    expect(t.events).toEqual([]);
    t.restart();
    await t.check(true);
    const [failed, passed] = await t.db.data.listPipelineRuns(t.flow.id);
    expect([failed.status, passed.status]).toEqual(['failed', 'completed']);
    t.valid();
    await t.run(false);
    expect(
      (await t.db.data.exportRawTableCsv({ id: t.result.id, tableKind: 'result' })).csv
    ).toContain('a,12,East');
    await t.run();
    await t.check(false);
    expect(t.events).toEqual([t.orders.id, t.regions.id]);
    expect((await t.db.data.getRawTableRecord(t.regions.id))?.health ?? null).toBeNull();
  }
);

it('keeps an explicit single-table update independent after a failed trial', async () => {
  const t = await fixture();
  rmSync(t.right);
  await expect(t.run(true, true)).rejects.toThrow(/regions/);
  expect(t.events).toEqual([]);
  await t.check(true);
  await t.db.data.updateRawTable({ id: t.orders.id, filePath: t.left });
  expect(t.events).toEqual([t.orders.id]);
  expect((await t.db.data.previewRawTable({ id: t.orders.id })).rows).toHaveLength(2);
  expect((await t.db.data.previewRawTable({ id: t.regions.id })).rows).toHaveLength(1);
});

it.each([true, false])(
  'rolls back a physical swap error on the second table (SQLite: %s)',
  async (sqlite) => {
    const t = await fixture(sqlite);
    const run = t.db.ctx.runSql.bind(t.db.ctx);
    vi.spyOn(t.db.ctx, 'runSql').mockImplementation(async (sql, params) => {
      if (
        sql.startsWith('ALTER TABLE "rawTable_update_') &&
        sql.endsWith(`TO "${t.regions.tableName}"`)
      )
        throw new Error('second swap failed');
      return run(sql, params);
    });
    await expect(t.run()).rejects.toThrow('second swap failed');
    expect(t.events).toEqual([]);
    await t.check(true);
    t.restart();
    await t.check(true);
    await t.run();
    await t.check(false);
  }
);

function failSecondMarker(t: Awaited<ReturnType<typeof fixture>>) {
  t.db.raw!
    .exec(`CREATE TEMP TRIGGER fail_second_marker BEFORE UPDATE OF state ON data_table_commits
    WHEN NEW.state='metadata_committed' AND NEW.raw_table_id='${t.regions.id}'
    BEGIN SELECT RAISE(ABORT, 'second marker failed'); END`);
}

it('holds preview and CSV readers until the SQLite marker failure is compensated', async () => {
  const t = await fixture();
  failSecondMarker(t);
  const commit = t.db.ctx.commitMetadataWrites.bind(t.db.ctx);
  let resume!: () => void;
  const hold = new Promise<void>((r) => {
    resume = r;
  });
  let reach!: () => void;
  const swapped = new Promise<void>((r) => {
    reach = r;
  });
  vi.spyOn(t.db.ctx, 'commitMetadataWrites').mockImplementation(async (writes) => {
    if (writes.some(([, values]) => values.state === 'metadata_committed')) {
      reach();
      await hold;
    }
    return commit(writes);
  });
  const failed = t.run();
  await Promise.race([swapped, failed]);
  const reads = [
    t.db.data.previewBoundTable('raw', t.regions.id),
    t.db.data.exportRawTableCsv({ tableKind: 'raw', id: t.orders.id }),
  ] as const;
  try {
    const first = await Promise.race([
      ...reads,
      new Promise((r) => setTimeout(() => r('still waiting'), 40)),
    ]);
    expect(first).toBe('still waiting');
  } finally {
    resume();
  }
  await expect(failed).rejects.toThrow('second marker failed');
  expect((await reads[0]).rows.map((r) => r.area)).toEqual(['East']);
  expect((await reads[1]).csv).toContain('a,12');
  expect(t.events).toEqual([]);
  await t.check(true);
  t.restart();
  await t.check(true);
});

it('blocks reads after interrupted compensation, then restores every pending input at startup', async () => {
  const t = await fixture();
  failSecondMarker(t);
  const run = t.db.ctx.runSql.bind(t.db.ctx);
  vi.spyOn(t.db.ctx, 'runSql').mockImplementation(async (sql, params) => {
    if (sql.startsWith('ALTER TABLE "table_backup_') && sql.endsWith(`TO "${t.regions.tableName}"`))
      throw new Error('restore interrupted');
    return run(sql, params);
  });
  await expect(t.run()).rejects.toThrow(/restart|重启/i);
  await expect(t.db.data.previewRawTable({ id: t.orders.id })).rejects.toThrow(/restart|重启/i);
  await expect(t.run(false)).rejects.toThrow(/restart|重启/i);
  expect(t.events).toEqual([]);
  expect(
    t.db.raw!.prepare(`SELECT id FROM data_table_commits WHERE state='prepared'`).all()
  ).toHaveLength(2);
  t.restart();
  await t.check(true);
  await t.run();
  await t.check(false);
});

it('finishes interrupted post-commit cleanup on reopen without rolling back either new input', async () => {
  const t = await fixture();
  const drop = t.db.ctx.dropTableIfExists.bind(t.db.ctx);
  vi.spyOn(t.db.ctx, 'dropTableIfExists').mockImplementation(async (table) => {
    if (table.startsWith('table_backup_')) throw new Error('cleanup interrupted');
    return drop(table);
  });
  await t.run();
  expect(t.events).toEqual([t.orders.id, t.regions.id]);
  expect(
    t.db.raw!.prepare(`SELECT id FROM data_table_commits WHERE state='metadata_committed'`).all()
  ).toHaveLength(2);
  t.restart();
  await t.check(false);
});

it('refuses an imported job after a detached reimport invalidates the retained batch', async () => {
  const t = await fixture(true);
  writeFileSync(t.right, 'item,other\na,x\n');
  await expect(t.run()).rejects.toThrow(/regions/);
  await t.run(false);
  await t.db.data.updateRawTable({ id: t.orders.id, config: t.orders.inputConfig });
  t.restart();
  await expect(t.run(false)).rejects.toThrow();
  const result = await t.db.data.exportRawTableCsv({ id: t.result.id, tableKind: 'result' });
  expect(result.csv).toContain('a,12,East');
});

it.each([true, false])(
  'returns the filtered latest run without per-pipeline IPC (sqlite=%s)',
  async (sqlite) => {
    const t = await fixture(sqlite);
    const page = await t.db.data.getDashboard({
      includeLatestRun: true,
      pipelineRunStatus: 'completed',
      includeRawTables: false,
    });
    expect(page.totalPipelines).toBe(1);
    expect(page.pipelines[0]).toMatchObject({
      id: t.flow.id,
      latestRun: { pipelineId: t.flow.id, status: 'completed', seq: 1 },
    });
  }
);

it.each([true, false])(
  'rechecks the captured version under the delete lock (sqlite=%s)',
  async (sqlite) => {
    const t = await fixture(sqlite);
    const [target] = await t.db.data.listDeleteTargets({ scope: 'pipeline', query: '' });
    expect(target.id).toBe(t.flow.id);
    expect(typeof target.updatedAt).toBe('number');
    expect(typeof target.createdAt).toBe('number');
    expect(IPC_INPUT_SCHEMAS['data.deletePipeline'][1].parse(target)).toEqual(target);
    expect(
      await t.db.data.deletePipeline(target.id, { ...target, updatedAt: target.updatedAt - 1 })
    ).toBe(false);
    expect(await t.db.data.deletePipeline(target.id, { ...target, id: 'other' })).toBe(false);
    expect(await t.db.data.deletePipeline(target.id, target)).toBe(true);
    expect(await t.db.data.deletePipeline(target.id, target)).toBe(false);
  }
);

it.each([true, false])(
  'advances table versions after clock rollback and a same-tick rebind (sqlite=%s)',
  async (sqlite) => {
    const t = await fixture(sqlite);
    const { data, ctx } = t.db;
    const before = (await data.getResultTableRecord(t.result.id))!;
    vi.spyOn(ctx, 'now').mockReturnValue(Math.min(t.orders.updatedAt, before.updatedAt) - 100);
    const rebound = await data.updateResultTable({
      id: t.result.id,
      sourceRawTableId: t.orders.id,
    });
    expect(rebound.updatedAt).toBeGreaterThan(before.updatedAt);
    const moved = await data.updateResultTable({ id: t.result.id, sourceRawTableId: t.regions.id });
    expect(moved.updatedAt).toBeGreaterThan(rebound.updatedAt);
    const refreshed = await data.updateRawTable({ id: t.orders.id, config: t.orders.inputConfig });
    expect(refreshed.updatedAt).toBeGreaterThan(t.orders.updatedAt);
    const renamed = await data.updateRawTable({ id: t.orders.id, name: 'updated' });
    expect(renamed.updatedAt).toBeGreaterThan(refreshed.updatedAt);
    await t.run(false);
    expect((await data.getResultTableRecord(t.result.id))!.updatedAt).toBeGreaterThan(
      moved.updatedAt
    );
  }
);
