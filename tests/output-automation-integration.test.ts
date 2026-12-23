import { afterEach, describe, expect, it, vi } from 'vitest';
import Database from 'better-sqlite3';
import type { AutomationTrigger } from '../src/shared/automation/types';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrateMainSchema, type DatabaseInstance } from '../src/main/db/database';
import { createAutomationStore } from '../src/main/automation/automation-store';
import { AutomationService } from '../src/main/automation/automation-service';
import { AutomationRunner } from '../src/main/automation/automation-runner';
import { AutomationActionRegistry } from '../src/main/automation/automation-action-registry';
import { automationRunScope } from '../src/main/automation/automation-run-scope';
import {
  createDataPipelineStore,
  type DataPipelineStore,
} from '../src/main/data/data-pipeline-store';

const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup();
  cleanups.length = 0;
});
function fixture(maxConcurrentRuns = 4) {
  const raw = new Database(':memory:');
  cleanups.push(() => {
    raw.close();
  });
  migrateMainSchema(raw);
  const store = createAutomationStore({ raw } as DatabaseInstance);
  const registry = new AutomationActionRegistry();
  const execute = vi.fn(async (_config: Record<string, unknown>) => ({}));
  registry.register({
    type: 'test',
    title: 'test',
    category: 'data',
    icon: 'table',
    version: 1,
    defaultConfig: {},
    configSchema: { type: 'object', properties: {} },
    execute,
  });
  const runner = new AutomationRunner({ store, registry, maxConcurrentRuns });
  const service = new AutomationService({ store, registry, runner });
  const create = (id: string, runOnChange = true) =>
    service.create({
      name: id,
      trigger: { kind: 'manual', timezone: 'UTC' },
      outputBindings: [{ resultTableId: id, runOnChange }],
      actionGraph: {
        version: 1,
        edges: [],
        nodes: [{ id: 'node', type: 'test', enabled: true, config: {} }],
      },
    });
  return { raw, store, service, create, execute };
}
describe('automation overlap scheduling', () => {
  function holdFirstRun(f: ReturnType<typeof fixture>, id: string) {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    f.execute.mockImplementationOnce(async () => {
      await gate;
      return {};
    });
    const running = f.service.runNow(id);
    return async () => {
      release();
      await running;
    };
  }

  it.each(['manual', 'file_change', 'timer'] as const)(
    'runs one pending %s request after the lock clears',
    async (reason) => {
      const f = fixture();
      const { id } = f.create('out');
      f.service.update(id, { concurrencyPolicy: { overlapPolicy: 'queue_once' } });
      const finish = holdFirstRun(f, id);
      const trigger = () =>
        reason === 'manual' ? f.service.runNow(id) : f.service.runTriggered(id, reason);
      const first = await trigger();
      const repeated = await trigger();
      await finish();
      expect(first?.status).toBe('queued');
      expect(repeated?.id).toBe(first?.id);
      await vi.waitFor(() =>
        expect(f.store.listRuns(id)).toContainEqual(
          expect.objectContaining({ id: first!.id, status: 'succeeded', triggerReason: reason })
        )
      );
      expect(f.execute).toHaveBeenCalledTimes(2);
      expect(f.store.listRuns(id)).toHaveLength(2);
    }
  );

  it('coalesces a file event and a manual run while waiting for a global slot', async () => {
    const f = fixture(1);
    const blocker = f.create('blocker');
    const target = f.create('out');
    f.service.update(target.id, {
      concurrencyPolicy: { overlapPolicy: 'queue_once' },
      outputBindings: [{ resultTableId: 'out', runOnChange: true, runOnTrigger: false }],
    });
    const finish = holdFirstRun(f, blocker.id);
    const queued = await f.service.runTriggered(target.id, 'file_change');
    const manual = await f.service.runNow(target.id);
    expect(manual?.id).toBe(queued?.id);
    await finish();
    await vi.waitFor(() =>
      expect(f.store.listRuns(target.id)).toEqual([
        expect.objectContaining({ id: queued!.id, status: 'succeeded' }),
      ])
    );
    expect(f.execute).toHaveBeenCalledTimes(2);
  });

  it.each(['manual', 'file-first', 'click-first', 'revert', 'other-writer', 'project'])(
    'does not redirect a pending click to an edited action (%s)',
    async (edit) => {
      const f = fixture(1);
      const { id, actionGraph } = f.create('out');
      f.service.update(id, { concurrencyPolicy: { overlapPolicy: 'queue_once' } });
      const finish = holdFirstRun(f, f.create('blocker').id);
      if (edit === 'file-first') await f.service.runTriggered(id, 'file_change');
      const queued = await f.service.runNow(id);
      if (edit === 'click-first') await f.service.runTriggered(id, 'file_change');
      expect(queued?.status).toBe('queued');
      const replacement = {
        actionGraph: {
          ...actionGraph,
          nodes: [{ ...actionGraph.nodes[0], config: { target: 'different' } }],
        },
      };
      if (edit === 'other-writer') f.store.update(id, replacement);
      else if (edit === 'project') {
        f.raw.exec(`INSERT INTO projects (id, cwd, path_key, created_at, updated_at)
                    VALUES ('different', '/qa', '/qa', 0, 0)`);
        f.service.update(id, { projectId: 'different' });
      } else f.service.update(id, replacement);
      if (edit === 'revert') f.service.update(id, { actionGraph });
      await finish();
      expect(f.store.listRuns(id)).toEqual([
        expect.objectContaining({
          id: queued!.id,
          status: 'cancelled',
          startedAt: null,
          finishedAt: expect.any(Number),
        }),
      ]);
      expect(f.execute).toHaveBeenCalledOnce();
    }
  );

  it('keeps a new click separate from a cancelled click while still waiting for a slot', async () => {
    const f = fixture(1);
    const { id, actionGraph } = f.create('out');
    f.service.update(id, { concurrencyPolicy: { overlapPolicy: 'queue_once' } });
    const finish = holdFirstRun(f, f.create('blocker').id);
    const stale = await f.service.runNow(id);
    f.service.update(id, {
      actionGraph: {
        ...actionGraph,
        nodes: [{ ...actionGraph.nodes[0], config: { target: 'new' } }],
      },
    });
    const fresh = await f.service.runNow(id);
    expect(fresh?.id).not.toBe(stale?.id);
    f.service.update(id, {
      name: 'rename',
      trigger: { kind: 'daily', times: ['09:00'], timezone: 'UTC' },
    });
    await finish();
    await vi.waitFor(() =>
      expect(f.store.listRuns(id)).toContainEqual(
        expect.objectContaining({ id: fresh!.id, status: 'succeeded' })
      )
    );
    expect(f.store.listRuns(id)).toContainEqual(
      expect.objectContaining({ id: stale!.id, status: 'cancelled' })
    );
    expect(f.execute.mock.calls.map(([config]) => config)).toEqual([{}, { target: 'new' }]);
  });

  it('uses the plan selected at click time when joining an older independent table event', async () => {
    const f = fixture(1);
    const { id, actionGraph } = f.create('out');
    f.service.update(id, { concurrencyPolicy: { overlapPolicy: 'queue_once' } });
    const finish = holdFirstRun(f, f.create('blocker').id);
    await f.service.runForResultTables(['out']);
    f.service.update(id, {
      actionGraph: {
        ...actionGraph,
        nodes: [{ ...actionGraph.nodes[0], config: { target: 'selected' } }],
      },
    });
    await f.service.runNow(id);
    await finish();
    await vi.waitFor(() =>
      expect(f.store.listRuns(id)).toEqual([expect.objectContaining({ status: 'succeeded' })])
    );
    expect(f.execute.mock.calls.map(([config]) => config)).toEqual([{}, { target: 'selected' }]);
  });

  it.each(['skip', 'queue_once'] as const)(
    'advances an overdue recurring timer under %s',
    async (overlapPolicy) => {
      const f = fixture();
      const { id } = f.create('recurring');
      f.service.update(id, {
        trigger: { kind: 'daily', times: ['09:00'], timezone: 'UTC' },
        concurrencyPolicy: { overlapPolicy },
      });
      const finish = holdFirstRun(f, id);
      f.store.setRuntimeState(id, { nextRunAt: 1 });
      await f.service.runDueAutomations();
      await f.service.runDueAutomations();
      await finish();
      expect(f.store.get(id)!.nextRunAt).toBeGreaterThan(Date.now());
      const expectedRuns = overlapPolicy === 'skip' ? 1 : 2;
      await vi.waitFor(() =>
        expect(f.store.listRuns(id).filter((run) => run.status === 'succeeded')).toHaveLength(
          expectedRuns
        )
      );
      expect(f.store.listRuns(id)).toHaveLength(expectedRuns);
      expect(f.execute).toHaveBeenCalledTimes(expectedRuns);
    }
  );

  it('executes the last tick of a one-shot schedule after an overlapping run', async () => {
    const f = fixture();
    const { id } = f.create('once');
    f.service.update(id, {
      trigger: { kind: 'once', runAt: Date.now() - 1000, timezone: 'UTC' },
      concurrencyPolicy: { overlapPolicy: 'queue_once' },
    });
    const finish = holdFirstRun(f, id);
    f.store.setRuntimeState(id, { nextRunAt: 1 });
    await f.service.runDueAutomations();
    await f.service.runDueAutomations();
    await finish();
    await vi.waitFor(() =>
      expect(f.store.listRuns(id).map((run) => run.status)).toEqual(['succeeded', 'succeeded'])
    );
    expect(f.execute).toHaveBeenCalledTimes(2);
    expect(f.store.get(id)).toMatchObject({ enabled: false, nextRunAt: null, lockedRunId: null });
  });

  const timezone = 'UTC';
  const base = Date.UTC(2026, 11, 1, 8);
  const later = base + 3600000;
  const once = (runAt: number) => ({ kind: 'once' as const, timezone, runAt });

  async function pendingTimer(expiring = false) {
    const f = fixture(1);
    const clock = vi.spyOn(Date, 'now').mockReturnValue(base);
    cleanups.push(() => {
      clock.mockRestore();
    });
    const blocker = f.create('blocker');
    const { id, actionGraph } = f.create('scheduled');
    f.service.update(id, {
      trigger: expiring
        ? {
            kind: 'interval',
            every: 1,
            unit: 'minute',
            timezone,
            startAt: base + 30000,
            endAt: base + 90000,
          }
        : once(base + 30000),
      concurrencyPolicy: { overlapPolicy: 'queue_once' },
    });
    const finish = holdFirstRun(f, blocker.id);
    await vi.waitFor(() => expect(f.execute).toHaveBeenCalledOnce());
    clock.mockReturnValue(base + 31000);
    await f.service.runDueAutomations();
    expect(f.store.listRuns(id)[0]?.status).toBe('queued');
    return { ...f, clock, id, finish, actionGraph };
  }

  it.each(['before', 'after'])(
    'executes a moved one-shot exactly once when the slot opens %s the new deadline',
    async (when) => {
      const f = await pendingTimer();
      f.service.update(f.id, { trigger: once(later) });
      if (when === 'before') await f.finish();
      expect(f.store.get(f.id)).toMatchObject({ enabled: true, nextRunAt: later });
      expect(f.execute).toHaveBeenCalledOnce();
      f.clock.mockReturnValue(later + 1);
      await f.service.runDueAutomations();
      if (when === 'after') await f.finish();
      await f.service.runDueAutomations();
      await vi.waitFor(() =>
        expect(
          f.store
            .listRuns(f.id)
            .map((r) => r.status)
            .sort()
        ).toEqual(['cancelled', 'succeeded'])
      );
      expect(f.execute).toHaveBeenCalledTimes(2);
      expect(f.store.get(f.id)).toMatchObject({ enabled: false, nextRunAt: null });
    }
  );

  it.each(['action', 'manual', 'revert', 'rename', 'expired', 'other-writer'])(
    'rechecks a queued timer after %s',
    async (edit) => {
      const f = await pendingTimer(edit === 'expired');
      if (edit === 'action' || edit === 'revert') {
        f.service.update(f.id, {
          actionGraph: {
            ...f.actionGraph,
            nodes: [{ ...f.actionGraph.nodes[0], config: { destination: 'changed' } }],
          },
        });
        if (edit === 'revert') f.service.update(f.id, { actionGraph: f.actionGraph });
      }
      if (edit === 'rename') f.service.update(f.id, { name: 'new name' });
      if (edit === 'manual') f.service.update(f.id, { trigger: { kind: 'manual', timezone } });
      if (edit === 'other-writer') f.store.update(f.id, { trigger: once(later) });
      if (edit === 'expired') f.clock.mockReturnValue(base + 90001);
      await f.finish();
      const valid = edit === 'rename';
      await vi.waitFor(() =>
        expect(f.store.listRuns(f.id)[0]?.status).toBe(valid ? 'succeeded' : 'cancelled')
      );
      expect(f.execute).toHaveBeenCalledTimes(valid ? 2 : 1);
      if (edit === 'other-writer') expect(f.store.get(f.id)?.nextRunAt).toBe(later);
    }
  );

  it('cancels both a pending one-shot and its merged manual click when the target changes', async () => {
    const f = await pendingTimer();
    await f.service.runNow(f.id);
    f.service.update(f.id, {
      actionGraph: {
        ...f.actionGraph,
        nodes: [{ ...f.actionGraph.nodes[0], config: { target: 'different' } }],
      },
    });
    await f.finish();
    expect(f.store.listRuns(f.id)).toEqual([expect.objectContaining({ status: 'cancelled' })]);
    expect(f.execute).toHaveBeenCalledOnce();
    expect(f.store.get(f.id)?.enabled).toBe(true);
  });

  it.each(['manual', 'table'])(
    'preserves an independent %s request merged into a superseded timer',
    async (event) => {
      const f = await pendingTimer();
      if (event === 'manual') await f.service.runNow(f.id);
      else await f.service.runForResultTables(['scheduled']);
      f.service.update(f.id, { trigger: once(later) });
      await f.finish();
      await vi.waitFor(() => expect(f.store.listRuns(f.id)[0]?.status).toBe('succeeded'));
      expect(f.execute).toHaveBeenCalledTimes(2);
      expect(f.store.get(f.id)).toMatchObject({ enabled: true, nextRunAt: later });
    }
  );

  it('repairs stale deadlines without authorizing timers outside their trigger window', async () => {
    const f = fixture();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(base);
    cleanups.push(() => {
      clock.mockRestore();
    });
    const triggers = [
      { kind: 'manual', timezone },
      { kind: 'file_change', timezone, patterns: ['*.csv'], debounceMs: 1000 },
      once(later),
      { kind: 'interval', timezone, unit: 'minute', every: 1, startAt: later },
      { kind: 'daily', timezone, times: ['09:00'], startAt: base - 1000 },
      {
        kind: 'interval',
        timezone,
        unit: 'minute',
        every: 1,
        startAt: base - 90000,
        endAt: base - 1,
      },
    ] satisfies AutomationTrigger[];
    const ids = triggers.map((trigger, i) => {
      const { id } = f.create(String(i));
      f.service.update(id, { trigger });
      f.store.setRuntimeState(id, { nextRunAt: base - 1000 });
      return id;
    });
    await f.service.runDueAutomations();
    expect(f.execute).not.toHaveBeenCalled();
    expect(ids.flatMap((id) => f.store.listRuns(id))).toEqual([]);
    expect(ids.map((id) => f.store.get(id)?.nextRunAt)).toEqual([
      null,
      null,
      later,
      later,
      later,
      null,
    ]);
  });
});

describe('output table automation integration', () => {
  it('pauses legacy generated cloud-table writes while retaining their targets', async () => {
    const f = fixture();
    const directory = mkdtempSync(join(tmpdir(), 'generated-output-migration-'));
    const path = join(directory, 'data.duckdb');
    let data = createDataPipelineStore(path, { metadataDb: { raw: f.raw } as DatabaseInstance });
    cleanups.push(async () => {
      await data.close();
      rmSync(directory, { recursive: true, force: true });
    });
    await data.getDashboard();
    const legacy = f.store.create({
      name: 'Legacy process',
      trigger: { kind: 'daily', times: ['09:00'], timezone: 'UTC' },
      actionGraph: {
        version: 1,
        edges: [],
        nodes: [
          {
            id: 'n',
            type: 'cloud.table.process',
            enabled: true,
            config: {
              pipelineId: 'pipeline',
              output: {
                location: 'cloud',
                targetTableId: 'analysis-table',
                localResultTableId: 'local-output',
              },
            },
          },
        ],
      },
    });
    f.raw.prepare('DELETE FROM data_schema_migrations WHERE version = 10').run();
    await data.close();
    data = createDataPipelineStore(path, { metadataDb: { raw: f.raw } as DatabaseInstance });
    await data.getDashboard();
    const migrated = f.store.get(legacy.id)!;
    expect(migrated.status).toBe('paused');
    expect(migrated.nextRunAt).toBeNull();
    expect(migrated.actionGraph).toEqual(legacy.actionGraph);
    expect(migrated.lastError).toBe('schedule.cloudSync.useOutputAction');
  });

  it('dispatches once per automation for a multi-sink commit and respects disabled/paused links', async () => {
    const f = fixture();
    const active = f.create('a');
    f.service.update(active.id, {
      outputBindings: [
        { resultTableId: 'a', runOnChange: true },
        { resultTableId: 'b', runOnChange: true },
      ],
    });
    const disabled = f.create('a');
    f.service.setEnabled(disabled.id, false);
    const paused = f.create('a');
    f.service.pause(paused.id);
    f.create('unwatched', false);
    await f.service.runForResultTables(['a', 'b', 'a']);
    await vi.waitFor(() => expect(f.store.listRuns(active.id)[0]?.status).toBe('succeeded'));
    expect(f.execute).toHaveBeenCalledTimes(1);
    expect(f.store.listRuns(active.id)[0].triggerReason).toBe('output_change');
    expect(f.store.listRuns(disabled.id)).toEqual([]);
    expect(f.store.listRuns(paused.id)).toEqual([]);
  });
  it('does not enqueue repeated output commits while waiting for a runner slot', async () => {
    const f = fixture(1);
    const blocker = f.create('blocker', false);
    const queued = f.create('queued');
    let release!: () => void;
    f.execute.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve({});
        })
    );
    const running = f.service.runNow(blocker.id);
    await vi.waitFor(() => expect(f.execute).toHaveBeenCalledTimes(1));
    await f.service.runForResultTables(['queued']);
    await f.service.runForResultTables(['queued']);
    expect(f.store.listRuns(queued.id)).toHaveLength(1);
    release();
    await running;
    await vi.waitFor(() => expect(f.store.listRuns(queued.id)[0].status).toBe('succeeded'));
    expect(f.execute).toHaveBeenCalledTimes(2);
  });

  it('queues one independent change during a run and uses the latest saved action config', async () => {
    const f = fixture();
    const a = f.create('out');
    f.service.update(a.id, { concurrencyPolicy: { overlapPolicy: 'queue_once' } });
    let release!: () => void;
    f.execute.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve({});
        })
    );
    const running = f.service.runNow(a.id);
    await vi.waitFor(() => expect(f.execute).toHaveBeenCalledTimes(1));
    await f.service.runForResultTables(['out']);
    await f.service.runForResultTables(['out']);
    expect(f.store.listRuns(a.id)).toHaveLength(2);
    f.service.update(a.id, {
      actionGraph: {
        ...a.actionGraph,
        nodes: [{ ...a.actionGraph.nodes[0], config: { target: 'saved-remote-id' } }],
      },
    });
    release();
    await running;
    await vi.waitFor(() => expect(f.execute).toHaveBeenCalledTimes(2));
    expect(f.execute.mock.calls[1][0]).toEqual({ target: 'saved-remote-id' });
  });

  it('cancels a queued output change when the automation is paused during its active run', async () => {
    const f = fixture();
    const a = f.create('out');
    f.service.update(a.id, { concurrencyPolicy: { overlapPolicy: 'queue_once' } });
    let release!: () => void;
    f.execute.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve({});
        })
    );
    const running = f.service.runNow(a.id);
    await vi.waitFor(() => expect(f.execute).toHaveBeenCalledTimes(1));
    await f.service.runForResultTables(['out']);
    f.service.pause(a.id);
    release();
    await running;
    expect(f.execute).toHaveBeenCalledTimes(1);
    expect(f.store.get(a.id)?.status).toBe('paused');
    expect(f.store.listRuns(a.id).map((run) => run.status)).toContain('cancelled');
  });

  it('preserves a schedule when adding/removing an output association', () => {
    const f = fixture();
    const a = f.create('out');
    const trigger = { kind: 'daily' as const, times: ['09:00'], timezone: 'UTC' };
    f.service.update(a.id, { trigger });
    const before = f.store.get(a.id)!.trigger;
    f.service.update(a.id, { outputBindings: [] });
    expect(f.store.get(a.id)!.trigger).toEqual(before);
    expect(f.store.get(a.id)!.outputBindings).toEqual([]);
  });
  it('does not recursively trigger an ancestor after its original run has finished', async () => {
    const f = fixture();
    const a = f.create('out');
    await automationRunScope.run([a.id, 'downstream'], () => f.service.runForResultTables(['out']));
    expect(f.execute).not.toHaveBeenCalled();
  });
  it('migrates old table and drive actions transactionally, preserving schedules and identities', async () => {
    const f = fixture();
    const folder = mkdtempSync(join(tmpdir(), 'output-auto-'));
    cleanups.push(() => rmSync(folder, { recursive: true, force: true }));
    const path = join(folder, 'data.duckdb');
    let data: DataPipelineStore = createDataPipelineStore(path, {
      metadataDb: { raw: f.raw } as DatabaseInstance,
    });
    cleanups.push(() => data.close());
    await data.getDashboard();
    const onChange = await data.createResultTable({ name: 'Drive output' });
    const scheduled = await data.createResultTable({ name: 'Cloud output' });
    const schedule = { kind: 'weekly', weekdays: [1, 5], times: ['09:00'] };
    f.raw.prepare('UPDATE data_raw_tables SET config_json = ? WHERE id = ?').run(
      JSON.stringify({
        kind: 'result_table',
        cloudAction: {
          type: 'drive_file',
          trigger: 'on_change',
          spaceId: 's',
          projectId: 'p',
          fileId: 'file',
          version: 7,
        },
      }),
      onChange.id
    );
    f.raw.prepare('UPDATE data_raw_tables SET config_json = ? WHERE id = ?').run(
      JSON.stringify({
        kind: 'result_table',
        cloudAction: {
          type: 'cloud_table',
          trigger: 'schedule',
          schedule,
          spaceId: 's',
          projectId: 'p',
          tableId: 'remote',
        },
      }),
      scheduled.id
    );
    f.raw.prepare('UPDATE data_raw_tables SET source_kind = NULL WHERE id = ?').run(onChange.id);
    f.raw.prepare('DELETE FROM data_schema_migrations WHERE version >= 8').run();
    await data.close();
    data = createDataPipelineStore(path, { metadataDb: { raw: f.raw } as DatabaseInstance });
    f.raw.exec(`CREATE TRIGGER fail_legacy_action BEFORE INSERT ON automations
      WHEN NEW.id = 'output-cloud-${scheduled.id}' BEGIN SELECT RAISE(ABORT, 'forced migration failure'); END`);
    await expect(data.getDashboard()).rejects.toThrow('forced migration failure');
    expect(f.store.list().automations).toHaveLength(0);
    expect(
      f.raw.prepare('SELECT 1 FROM data_schema_migrations WHERE version = 8').get()
    ).toBeUndefined();
    expect(
      (
        f.raw.prepare('SELECT config_json FROM data_raw_tables WHERE id = ?').get(onChange.id) as {
          config_json: string;
        }
      ).config_json
    ).toContain('cloudAction');
    data.close();
    f.raw.exec('DROP TRIGGER fail_legacy_action');
    data = createDataPipelineStore(path, { metadataDb: { raw: f.raw } as DatabaseInstance });
    await data.getDashboard();
    const drive = f.store.get(`output-cloud-${onChange.id}`)!;
    const cloud = f.store.get(`output-cloud-${scheduled.id}`)!;
    expect(drive.trigger.kind).toBe('manual');
    expect(drive.outputBindings).toEqual([{ resultTableId: onChange.id, runOnChange: true }]);
    expect(drive.actionGraph.nodes[0].config).toMatchObject({ fileId: 'file', version: 7 });
    expect(cloud.trigger).toMatchObject(schedule);
    expect(cloud.outputBindings).toEqual([{ resultTableId: scheduled.id, runOnChange: false }]);
    expect(cloud.actionGraph.nodes[0].config.tableId).toBe('remote');
    expect(cloud.nextRunAt).toBeNull();
    expect(cloud.status).toBe('paused');
    expect(cloud.lastError).toBe('schedule.cloudSync.legacyTarget');
    expect(() => f.service.resume(cloud.id)).toThrow();
    expect(() => f.service.setEnabled(cloud.id, true)).toThrow();
    expect(f.store.get(cloud.id)?.status).toBe('paused');
    expect((await data.getResultTableRecord(onChange.id))?.cloudAction).toBeNull();
    await data.close();
    data = createDataPipelineStore(path, { metadataDb: { raw: f.raw } as DatabaseInstance });
    await data.getDashboard();
    expect(f.store.list().automations).toHaveLength(2);
  });
});
