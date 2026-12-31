import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AutomationScheduler,
  matchesAnyPattern,
} from '../src/main/automation/automation-scheduler';
import type { AutomationService } from '../src/main/automation/automation-service';

const watch = vi.hoisted(() => vi.fn());
vi.mock('fs', async (original) => ({ ...(await original<typeof import('fs')>()), watch }));

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('automation scheduler recovery', () => {
  it('uses the persisted nextRunAt after a new scheduler starts', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1000);
    const record = {
      id: 'a',
      enabled: true,
      status: 'enabled',
      trigger: { kind: 'daily' },
      nextRunAt: 2000,
    };
    const service = {
      list: () => ({ automations: [record], groupCounts: {} }),
      runDueAutomations: vi.fn(async () => {
        record.nextRunAt = 10000;
      }),
    };
    const first = new AutomationScheduler(service as unknown as AutomationService);
    first.start();
    first.stop();
    const restored = new AutomationScheduler(service as unknown as AutomationService);
    restored.start();
    await vi.advanceTimersByTimeAsync(1000);
    expect(service.runDueAutomations).toHaveBeenCalledTimes(1);
    restored.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not create a second timer when rescheduled during a scan', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1000);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const record = {
      id: 'a',
      enabled: true,
      status: 'enabled',
      trigger: { kind: 'daily' },
      nextRunAt: 1000,
    };
    const service = {
      list: () => ({ automations: [record], groupCounts: {} }),
      runDueAutomations: vi.fn(async () => {
        await gate;
        record.nextRunAt = 10000;
      }),
    };
    const scheduler = new AutomationScheduler(service as unknown as AutomationService);
    scheduler.start();
    await vi.advanceTimersByTimeAsync(0);
    scheduler.reschedule();
    scheduler.reschedule();
    expect(vi.getTimerCount()).toBe(0);
    release();
    await Promise.resolve();
    await Promise.resolve();
    expect(vi.getTimerCount()).toBe(1);
    record.enabled = false;
    scheduler.reschedule();
    await vi.advanceTimersByTimeAsync(9000);
    expect(service.runDueAutomations).toHaveBeenCalledTimes(1);
    scheduler.stop();
  });

  it('backs off and retries a failed scan instead of spinning or dropping the timer', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1000);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const record = {
      id: 'a',
      enabled: true,
      status: 'enabled',
      trigger: { kind: 'daily' },
      nextRunAt: 1000,
    };
    const run = vi
      .fn()
      .mockRejectedValueOnce(new Error('temporary failure'))
      .mockImplementation(async () => {
        record.nextRunAt = 10000;
      });
    const scheduler = new AutomationScheduler({
      list: () => ({ automations: [record], groupCounts: {} }),
      runDueAutomations: run,
    } as unknown as AutomationService);
    scheduler.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(run).toHaveBeenCalledTimes(2);
    scheduler.stop();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('file trigger globstar', () => {
  it.each([
    ['**/*.csv', 'a.csv', true],
    ['**/*.csv', 'logs/2026/a.csv', true],
    ['**/*.csv', 'logs/a.txt', false],
    ['logs/**/*.csv', 'logs/a.csv', true],
    ['logs/**/*.csv', 'logs\\2026\\a.csv', true],
    ['logs/**/*.csv', 'other/a.csv', false],
    ['*.csv', 'logs/a.csv', false],
  ] as const)('matches %s against %s', (pattern, path, expected) => {
    expect(matchesAnyPattern(path, [pattern])).toBe(expected);
  });
});

it('drains a pending import before the run queue and ignores buffered callbacks after stop', async () => {
  vi.useFakeTimers();
  let fire!: () => void;
  watch.mockImplementation((_dir, cb) => {
    fire = () => cb('change', 'input.csv');
    return { on: vi.fn(), close: vi.fn() };
  });
  const imports: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((done) => {
    release = done;
  });
  const scheduler = new AutomationScheduler(
    {
      list: () => ({ automations: [] }),
      waitForIdle: async () => {
        imports.push('drained');
      },
    } as unknown as AutomationService,
    {
      resolveRawTableWatchTargets: async () => [
        { rawTableId: 'a', sourcePath: '/data/input.csv', kind: 'file' },
      ],
      reimportRawTable: async () => {
        imports.push('started');
        await gate;
        imports.push('committed');
      },
    }
  );
  scheduler.start();
  await vi.advanceTimersByTimeAsync(0);
  fire();
  await vi.advanceTimersByTimeAsync(2000);
  const stopped = scheduler.stopAndDrain();
  fire();
  await vi.advanceTimersByTimeAsync(60000);
  expect(imports).toEqual(['started']);
  release();
  await stopped;
  expect(imports).toEqual(['started', 'committed', 'drained']);
  expect(vi.getTimerCount()).toBe(0);
});

it('does not reopen a pending watcher sync after stopping', async () => {
  const calls: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((done) => {
    release = done;
  });
  const scheduler = new AutomationScheduler(
    {
      list: () => ({ automations: [] }),
      waitForIdle: async () => {
        calls.push('drained');
      },
    } as unknown as AutomationService,
    {
      resolveRawTableWatchTargets: async () => {
        calls.push('lookup');
        await gate;
        return [];
      },
    }
  );
  scheduler.start();
  scheduler.refreshTableWatchers();
  const stopped = scheduler.stopAndDrain();
  release();
  await stopped;
  expect(calls).toEqual(['lookup', 'drained']);
});
