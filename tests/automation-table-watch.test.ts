import { afterEach, describe, expect, it, vi } from 'vitest';
import { AutomationScheduler } from '../src/main/automation/automation-scheduler';
import type { AutomationService } from '../src/main/automation/automation-service';
const fs = vi.hoisted(() => ({ watch: vi.fn() }));
vi.mock('fs', async (original) => ({
  ...(await original<typeof import('fs')>()),
  watch: fs.watch,
}));
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('local table watcher', () => {
  it('registers a non-cloud source, debounces source changes, and stops cleanly', async () => {
    vi.useFakeTimers();
    let change!: (event: string, file: string) => void;
    const close = vi.fn();
    const watcher = { close, on: vi.fn() };
    fs.watch.mockImplementation((_path, callback) => {
      change = callback;
      return watcher;
    });
    const resolve = vi.fn(async () => [
      { rawTableId: 'excel', sourcePath: '/tmp/sales.csv', kind: 'file' as const },
    ]);
    const reimport = vi.fn(async () => {});
    const record = {
      id: 'a',
      enabled: true,
      status: 'enabled',
      nextRunAt: null,
      trigger: { kind: 'manual' },
      tableBindings: [{ kind: 'raw', tableId: 'excel', runOnChange: true, runOnTrigger: false }],
      actionGraph: { nodes: [], edges: [] },
    };
    const scheduler = new AutomationScheduler(
      { list: () => ({ automations: [record] }) } as unknown as AutomationService,
      { resolveRawTableWatchTargets: resolve, reimportRawTable: reimport }
    );
    try {
      scheduler.start();
      await Promise.resolve();
      expect(resolve).toHaveBeenCalledWith(['excel']);
      expect(fs.watch).toHaveBeenCalledWith('/tmp', expect.any(Function));
      change('change', 'other.csv');
      await vi.advanceTimersByTimeAsync(2000);
      expect(reimport).not.toHaveBeenCalled();
      change('rename', 'sales.csv');
      change('change', 'sales.csv');
      await vi.advanceTimersByTimeAsync(2000);
      expect(reimport).toHaveBeenCalledExactlyOnceWith('excel');
      record.tableBindings[0].runOnChange = false;
      resolve.mockResolvedValue([]);
      scheduler.reschedule();
      await Promise.resolve();
      expect(close).toHaveBeenCalledOnce();
    } finally {
      scheduler.stop();
    }
    expect(vi.getTimerCount()).toBe(0);
  });
  it('does not install a watcher after stop while source resolution is pending', async () => {
    let resolve!: (
      targets: Array<{ rawTableId: string; sourcePath: string; kind: 'file' }>
    ) => void;
    const scheduler = new AutomationScheduler(
      { list: () => ({ automations: [] }) } as unknown as AutomationService,
      {
        resolveRawTableWatchTargets: () =>
          new Promise((r) => {
            resolve = r;
          }),
      }
    );
    scheduler.start();
    scheduler.stop();
    resolve([{ rawTableId: 'a', sourcePath: '/tmp/a.csv', kind: 'file' }]);
    await Promise.resolve();
    expect(fs.watch).not.toHaveBeenCalled();
  });
});

describe('workspace file dispatch during debounce', () => {
  it.each(['rename', 'action', 'revert', 'project', 'condition', 'other-writer'])(
    'ties the waiting event to the watched plan: %s',
    async (edit) => {
      vi.useFakeTimers();
      const saves: Array<() => void> = [];
      fs.watch.mockImplementation((_path, _options, listener) => {
        saves.push(() => listener('change', 'orders.csv'));
        return { close: vi.fn() };
      });
      const graph = (target: string) => ({
        nodes: [{ id: 'same', enabled: true, type: 'test', config: { target } }],
        edges: [],
      });
      let record = {
        id: 'a',
        name: 'original',
        enabled: true,
        status: 'enabled',
        nextRunAt: null,
        trigger: { kind: 'file_change', projectId: 'p1', patterns: ['**/*.csv'], debounceMs: 850 },
        tableBindings: [{ kind: 'result', tableId: 'out', runOnChange: true, runOnTrigger: false }],
        actionGraph: graph('old'),
      };
      const runTriggered = vi.fn();
      const scheduler = new AutomationScheduler(
        {
          list: () => ({ automations: [record] }),
          get: () => record,
          runTriggered,
        } as unknown as AutomationService,
        { resolveProjectCwd: () => process.cwd() }
      );
      try {
        scheduler.start();
        saves[0]();
        await vi.advanceTimersByTimeAsync(20);
        if (edit === 'rename') record = { ...record, name: 'display only' };
        else if (edit === 'project')
          record = { ...record, trigger: { ...record.trigger, projectId: 'p2' } };
        else if (edit === 'condition') record = { ...record, tableBindings: [] };
        else record = { ...record, actionGraph: graph('new') };
        if (edit !== 'other-writer') scheduler.reschedule();
        if (edit === 'revert') {
          record = { ...record, actionGraph: graph('old') };
          scheduler.reschedule();
        }
        await vi.advanceTimersByTimeAsync(830);
        if (edit === 'rename') {
          expect(runTriggered).toHaveBeenCalledExactlyOnceWith('a', 'file_change');
          expect(saves).toHaveLength(1);
          return;
        }
        expect(runTriggered).not.toHaveBeenCalled();
        // Late callbacks from the old handle cannot re-arm a retired timer.
        saves[0]();
        await vi.advanceTimersByTimeAsync(850);
        expect(runTriggered).not.toHaveBeenCalled();
        saves.at(-1)!();
        await vi.advanceTimersByTimeAsync(850);
        expect(runTriggered).toHaveBeenCalledExactlyOnceWith('a', 'file_change');
      } finally {
        scheduler.stop();
        expect(vi.getTimerCount()).toBe(0);
      }
    }
  );
});
