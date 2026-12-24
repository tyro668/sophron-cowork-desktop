import Database from 'better-sqlite3';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { migrateMainSchema, type DatabaseInstance } from '../../src/main/db/database';
import { AutomationActionRegistry } from '../../src/main/automation/automation-action-registry';
import { AutomationRunner } from '../../src/main/automation/automation-runner';
import { AutomationScheduler } from '../../src/main/automation/automation-scheduler';
import { AutomationService } from '../../src/main/automation/automation-service';
import { createAutomationStore } from '../../src/main/automation/automation-store';
import { registerCloudSyncAction } from '../../src/main/automation/cloud-sync-action';
import type { DataCommandService } from '../../src/main/data/data-command-service';
import type { CloudOutputSyncConfig } from '../../src/shared/automation/cloud-sync';

const watch = vi.hoisted(() => vi.fn());
vi.mock('fs', async (original) => ({ ...(await original<typeof import('fs')>()), watch }));
const cleanup: Array<() => void> = [];
afterEach(() => {
  while (cleanup.length) cleanup.pop()!();
  vi.useRealTimers();
});

function fixture(mode: 'create' | 'replace' | 'append' = 'replace') {
  vi.useFakeTimers();
  const raw = new Database(':memory:');
  cleanup.push(() => raw.close());
  migrateMainSchema(raw);
  const store = createAutomationStore({ raw } as DatabaseInstance);
  const registry = new AutomationActionRegistry();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const sync = vi.fn(
    async (
      _id: string,
      config: CloudOutputSyncConfig,
      _key: string,
      beforeWrite: (version: number) => void
    ) => {
      await gate;
      if (config.fileId) beforeWrite(config.version ?? 1);
      return {
        fileId: config.fileId ?? 'file',
        fileName: 'orders.csv',
        version: (config.version ?? (config.fileId ? 1 : 0)) + 1,
        writeMode: config.writeMode === 'append' ? 'append' : 'replace',
      };
    }
  );
  registerCloudSyncAction(
    registry,
    { syncResultTableToCloud: sync } as unknown as DataCommandService,
    store
  );
  const runner = new AutomationRunner({ store, registry, maxConcurrentRuns: 1 });
  const service = new AutomationService({ store, registry, runner });
  const config = {
    direction: 'output',
    type: 'drive_file',
    spaceId: 'S1',
    projectId: 'P1',
    resultTableId: 'out',
    writeMode: mode,
    ...(mode === 'create' ? {} : { fileId: 'file', ...(mode === 'replace' ? { version: 1 } : {}) }),
  };
  const graph = (edit: Record<string, unknown> = {}) => ({
    version: 1 as const,
    edges: [],
    nodes: [{ id: 'fixed', type: 'cloud.sync', enabled: true, config: { ...config, ...edit } }],
  });
  const { id } = service.create({
    name: 'Orders',
    trigger: {
      kind: 'file_change',
      projectId: 'local',
      timezone: 'UTC',
      patterns: ['**/*.csv'],
      debounceMs: 700,
    },
    tableBindings: [{ kind: 'result', tableId: 'out', runOnChange: true, runOnTrigger: true }],
    concurrencyPolicy: { overlapPolicy: 'queue_once' },
    actionGraph: graph(),
  });
  let write!: () => void;
  watch.mockImplementation((_dir, _opts, listener) => {
    write = () => listener('change', 'orders.csv');
    return { close: vi.fn() };
  });
  const scheduler = new AutomationScheduler(service, { resolveProjectCwd: () => process.cwd() });
  scheduler.start();
  cleanup.push(() => scheduler.stop());
  const edit = (patch: Record<string, unknown>) => {
    service.update(id, { actionGraph: graph(patch) });
    scheduler.reschedule();
  };
  const start = async () => {
    const running = service.runNow(id);
    await vi.advanceTimersByTimeAsync(0);
    expect(sync).toHaveBeenCalledOnce();
    return async () => {
      release();
      await running;
      await vi.advanceTimersByTimeAsync(0);
    };
  };
  return { id, store, service, sync, edit, start, write: () => write(), scheduler };
}

describe('cloud output dispatch identity', () => {
  for (const mode of ['replace', 'create', 'append'] as const) {
    it.each(['manual', 'file', 'debounce', 'next-write', 'table'])(
      `keeps a real ${mode} receipt for a distinct %s request`,
      async (origin) => {
        const f = fixture(mode);
        const finish = await f.start();
        if (origin === 'table') await f.service.runForResultTables(['out']);
        if (origin === 'manual') expect((await f.service.runNow(f.id))?.status).toBe('queued');
        if (origin === 'file' || origin === 'debounce') f.write();
        if (origin === 'file') await vi.advanceTimersByTimeAsync(700);
        await finish();
        if (origin === 'next-write') f.write();
        if (origin === 'debounce') f.scheduler.reschedule();
        await vi.advanceTimersByTimeAsync(700);
        expect(f.sync).toHaveBeenCalledTimes(2);
        expect(f.sync.mock.calls[1][1]).toMatchObject({
          spaceId: 'S1',
          projectId: 'P1',
          fileId: 'file',
          fileName: 'orders.csv',
          writeMode: mode === 'append' ? 'append' : 'replace',
          version: mode === 'create' ? 1 : 2,
        });
        expect(f.service.listRuns(f.id).map((run) => run.status)).toEqual([
          'succeeded',
          'succeeded',
        ]);
        expect(f.service.get(f.id)?.actionGraph.nodes[0].config.version).toBe(
          mode === 'create' ? 2 : 3
        );
      }
    );
  }

  it('does not adopt a different file or repeat an already completed command', async () => {
    const f = fixture();
    f.sync.mockResolvedValueOnce({
      fileId: 'other',
      fileName: 'other.csv',
      version: 9,
      writeMode: 'replace',
    });
    const run = await f.service.runNow(f.id);
    expect(run?.executionSummary?.steps?.[0].output).toContain('ignored its receipt');
    expect(f.sync).toHaveBeenCalledOnce();
    expect(f.service.get(f.id)?.actionGraph.nodes[0].config).toMatchObject({
      fileId: 'file',
      version: 1,
    });
  });

  it('keeps append authorization even when the command reports replace', async () => {
    const f = fixture('append');
    f.sync.mockResolvedValueOnce({
      fileId: 'file',
      fileName: 'orders.csv',
      version: 2,
      writeMode: 'replace',
    });
    await f.service.runNow(f.id);
    expect(f.service.get(f.id)?.actionGraph.nodes[0].config).toMatchObject({
      fileId: 'file',
      version: 2,
      writeMode: 'append',
    });
  });

  it.each([{ spaceId: 'S2' }, { projectId: 'P2' }])(
    'ignores a mismatched receipt: %o',
    async (patch) => {
      const f = fixture();
      f.sync.mockResolvedValueOnce({
        fileId: 'file',
        fileName: 'orders.csv',
        writeMode: 'replace',
        version: 2,
        ...patch,
      });
      expect((await f.service.runNow(f.id))?.status).toBe('failed');
      expect(f.service.get(f.id)?.actionGraph.nodes[0].config).toMatchObject({
        spaceId: 'S1',
        projectId: 'P1',
        fileId: 'file',
        version: 1,
      });
    }
  );

  it.each(['manual', 'table', 'file'])(
    'queues a fresh %s request before the first slot is released',
    async (origin) => {
      const f = fixture();
      const finish = await f.start();
      const previous = await f.service.runNow(f.id);
      f.edit({ spaceId: 'S2' });
      if (origin === 'manual') await f.service.runNow(f.id);
      if (origin === 'table') await f.service.runForResultTables(['out']);
      if (origin === 'file') f.write();
      await vi.advanceTimersByTimeAsync(700);
      expect(f.service.listRuns(f.id)).toContainEqual(
        expect.objectContaining({ id: previous?.id, status: 'cancelled' })
      );
      expect(f.sync).toHaveBeenCalledOnce();
      await finish();
      expect(f.sync.mock.calls.map(([, c]) => c.spaceId)).toEqual(['S1', 'S2']);
      expect(f.service.get(f.id)?.actionGraph.nodes[0].config).toMatchObject({
        spaceId: 'S2',
        version: 2,
      });
    }
  );

  it.each(['manual', 'debounce', 'table'])(
    'rechecks a direct store edit on %s dispatch',
    async (origin) => {
      const f = fixture();
      const finish = await f.start();
      if (origin === 'manual') await f.service.runNow(f.id);
      if (origin === 'debounce') f.write();
      if (origin === 'table') await f.service.runForResultTables(['out']);
      // Bypass both service revalidation and scheduler.reschedule().
      const { actionGraph } = f.store.get(f.id)!;
      actionGraph.nodes[0].config.projectId = 'P2';
      f.store.update(f.id, { actionGraph });
      await finish();
      await vi.advanceTimersByTimeAsync(700);
      expect(f.sync).toHaveBeenCalledOnce();
      expect(f.service.get(f.id)?.actionGraph.nodes[0].config.projectId).toBe('P2');
      if (origin === 'debounce') f.write();
      else await f.service.runNow(f.id);
      await vi.advanceTimersByTimeAsync(700);
      expect(f.sync.mock.calls.map(([, c]) => c.projectId)).toEqual(['P1', 'P2']);
    }
  );

  it('does not let a receipt adopt a new trigger for a waiting file event', async () => {
    const f = fixture();
    const finish = await f.start();
    f.write();
    f.store.update(f.id, { trigger: { kind: 'manual', timezone: 'UTC' } });
    await finish();
    await vi.advanceTimersByTimeAsync(700);
    expect(f.sync).toHaveBeenCalledOnce();
    expect(f.service.get(f.id)?.actionGraph.nodes[0].config.version).toBe(2);
  });

  for (const patch of [
    { projectId: 'P2' },
    { spaceId: 'S2' },
    { fileId: 'other' },
    { version: 9 },
    { writeMode: 'append' },
  ]) {
    it.each(['manual', 'debounce', 'table', 'table-file'])(
      `does not mistake an edit of ${Object.keys(patch)[0]} for a receipt (%s)`,
      async (origin) => {
        const f = fixture();
        const finish = await f.start();
        if (origin === 'manual') await f.service.runNow(f.id);
        if (origin === 'debounce' || origin === 'table-file') f.write();
        if (origin === 'table-file') await vi.advanceTimersByTimeAsync(700);
        if (origin.startsWith('table')) await f.service.runForResultTables(['out']);
        f.edit(patch);
        await finish();
        await vi.advanceTimersByTimeAsync(700);
        expect(f.sync).toHaveBeenCalledOnce();
        if (origin !== 'debounce')
          expect(f.service.listRuns(f.id)).toContainEqual(
            expect.objectContaining({ status: 'cancelled', startedAt: null })
          );
        expect(f.service.get(f.id)?.actionGraph.nodes[0].config).toMatchObject(patch);
        if (origin === 'manual') await f.service.runNow(f.id);
        else if (origin === 'debounce') f.write();
        else await f.service.runForResultTables(['out']);
        await vi.advanceTimersByTimeAsync(700);
        expect(f.sync).toHaveBeenCalledTimes(2);
        expect(f.sync.mock.calls[1][1]).toMatchObject(patch);
        expect(f.service.listRuns(f.id)).toContainEqual(
          expect.objectContaining({ status: 'succeeded' })
        );
      }
    );
  }
});
