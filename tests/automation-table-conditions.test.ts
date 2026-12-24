import { afterEach, describe, expect, it, vi } from 'vitest';
import Database from 'better-sqlite3';
import {
  MAIN_SCHEMA_MIGRATIONS,
  migrateMainSchema,
  type DatabaseInstance,
} from '../src/main/db/database';
import { createAutomationStore } from '../src/main/automation/automation-store';
import { AutomationService } from '../src/main/automation/automation-service';
import { AutomationRunner } from '../src/main/automation/automation-runner';
import {
  AutomationActionRegistry,
  type AutomationRunContext,
} from '../src/main/automation/automation-action-registry';
import { getAutomationTableBindings } from '../src/shared/automation/table-bindings';
import type { AutomationActionNode, AutomationTableBinding } from '../src/shared/automation/types';

const databases: Database.Database[] = [];
afterEach(() => {
  databases.splice(0).forEach((db) => db.close());
});
const binding = (
  tableId: string,
  kind: 'raw' | 'result' = 'result',
  runOnChange = true,
  runOnTrigger = false
): AutomationTableBinding => ({ tableId, kind, runOnChange, runOnTrigger });
const processNode = (id = 'process'): AutomationActionNode => ({
  id,
  type: 'test',
  enabled: true,
  config: {},
});
const sync = (tableId: string, kind: 'raw' | 'result' = 'result'): AutomationActionNode => ({
  id: tableId,
  type: 'cloud.sync',
  enabled: true,
  config:
    kind === 'raw'
      ? {
          direction: 'input',
          rawTableId: tableId,
          spaceId: 's',
          projectId: 'p',
          tableId: 'remote',
          tableKind: 'base',
        }
      : {
          direction: 'output',
          resultTableId: tableId,
          type: 'drive_file',
          writeMode: 'create',
          spaceId: 's',
          projectId: 'p',
        },
});
function fixture(maxConcurrentRuns = 4) {
  const raw = new Database(':memory:');
  databases.push(raw);
  migrateMainSchema(raw);
  const store = createAutomationStore({ raw } as DatabaseInstance);
  const registry = new AutomationActionRegistry();
  const execute = vi.fn(
    async (_config: unknown, _context: AutomationRunContext, node: AutomationActionNode) => ({
      node: node.id,
    })
  );
  for (const type of ['test', 'cloud.sync'])
    registry.register({
      type,
      title: type,
      retrySafe: type === 'test',
      category: 'data',
      icon: 'table',
      version: 1,
      defaultConfig: {},
      configSchema: { type: 'object', properties: {} },
      execute,
    });
  const runner = new AutomationRunner({ store, registry, maxConcurrentRuns });
  const service = new AutomationService({ store, registry, runner });
  const create = (
    nodes: AutomationActionNode[],
    tableBindings: AutomationTableBinding[],
    linear = false
  ) =>
    service.create({
      name: 'Test',
      trigger: { kind: 'daily', times: ['09:00'], timezone: 'UTC' },
      tableBindings,
      concurrencyPolicy: { overlapPolicy: 'queue_once' },
      actionGraph: {
        version: 1,
        nodes,
        edges: linear
          ? nodes
              .slice(1)
              .map((n, i) => ({ id: String(i), sourceNodeId: nodes[i].id, targetNodeId: n.id }))
          : [],
      },
    });
  const calls = () => execute.mock.calls.map((c) => c[2].id);
  const done = async (id: string) =>
    vi.waitFor(() => expect(store.listRuns(id)[0]?.finishedAt).toBeTypeOf('number'));
  return { raw, store, service, runner, create, execute, calls, done };
}

describe('independent table association conditions', () => {
  it('does not publish another table even when that table also allows its own updates', async () => {
    const f = fixture();
    const a = f.create(
      [sync('A'), sync('B'), sync('C')],
      [binding('A'), binding('B'), binding('C', 'result', false)]
    );
    await f.service.runForResultTables(['A']);
    await f.done(a.id);
    expect(f.calls()).toEqual(['A']);
    expect(f.store.listRuns(a.id)[0].executionSummary).toMatchObject({
      executedNodeIds: ['A'],
      skippedNodeIds: ['B', 'C'],
    });
  });
  it('skips descendants of an excluded refresh and records an empty run as cancelled', async () => {
    const f = fixture();
    const a = f.create(
      [sync('raw', 'raw'), processNode(), sync('out')],
      [binding('raw', 'raw'), binding('out', 'result', false, true)],
      true
    );
    const run = await f.service.runTriggered(a.id, 'timer');
    expect(f.calls()).toEqual([]);
    expect(run?.status).toBe('cancelled');
    expect(run?.executionSummary?.skippedNodeIds).toEqual(['raw', 'process', 'out']);
  });
  it('uses the committed raw input without re-downloading, then publishes an actually committed result once', async () => {
    const f = fixture();
    const a = f.create(
      [sync('raw', 'raw'), processNode(), sync('out'), sync('unrelated')],
      [binding('raw', 'raw'), binding('out'), binding('unrelated')],
      true
    );
    f.execute.mockImplementation(async (_c, _ctx, node) => {
      if (node.id === 'process') await f.service.runForResultTables(['out']);
      return { node: node.id };
    });
    await f.service.runForRawTables(['raw']);
    await f.done(a.id);
    expect(f.calls()).toEqual(['process', 'out']);
    expect(f.store.listRuns(a.id)).toHaveLength(1);
  });
  it('supports local raw-table subscriptions without any cloud action', async () => {
    const f = fixture();
    const a = f.create([processNode()], [binding('excel', 'raw')]);
    await f.service.runForRawTables(['excel']);
    await f.done(a.id);
    expect(f.calls()).toEqual(['process']);
  });
  it('does not inherit schedules for a binding without a sync node', async () => {
    const f = fixture();
    const a = f.create([processNode()], [binding('excel', 'raw')]);
    await f.service.runTriggered(a.id, 'timer');
    expect(f.calls()).toEqual([]);
    await f.service.runNow(a.id);
    expect(f.calls()).toEqual(['process']);
  });
  it('merges distinct queued table events and uses the latest conditions', async () => {
    const f = fixture(1);
    const blocker = f.create([processNode('block')], []);
    const target = f.create([sync('A'), sync('B')], [binding('A'), binding('B')]);
    let release!: () => void;
    f.execute.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ node: 'block' });
        })
    );
    const running = f.service.runNow(blocker.id);
    await vi.waitFor(() => expect(f.calls()).toEqual(['block']));
    await f.service.runForResultTables(['A']);
    await f.service.runForResultTables(['B']);
    expect(f.store.listRuns(target.id)).toHaveLength(1);
    release();
    await running;
    await f.done(target.id);
    expect(f.calls()).toEqual(['block', 'A', 'B']);
    expect(f.store.listRuns(target.id)[0].executionSummary?.tables.map((t) => t.tableId)).toEqual([
      'A',
      'B',
    ]);
  });
  it('honors a condition disabled while the event is queued', async () => {
    const f = fixture(1);
    const blocker = f.create([processNode('block')], []);
    const target = f.create([sync('A')], [binding('A')]);
    let release!: () => void;
    f.execute.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ node: 'block' });
        })
    );
    const running = f.service.runNow(blocker.id);
    await vi.waitFor(() => expect(f.calls()).toEqual(['block']));
    await f.service.runForResultTables(['A']);
    f.service.setTablePolicy({ kind: 'result', tableId: 'A' }, { runOnChange: false });
    release();
    await running;
    await f.done(target.id);
    expect(f.calls()).toEqual(['block']);
    expect(f.store.listRuns(target.id)[0].status).toBe('cancelled');
  });
  it('persists canonical conditions, and explicit unlink cannot resurrect legacy flags', () => {
    const f = fixture();
    const node = sync('A');
    node.config.runOnTrigger = true;
    const a = f.service.create({
      name: 'Legacy',
      trigger: { kind: 'manual', timezone: 'UTC' },
      outputBindings: [{ resultTableId: 'A', runOnChange: true }],
      actionGraph: { version: 1, nodes: [node], edges: [] },
    });
    expect(getAutomationTableBindings(a)[0].runOnChange).toBe(true);
    f.service.setTablePolicy(
      { kind: 'result', tableId: 'A' },
      { runOnChange: false, runOnTrigger: false }
    );
    expect(getAutomationTableBindings(f.store.get(a.id)!)).toEqual([binding('A', 'result', false)]);
    f.service.update(a.id, { tableBindings: [] });
    expect(getAutomationTableBindings(f.store.get(a.id)!)).toEqual([]);
  });
  it('retains old metadata during the new schema migrations and does not rerun them', () => {
    const f = fixture();
    const a = f.create([processNode()], []);
    f.raw.exec(
      'ALTER TABLE automations DROP COLUMN table_bindings_json; ALTER TABLE automation_runs DROP COLUMN execution_summary_json; ALTER TABLE automation_runs DROP COLUMN script_repairs_json; DROP TABLE automation_table_policies; DELETE FROM app_schema_migrations WHERE version >= 5'
    );
    migrateMainSchema(f.raw);
    migrateMainSchema(f.raw);
    expect(f.store.get(a.id)?.name).toBe('Test');
    expect(f.store.get(a.id)?.tableBindings).toEqual([]);
    expect(
      f.raw.prepare('SELECT count(*) AS n FROM app_schema_migrations WHERE version >= 5').get()
    ).toEqual({ n: MAIN_SCHEMA_MIGRATIONS.filter((migration) => migration.version >= 5).length });
  });
  it('validates canonical bindings before persisting a partial update', () => {
    const f = fixture();
    const a = f.create([processNode()], []);
    expect(() => f.service.update(a.id, { tableBindings: [binding('A'), binding('A')] })).toThrow();
    expect(f.store.get(a.id)?.tableBindings).toEqual([]);
  });
});

describe('shared table automation policy', () => {
  it.each(['raw', 'result'] as const)(
    'applies one %s policy to all linked automations at execution time',
    async (kind) => {
      const f = fixture();
      const a = f.create([processNode('one')], [binding('shared', kind)]);
      const b = f.create([processNode('two')], [binding('shared', kind, false, true)]);
      const other = f.create([processNode('other')], [binding('other', kind)]);
      const table = { kind, tableId: 'shared' };
      expect(f.store.get(b.id)?.tableBindings).toEqual([binding('shared', kind)]);
      f.service.setTablePolicy(table, { runOnChange: false, runOnTrigger: true });
      for (const id of [a.id, b.id]) {
        expect(f.store.get(id)?.tableBindings).toEqual([binding('shared', kind, false, true)]);
        await f.service.runTriggered(id, 'timer');
      }
      expect(f.calls()).toEqual(['one', 'two']);
      f.execute.mockClear();
      const notify = () =>
        kind === 'raw'
          ? f.service.runForRawTables(['shared'])
          : f.service.runForResultTables(['shared']);
      await notify();
      expect(f.calls()).toEqual([]);
      f.service.setTablePolicy(table, { runOnChange: true });
      await notify();
      await Promise.all([f.done(a.id), f.done(b.id)]);
      expect(f.calls().sort()).toEqual(['one', 'two']);
      expect(f.store.get(other.id)?.tableBindings).toEqual([binding('other', kind)]);
    }
  );

  it.each(['raw', 'result'] as const)(
    'saves a %s policy without links and retains it across unlinking and relinking',
    (kind) => {
      const f = fixture();
      const table = { kind, tableId: 'shared' };
      const policy = { runOnChange: true, runOnTrigger: false };
      f.service.setTablePolicy(table, policy);
      const a = f.create([processNode()], [binding('shared', kind, false, true)]);
      expect(f.store.get(a.id)?.tableBindings).toEqual([{ ...table, ...policy }]);
      f.service.update(a.id, { tableBindings: [] });
      f.store.delete(a.id);
      const reopened = createAutomationStore({ raw: f.raw } as DatabaseInstance);
      expect(reopened.getTablePolicy(table)).toEqual(policy);
      const b = f.create([processNode()], [binding('shared', kind, false, true)]);
      expect(reopened.get(b.id)?.tableBindings).toEqual([{ ...table, ...policy }]);
    }
  );

  it('migrates intact policies past truncated legacy rows without erasing or trusting them', () => {
    const f = fixture();
    const damaged = f.create([sync('X')], [binding('X')]);
    const fallback = f.create([sync('X')], []);
    f.create([sync('G')], [binding('G', 'result', false, true)]);
    f.raw.prepare("UPDATE automations SET table_bindings_json='{' WHERE id=?").run(damaged.id);
    f.raw
      .prepare(
        "UPDATE automations SET table_bindings_json=NULL,output_bindings_json='[null]' WHERE id=?"
      )
      .run(fallback.id);
    f.raw.exec(
      'DROP TABLE automation_table_policies; DELETE FROM app_schema_migrations WHERE version = 7'
    );
    migrateMainSchema(f.raw);
    expect(f.raw.prepare('SELECT * FROM automation_table_policies').all()).toEqual([
      { table_id: 'G', table_kind: 'result', run_on_change: 0, run_on_trigger: 1 },
    ]);
    expect(f.store.get(damaged.id)?.invalidMetadata).toEqual(['tableBindings']);
    expect(f.store.get(fallback.id)?.invalidMetadata).toEqual(['outputBindings']);
  });

  it('migrates conflicting legacy links to one conservative policy only once', () => {
    const f = fixture();
    f.create([processNode()], [binding('shared')]);
    f.create([processNode()], [binding('shared', 'result', false, true)]);
    f.raw.exec(
      'DROP TABLE automation_table_policies; DELETE FROM app_schema_migrations WHERE version = 7'
    );
    migrateMainSchema(f.raw);
    expect(f.service.getTablePolicy({ kind: 'result', tableId: 'shared' })).toEqual({
      runOnChange: false,
      runOnTrigger: false,
    });
    f.service.setTablePolicy({ kind: 'result', tableId: 'shared' }, { runOnChange: true });
    migrateMainSchema(f.raw);
    expect(f.service.getTablePolicy({ kind: 'result', tableId: 'shared' }).runOnChange).toBe(true);
  });
});

describe('replacing a table automation association', () => {
  it.each(['raw', 'result'] as const)(
    'replaces the %s link and its sync action while preserving other links and the shared policy',
    (kind) => {
      const f = fixture();
      const old = f.create(
        [processNode('before'), sync('shared', kind), processNode('after')],
        [binding('shared', kind), binding('other', kind)],
        true
      );
      const next = f.create([processNode('new')], []);
      const third = f.create([processNode('third')], [binding('shared', kind)]);
      f.service.replaceTableAssociation({ kind, tableId: 'shared' }, old.id, next.id);
      expect(f.store.get(old.id)?.tableBindings).toEqual([binding('other', kind)]);
      expect(f.store.get(old.id)?.actionGraph.nodes.map((n) => n.id)).toEqual(['before', 'after']);
      expect(f.store.get(old.id)?.actionGraph.edges).toEqual([
        expect.objectContaining({ sourceNodeId: 'before', targetNodeId: 'after' }),
      ]);
      expect(f.store.get(next.id)?.tableBindings).toEqual([binding('shared', kind)]);
      expect(f.store.get(third.id)?.tableBindings).toEqual([binding('shared', kind)]);
      expect(f.service.getTablePolicy({ kind, tableId: 'shared' })).toEqual({
        runOnChange: true,
        runOnTrigger: false,
      });
    }
  );
  it('rolls back the old association when the new association cannot be saved', () => {
    const f = fixture();
    const old = f.create([sync('shared')], [binding('shared')]);
    const next = f.create([processNode()], []);
    f.raw.exec(
      `CREATE TRIGGER reject_new_link BEFORE UPDATE ON automations WHEN NEW.id = '${next.id}' BEGIN SELECT RAISE(ABORT, 'test failure'); END`
    );
    expect(() =>
      f.service.replaceTableAssociation({ kind: 'result', tableId: 'shared' }, old.id, next.id)
    ).toThrow('test failure');
    expect(f.store.get(old.id)?.tableBindings).toEqual([binding('shared')]);
    expect(f.store.get(old.id)?.actionGraph.nodes.map((n) => n.id)).toEqual(['shared']);
    expect(f.store.get(next.id)?.tableBindings).toEqual([]);
  });
  it('rejects an already linked replacement without changing either association', () => {
    const f = fixture();
    const old = f.create([processNode()], [binding('shared')]);
    const next = f.create([processNode()], [binding('shared')]);
    expect(() =>
      f.service.replaceTableAssociation({ kind: 'result', tableId: 'shared' }, old.id, next.id)
    ).toThrow('already linked');
    expect(f.store.get(old.id)?.tableBindings).toHaveLength(1);
    expect(f.store.get(next.id)?.tableBindings).toHaveLength(1);
  });
});

describe('script repair persistence', () => {
  it('isolates concurrent repairs by run and node, retaining terminal results on restart', () => {
    const f = fixture();
    const automation = f.create([processNode('a'), processNode('b')], []);
    const createRun = () =>
      f.store.createRun({
        automationId: automation.id,
        triggerReason: 'manual',
        status: 'running',
      });
    const first = createRun();
    const second = createRun();
    const pending = { status: 'pending', packageId: 'package' } as const;
    const ready = { status: 'ready', version: 4, rows: 9, packageId: 'package' } as const;
    f.store.setRunScriptRepair(first.id, 'a', pending);
    f.store.setRunScriptRepair(first.id, 'b', pending);
    f.store.setRunScriptRepair(second.id, 'a', pending);
    f.store.updateRun(first.id, { status: 'failed', finishedAt: 10, error: 'original failure' });
    f.store.setRunScriptRepair(first.id, 'a', ready);
    f.store.recoverInterruptedRuns();
    const runs = f.store.listRuns(automation.id);
    expect(runs.find((run) => run.id === first.id)).toMatchObject({
      error: 'original failure',
      scriptRepairs: { a: ready, b: { ...pending, status: 'stopped' } },
    });
    expect(runs.find((run) => run.id === second.id)?.scriptRepairs).toEqual({
      a: { ...pending, status: 'stopped' },
    });
  });
});

describe('action failure isolation', () => {
  it('does not convert failed continue steps to cancellations or clear lastError', async () => {
    const f = fixture();
    const node = {
      ...processNode(),
      failurePolicy: { onFailure: 'continue' as const, emitErrorArtifact: false },
    };
    const a = f.create([node], []);
    f.execute.mockRejectedValueOnce(new Error('data unavailable'));
    expect(await f.service.runNow(a.id)).toMatchObject({
      status: 'failed',
      error: 'data unavailable',
      executionSummary: { skippedNodeIds: [], steps: [{ status: 'failed' }] },
    });
    expect(f.service.get(a.id)).toMatchObject({
      lastError: 'data unavailable',
      lastRunStatus: 'failed',
      lockedRunId: null,
    });
  });
  it('blocks only dependent steps including transitive edges and input references', async () => {
    const f = fixture();
    const a = f.create(
      [
        {
          ...processNode('a'),
          failurePolicy: { onFailure: 'skip_downstream', emitErrorArtifact: false },
        },
        processNode('child'),
        processNode('grandchild'),
        processNode('independent'),
        {
          ...processNode('consumer'),
          inputBindings: { ref: { kind: 'node_output', nodeId: 'a', outputKey: 'id' } },
        },
        processNode('consumerChild'),
      ],
      []
    );
    f.service.update(a.id, {
      actionGraph: {
        ...a.actionGraph,
        edges: [
          { id: 'one', sourceNodeId: 'a', targetNodeId: 'child' },
          { id: 'two', sourceNodeId: 'child', targetNodeId: 'grandchild' },
          { id: 'three', sourceNodeId: 'consumer', targetNodeId: 'consumerChild' },
        ],
      },
    });
    f.execute.mockRejectedValueOnce(new Error('unavailable'));
    const run = await f.service.runNow(a.id);
    expect(f.calls()).toEqual(['a', 'independent']);
    expect(run?.status).toBe('failed');
    expect(run?.executionSummary?.skippedNodeIds.slice().sort()).toEqual([
      'child',
      'consumer',
      'consumerChild',
      'grandchild',
    ]);
  });
});

describe('opt-in action retries', () => {
  const retry = { enabled: true, maxAttempts: 2, backoffMs: 20 };
  it('retries the failed safe action once, not its predecessors', async () => {
    const f = fixture();
    const job = f.create([processNode('first'), processNode('second')], [], true);
    f.service.update(job.id, { failurePolicy: { retry } });
    f.execute
      .mockResolvedValueOnce({ node: 'first' })
      .mockRejectedValueOnce(new Error('temporary'));
    expect((await f.service.runNow(job.id))?.status).toBe('succeeded');
    expect(f.calls()).toEqual(['first', 'second', 'second']);
    f.execute.mockRejectedValue(new Error('persistent'));
    expect((await f.service.runNow(job.id))?.status).toBe('failed');
    expect(f.calls().slice(3)).toEqual(['first', 'first']);
  });
  it('waits for the configured backoff and never retries after emitting an artifact', async () => {
    const f = fixture();
    const job = f.create([processNode()], []);
    f.execute
      .mockRejectedValueOnce(new Error('temporary'))
      .mockImplementationOnce(async (_, ctx) => {
        ctx.emitArtifact({ kind: 'text', title: 'partial' });
        throw new Error('after emit');
      });
    f.service.update(job.id, { failurePolicy: { retry: { ...retry, maxAttempts: 3 } } });
    vi.useFakeTimers();
    try {
      const running = f.service.runNow(job.id);
      await vi.advanceTimersByTimeAsync(19);
      expect(f.calls()).toEqual(['process']);
      await vi.advanceTimersByTimeAsync(1);
      expect(f.calls()).toEqual(['process', 'process']);
      await vi.runAllTimersAsync();
      expect(await running).toMatchObject({
        status: 'failed',
        artifactCount: 1,
        error: 'after emit',
      });
      expect(f.calls()).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });
  it('refuses unsafe or malformed retries before persisting or executing them', async () => {
    const f = fixture();
    const write = sync('publish');
    write.config.retrySafe = true;
    const job = f.create([write], []);
    expect(() => f.service.update(job.id, { failurePolicy: { retry } })).toThrow('E_UNSAFE_RETRY');
    expect(f.service.get(job.id)?.failurePolicy.retry.enabled).toBe(false);
    expect(() =>
      f.service.create({
        name: 'copy',
        trigger: job.trigger,
        actionGraph: job.actionGraph,
        failurePolicy: { retry },
      })
    ).toThrow('E_UNSAFE_RETRY');
    const safe = f.create([processNode()], []);
    expect(() =>
      f.service.update(safe.id, { failurePolicy: { retry: { ...retry, maxAttempts: 100 } } })
    ).toThrow('E_INVALID_RETRY');
    f.service.update(safe.id, { failurePolicy: { retry } });
    expect(() => f.service.update(safe.id, { actionGraph: job.actionGraph })).toThrow(
      'E_UNSAFE_RETRY'
    );
    f.service.pause(job.id);
    f.store.update(job.id, { failurePolicy: { retry } });
    expect(() => f.service.resume(job.id)).toThrow('E_UNSAFE_RETRY');
    expect(f.service.get(job.id)?.status).toBe('paused');
    expect(await f.service.runNow(job.id)).toMatchObject({
      status: 'failed',
      error: expect.stringContaining('E_UNSAFE_RETRY'),
    });
    expect(f.calls()).toEqual([]);
  });
});

describe('automation result options', () => {
  it('writes a single terminal error artifact only when requested', async () => {
    const f = fixture();
    const job = f.create(
      [{ ...processNode(), failurePolicy: { onFailure: 'stop', emitErrorArtifact: true } }],
      []
    );
    f.service.update(job.id, {
      failurePolicy: { retry: { enabled: true, maxAttempts: 2, backoffMs: 0 } },
    });
    f.execute.mockRejectedValueOnce(new Error('first')).mockRejectedValueOnce(new Error('final'));
    const run = await f.service.runNow(job.id);
    expect(run).toMatchObject({ status: 'failed', artifactCount: 1 });
    expect(f.service.listArtifacts(run!.id)).toEqual([
      expect.objectContaining({ sourceNodeId: 'process', kind: 'text', summary: 'final' }),
    ]);
  });
  it('rejects unimplemented delivery on save or reactivation, before running legacy writes', async () => {
    const f = fixture();
    const job = f.create([processNode()], []);
    const delivery = {
      enabled: true,
      channels: [],
      artifactPolicy: 'summary' as const,
      failureMessage: { includeRunLog: false, includeArtifacts: false },
    };
    expect(() =>
      f.service.create({
        name: 'copy',
        trigger: job.trigger,
        actionGraph: job.actionGraph,
        delivery,
      })
    ).toThrow('E_DELIVERY_UNAVAILABLE');
    expect(() => f.service.update(job.id, { delivery })).toThrow('E_DELIVERY_UNAVAILABLE');
    expect(f.service.get(job.id)?.delivery).toEqual(job.delivery);
    f.store.update(job.id, { delivery });
    expect(() => f.service.resume(job.id)).toThrow('E_DELIVERY_UNAVAILABLE');
    expect(await f.service.runNow(job.id)).toMatchObject({
      status: 'failed',
      deliveryStatus: 'failed',
      error: expect.stringContaining('E_DELIVERY_UNAVAILABLE'),
    });
    expect(f.calls()).toEqual([]);
    f.service.update(job.id, { delivery: null });
    expect((await f.service.runNow(job.id))?.status).toBe('succeeded');
  });
});

describe('action input bindings', () => {
  it('runs the source first even without edges and binds actual values without rewriting saved arguments', async () => {
    const f = fixture();
    const job = f.create(
      [
        {
          ...processNode('consumer'),
          inputBindings: {
            from: { kind: 'node_output', nodeId: 'source', outputKey: 'node' },
            job: { kind: 'automation_context', key: 'automationId' },
            count: { kind: 'literal', value: 0 },
          },
        },
        processNode('source'),
      ],
      []
    );
    expect((await f.service.runNow(job.id))?.status).toBe('succeeded');
    expect(f.calls()).toEqual(['source', 'consumer']);
    expect(f.execute.mock.calls[1][0]).toEqual({ from: 'source', job: job.id, count: 0 });
    expect(f.service.get(job.id)?.actionGraph.nodes[0].config).toEqual({});
  });
  it('rejects unknown context fields, cycles and overrides; missing output cannot run the consumer', async () => {
    const f = fixture();
    expect(() =>
      f.create(
        [
          {
            ...processNode(),
            inputBindings: { a: { kind: 'automation_context', key: 'unknown' } },
          },
        ],
        []
      )
    ).toThrow('E_INVALID_INPUT_BINDING');
    expect(() =>
      f.create(
        [
          {
            ...processNode(),
            inputBindings: { a: { kind: 'node_output', nodeId: 'process', outputKey: 'node' } },
          },
        ],
        []
      )
    ).toThrow('E_AUTOMATION_CYCLE');
    expect(() =>
      f.create(
        [
          {
            ...processNode(),
            config: { key: 'locked' },
            inputBindings: { key: { kind: 'literal', value: 'override' } },
          },
        ],
        []
      )
    ).toThrow('E_UNSUPPORTED_INPUT_BINDING');
    const job = f.create(
      [
        processNode('a'),
        {
          ...processNode('b'),
          inputBindings: { x: { kind: 'node_output', nodeId: 'a', outputKey: 'missing' } },
        },
      ],
      []
    );
    expect(await f.service.runNow(job.id)).toMatchObject({
      status: 'failed',
      error: expect.stringContaining('E_MISSING_ACTION_OUTPUT'),
    });
    expect(f.calls()).toEqual(['a']);
  });
});

describe('action graph preflight', () => {
  it('lets the list switch stop a corrupt job without rewriting it or bypassing validation on edits', () => {
    const f = fixture();
    const job = f.create([processNode()], []);
    const broken = JSON.stringify({ ...job.actionGraph, edges: null });
    f.raw.prepare('UPDATE automations SET action_graph_json = ? WHERE id = ?').run(broken, job.id);
    expect(() => f.service.update(job.id, { enabled: false, name: 'edit' })).toThrow(
      'E_AUTOMATION_INVALID_GRAPH'
    );
    expect(f.service.update(job.id, { enabled: false })).toMatchObject({
      enabled: false,
      status: 'disabled',
      nextRunAt: null,
      name: job.name,
    });
    expect(() => f.service.update(job.id, { enabled: true })).toThrow('E_AUTOMATION_INVALID_GRAPH');
    expect(() => f.service.resume(job.id)).toThrow('E_AUTOMATION_INVALID_GRAPH');
    expect(
      f.raw
        .prepare('SELECT enabled, next_run_at, action_graph_json FROM automations WHERE id = ?')
        .get(job.id)
    ).toEqual({ enabled: 0, next_run_at: null, action_graph_json: broken });
    expect(f.calls()).toEqual([]);
  });
  const edge = (sourceNodeId: string, targetNodeId: string) => ({
    id: `${sourceNodeId}-${targetNodeId}`,
    sourceNodeId,
    targetNodeId,
  });
  it.each([
    ['invalid JSON', '{'],
    ['missing edges', JSON.stringify({ version: 1, nodes: [processNode('A')] })],
    ...[null, {}, 'A -> B', [null]].map((edges) => [
      `edges ${JSON.stringify(edges)}`,
      JSON.stringify({ version: 1, nodes: [processNode('A')], edges }),
    ]),
    ...[null, [null], [processNode('A'), null], [{ ...processNode('A'), config: null }]].map(
      (nodes) => [
        `nodes ${JSON.stringify(nodes)}`,
        JSON.stringify({ version: 1, nodes, edges: [] }),
      ]
    ),
  ])(
    'quarantines %s without blocking healthy jobs or losing the stored payload',
    async (_, json) => {
      const f = fixture();
      const good = f.create([processNode('healthy')], []);
      const job = f.create([processNode('fixed')], []);
      f.raw.prepare('UPDATE automations SET action_graph_json = ? WHERE id = ?').run(json, job.id);
      expect(f.service.list({ status: 'all' }).automations).toHaveLength(2);
      const placeholder = f.service.get(job.id)!.actionGraph;
      expect(placeholder).toEqual({ version: 1, invalid: true, nodes: [], edges: [] });
      expect(() => f.service.update(job.id, { actionGraph: placeholder })).toThrow(
        'E_AUTOMATION_INVALID_GRAPH'
      );
      expect(() => f.service.setEnabled(job.id, true)).toThrow('E_AUTOMATION_INVALID_GRAPH');
      f.store.update(job.id, { name: 'renamed' });
      for (const reason of ['manual', 'timer'] as const) {
        const run = await (reason === 'manual'
          ? f.service.runNow(job.id)
          : f.service.runTriggered(job.id, reason));
        expect(run).toMatchObject({
          status: 'failed',
          error: expect.stringContaining('E_AUTOMATION_INVALID_GRAPH'),
          executionSummary: { executedNodeIds: [], steps: [] },
        });
      }
      expect(f.calls()).toEqual([]);
      expect(
        f.raw.prepare('SELECT action_graph_json FROM automations WHERE id = ?').get(job.id)
      ).toEqual({ action_graph_json: json });
      await f.service.runNow(good.id);
      f.service.update(job.id, { actionGraph: job.actionGraph });
      await f.service.runNow(job.id);
      expect(f.calls()).toEqual(['healthy', 'fixed']);
    }
  );
  it.each([
    { name: 'cycle', edges: [edge('A', 'B'), edge('B', 'A')], code: 'E_AUTOMATION_CYCLE' },
    { name: 'self-loop', edges: [edge('A', 'A')], code: 'E_AUTOMATION_CYCLE' },
    { name: 'missing source', edges: [edge('X', 'A')], code: 'E_AUTOMATION_DANGLING_EDGE' },
    { name: 'missing target', edges: [edge('A', 'X')], code: 'E_AUTOMATION_DANGLING_EDGE' },
    { name: 'duplicate ID', extra: processNode('A'), code: 'E_AUTOMATION_DUPLICATE_NODE' },
    { name: 'empty ID', extra: processNode(''), code: 'E_AUTOMATION_INVALID_NODE' },
    {
      name: 'unknown action',
      extra: { ...processNode('C'), type: 'missing' },
      code: 'not registered',
    },
  ])(
    'rejects $name before saving or running even an independent action',
    async ({ edges, extra, code }) => {
      const f = fixture();
      const job = f.create([processNode('first'), processNode('A'), processNode('B')], []);
      const actionGraph = {
        ...job.actionGraph,
        nodes: extra ? [...job.actionGraph.nodes, extra] : job.actionGraph.nodes,
        edges: edges ?? [],
      };
      expect(() =>
        f.service.create({ name: 'invalid', trigger: job.trigger, actionGraph })
      ).toThrow(code);
      expect(() => f.service.update(job.id, { actionGraph })).toThrow(code);
      expect(f.service.get(job.id)?.actionGraph).toEqual(job.actionGraph);

      // Bypass the service to simulate a bad graph already stored by an older release.
      f.store.update(job.id, { actionGraph });
      expect(() => f.service.resume(job.id)).toThrow(code);
      const run = await f.service.runNow(job.id);
      expect(run).toMatchObject({
        status: 'failed',
        error: expect.stringContaining(code),
        artifactCount: 0,
        executionSummary: { executedNodeIds: [], steps: [] },
      });
      expect(f.calls()).toEqual([]);
      expect(f.service.get(job.id)?.lockedRunId).toBeNull();
      f.service.update(job.id, { actionGraph: job.actionGraph });
      expect((await f.service.runNow(job.id))?.status).toBe('succeeded');
      expect(f.calls()).toEqual(['first', 'A', 'B']);
    }
  );
});

describe('saved automation metadata quarantine', () => {
  const malformed = 'E_AUTOMATION_INVALID_METADATA';
  it.each([
    ['trigger_json', '{'],
    ['trigger_json', 'null'],
    ['trigger_json', '{"kind":"once","timezone":"UTC"}'],
    ['trigger_json', '{"kind":"cron","expression":"bad cron","timezone":"UTC"}'],
    ['trigger_json', '{"kind":"daily","times":["09:00"],"timezone":"Not/AZone"}'],
    ['trigger_json', '{"kind":"weekly","weekdays":[null],"times":["09:00"],"timezone":"UTC"}'],
    ['table_bindings_json', '{'],
    ['table_bindings_json', 'null'],
    ['table_bindings_json', '[null]'],
    ['table_bindings_json', '{}'],
    [
      'table_bindings_json',
      '[{"kind":"result","tableId":"X","runOnChange":true,"runOnTrigger":"false"}]',
    ],
    ['output_bindings_json', '[null]'],
    ['failure_policy_json', 'null'],
    ['failure_policy_json', '{"retry":null}'],
    ['concurrency_json', 'null'],
    ['concurrency_json', '{"overlapPolicy":"unknown"}'],
    ['delivery_json', '{'],
  ])('isolates %s = %s before scheduling, binding, or starting work', async (column, text) => {
    const f = fixture();
    const bad = f.create(
      [sync('X')],
      [binding('X', 'result', true, column !== 'table_bindings_json')]
    );
    const good = f.create([processNode('healthy')], []);
    const listener = f.create([sync('G')], [binding('G')]);
    const now = Date.now();
    f.raw
      .prepare(`UPDATE automations SET ${column} = ?, next_run_at = ? WHERE id = ?`)
      .run(text, now - 2, bad.id);
    f.store.setRuntimeState(good.id, { nextRunAt: now - 1 });
    expect(f.service.list({ status: 'all' }).automations).toHaveLength(3);
    await f.service.runDueAutomations();
    await f.done(good.id);
    await f.service.runForResultTables(['X', 'G']);
    await f.done(listener.id);
    expect(f.service.get(bad.id)).toMatchObject({
      nextRunAt: null,
      lastError: expect.stringContaining(malformed),
    });
    expect(f.store.listRunnable(now + 301000).map((row) => row.id)).not.toContain(bad.id);
    expect(await f.service.runTriggered(bad.id, 'file_change')).toBeNull();
    await expect(f.service.runNow(bad.id)).rejects.toThrow(malformed);
    expect(f.store.listRuns(bad.id)).toEqual([]);
    expect(() => f.service.update(bad.id, { name: 'replace' })).toThrow(malformed);
    expect(() => f.service.update(bad.id, { actionGraph: bad.actionGraph })).toThrow(malformed);
    expect(f.service.update(bad.id, { enabled: false })).toMatchObject({
      enabled: false,
      nextRunAt: null,
    });
    expect(() => f.service.resume(bad.id)).toThrow(malformed);
    expect(() => f.service.update(bad.id, { enabled: true })).toThrow(malformed);
    expect(
      f.raw.prepare(`SELECT ${column} FROM automations WHERE id = ?`).pluck().get(bad.id)
    ).toBe(text);
    expect(f.calls()).toEqual(['healthy', 'G']);
  });

  it('only restores dispatch after explicit repair of all damaged fields', async () => {
    const f = fixture();
    const job = f.create([processNode()], []);
    f.raw
      .prepare(
        "UPDATE automations SET table_bindings_json='null', failure_policy_json='{}' WHERE id = ?"
      )
      .run(job.id);
    expect(f.service.setEnabled(job.id, false)?.enabled).toBe(false);
    expect(() =>
      f.service.update(job.id, { tableBindings: [], failurePolicy: { disableOnFailure: false } })
    ).toThrow(malformed);
    const repaired = f.service.update(job.id, {
      tableBindings: [],
      failurePolicy: job.failurePolicy,
      enabled: true,
    });
    expect(repaired?.invalidMetadata).toBeUndefined();
    expect(repaired?.nextRunAt).toBeTypeOf('number');
    expect((await f.service.runNow(job.id))?.status).toBe('succeeded');
    expect(f.calls()).toEqual(['process']);
  });

  it('preserves SQL NULL legacy bindings and absent delivery without relaxing a trigger opt-out', async () => {
    const f = fixture();
    const job = f.create([sync('legacy')], []);
    const output = [{ resultTableId: 'legacy', runOnChange: true, runOnTrigger: false }];
    f.raw
      .prepare(
        'UPDATE automations SET table_bindings_json=NULL, delivery_json=NULL, output_bindings_json=? WHERE id=?'
      )
      .run(JSON.stringify(output), job.id);
    expect(f.service.get(job.id)?.invalidMetadata).toBeUndefined();
    expect((await f.service.runTriggered(job.id, 'timer'))?.status).toBe('cancelled');
    expect(f.calls()).toEqual([]);
    await f.service.runForResultTables(['legacy']);
    await vi.waitFor(() => expect(f.calls()).toEqual(['legacy']));
  });

  it('cancels a queued entry corrupted after enqueue and continues with its healthy neighbor', async () => {
    const f = fixture(1);
    const blocker = f.create([processNode('block')], []);
    const target = f.create([processNode('bad')], []);
    const good = f.create([processNode('good')], []);
    let release!: () => void;
    f.execute.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ node: 'block' });
        })
    );
    const running = f.service.runNow(blocker.id);
    await vi.waitFor(() => expect(f.calls()).toEqual(['block']));
    expect((await f.service.runNow(target.id))?.status).toBe('queued');
    expect((await f.service.runTriggered(good.id, 'timer'))?.status).toBe('queued');
    f.raw.prepare("UPDATE automations SET concurrency_json='null' WHERE id = ?").run(target.id);
    release();
    await running;
    await f.done(good.id);
    expect(f.store.listRuns(target.id)[0].status).toBe('cancelled');
    expect(f.calls()).toEqual(['block', 'good']);
  });

  it('does not schedule a damaged record when recovering an interrupted run', () => {
    const f = fixture();
    const job = f.create([processNode()], []);
    const run = f.store.createRun({
      automationId: job.id,
      triggerReason: 'timer',
      status: 'running',
    });
    f.raw
      .prepare("UPDATE automations SET locked_run_id=?, trigger_json='{' WHERE id=?")
      .run(run.id, job.id);
    expect(f.store.recoverInterruptedRuns().releasedAutomations).toBe(1);
    expect(f.store.get(job.id)).toMatchObject({
      nextRunAt: null,
      lockedRunId: null,
      invalidMetadata: ['trigger'],
    });
  });
});
