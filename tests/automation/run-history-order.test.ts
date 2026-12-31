import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import Database from 'better-sqlite3';
import { afterEach, expect, it, vi } from 'vitest';
import { migrateMainSchema, type DatabaseInstance } from '../../src/main/db/database';
import { createAutomationStore } from '../../src/main/automation/automation-store';
import { AutomationActionRegistry } from '../../src/main/automation/automation-action-registry';
import { AutomationRunner } from '../../src/main/automation/automation-runner';
import type { AutomationRunStatus } from '../../src/shared/automation/types';

const cleanup: Array<() => void> = [];
afterEach(() => {
  while (cleanup.length) cleanup.pop()?.();
});

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'run-order-'));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const open = () => {
    const raw = new Database(join(dir, 'jobs.db'));
    cleanup.push(() => {
      if (raw.open) raw.close();
    });
    migrateMainSchema(raw);
    return { raw, store: createAutomationStore({ raw } as DatabaseInstance) };
  };
  const { raw, store } = open();
  const task = (name: string) =>
    store.create({
      name,
      trigger: { kind: 'manual', timezone: 'UTC' },
      concurrencyPolicy: { overlapPolicy: 'queue_once' },
      actionGraph: {
        version: 1,
        nodes: [{ id: 'node', type: 'test', enabled: true, config: {} }],
        edges: [],
      },
    });
  const a = task('A'),
    b = task('B');
  const add = (status: AutomationRunStatus, at: number, automationId = a.id) =>
    store.createRun({
      automationId,
      status,
      triggerReason: 'manual',
      ...(status === 'queued' ? { queuedAt: at } : { startedAt: at }),
    });
  return { a, b, add, store, raw, open };
}

it('retains the relative order and artifacts of pre-existing v12 rows across reopen and vacuum', () => {
  const { raw, store, a, open } = fixture();
  const insert = raw.prepare(`INSERT INTO automation_runs
    (id,automation_id,status,trigger_reason,started_at,created_at) VALUES (?,? ,?,'manual',?,?)`);
  insert.run('z-old', a.id, 'succeeded', 5000, 5000);
  insert.run('a-new', a.id, 'failed', 3000, 3000);
  const receipt = store.createArtifact({ runId: 'z-old', kind: 'text', title: 'receipt' });
  raw.exec('VACUUM');
  raw.close();
  const history = open().store;
  const latest = history.createRun({
    automationId: a.id,
    status: 'succeeded',
    startedAt: 1000,
    triggerReason: 'timer',
  });
  expect(history.listRuns(a.id).map((r) => [r.id, r.startedAt])).toEqual([
    [latest.id, 1000],
    ['a-new', 3000],
    ['z-old', 5000],
  ]);
  expect(history.listArtifacts('z-old')[0].id).toBe(receipt.id);
});

it('advances a queued request once on start, not on completion or background updates', () => {
  const { store, a, b, add, raw, open } = fixture();
  const pending = add('queued', 8000);
  const artifact = store.createArtifact({ runId: pending.id, kind: 'text', title: 'preserved' });
  const other = add('running', 9000, b.id);
  const started = store.updateRun(pending.id, { status: 'running', startedAt: 1000 })!;
  expect(started.historyOrder).toBeGreaterThan(other.historyOrder!);
  const next = add('queued', 500);
  store.updateRun(pending.id, { status: 'running', startedAt: 1000 });
  store.updateRun(pending.id, { status: 'succeeded', finishedAt: 1100 });
  store.updateRun(pending.id, { error: 'detail' });
  raw.close();
  const reopened = open().store;
  expect(reopened.listRuns(a.id).map((r) => r.id)).toEqual([next.id, pending.id]);
  expect(reopened.listRuns(a.id)[1]).toMatchObject({
    queuedAt: 8000,
    startedAt: 1000,
    historyOrder: started.historyOrder,
  });
  expect(reopened.listArtifacts(pending.id)[0].id).toBe(artifact.id);
});

it('keeps queue_once coalescing and the same UUID through a clock rollback during dispatch', async () => {
  const { store, a } = fixture();
  let tick = 9000;
  const registry = new AutomationActionRegistry();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const execute = vi.fn(async () => {
    await gate;
    return { ok: true };
  });
  registry.register({
    type: 'test',
    title: 'test',
    icon: 'table',
    category: 'data',
    version: 1,
    defaultConfig: {},
    configSchema: { type: 'object', properties: {} },
    execute,
  });
  const runner = new AutomationRunner({ store, registry, now: () => tick, maxConcurrentRuns: 1 });
  const first = runner.run(a, 'manual');
  tick = 7000;
  const queued = await runner.run(store.get(a.id)!, 'manual');
  const merged = await runner.run(store.get(a.id)!, 'manual');
  expect(merged.id).toBe(queued.id);
  expect(store.listRuns(a.id)[0].id).toBe(queued.id);
  const idle = vi.fn();
  const drained = runner.waitForIdle().then(idle);
  await Promise.resolve();
  expect(idle).not.toHaveBeenCalled();
  tick = 6000;
  release();
  const result = await first;
  await drained;
  expect(idle).toHaveBeenCalledOnce();
  await vi.waitFor(() => expect(store.get(a.id)?.lockedRunId).toBeNull());
  expect(execute).toHaveBeenCalledTimes(2);
  expect(store.listRuns(a.id).map((r) => [r.id, r.status])).toEqual([
    [queued.id, 'succeeded'],
    [result.id, 'succeeded'],
  ]);
  expect(result.durationMs).toBe(0);
  expect(result.executionSummary?.steps?.[0].durationMs).toBe(0);
});

it('keeps orphan cancellation distinct from interrupted last execution on restart', () => {
  const { store, a, add, open, raw } = fixture();
  const active = add('running', 5000);
  const pending = add('queued', 4000);
  store.setRuntimeState(a.id, { status: 'running', lockedRunId: active.id });
  raw.close();
  const history = open().store;
  expect(history.recoverInterruptedRuns(2000)).toEqual({
    failedRunningRuns: 1,
    cancelledQueuedRuns: 1,
    releasedAutomations: 1,
  });
  expect(history.listRuns(a.id).map((r) => [r.id, r.status, r.durationMs])).toEqual([
    [pending.id, 'cancelled', 0],
    [active.id, 'failed', 0],
  ]);
  expect(history.get(a.id)).toMatchObject({ lastRunStatus: 'failed', lockedRunId: null });
});

it('filters before offset, including the old failed fallback, without crossing automation IDs', () => {
  const { store, raw, a, b, add } = fixture();
  const errors = Array.from({ length: 21 }, (_, i) => add('failed', 100 - i).id).reverse();
  raw.prepare("UPDATE automation_runs SET status='unknown-old' WHERE id=?").run(errors[10]);
  for (let i = 0; i < 23; i++) {
    add('succeeded', 500);
    add('failed', 500, b.id);
  }
  const pages = [0, 10, 20, 30].map((offset) =>
    store.listRuns(a.id, { status: 'failed', limit: 10, offset })
  );
  expect(pages.map((p) => p.length)).toEqual([10, 10, 1, 0]);
  expect(pages.flat().map((r) => r.id)).toEqual(errors);
  expect(pages.flat().every((r) => r.status === 'failed')).toBe(true);
  expect(store.listRuns(a.id, { limit: 0 })).toEqual([]);
});

it('only combines queued with running on explicit request, before slicing', () => {
  const { store, a, add } = fixture();
  const first = add('queued', 100),
    second = add('running', 100),
    third = add('queued', 100);
  add('cancelled', 200);
  const combined = { status: 'running' as const, includeQueued: true, limit: 2 };
  expect(store.listRuns(a.id, combined).map((r) => r.id)).toEqual([third.id, second.id]);
  expect(store.listRuns(a.id, { ...combined, offset: 2 }).map((r) => r.id)).toEqual([first.id]);
  expect(store.listRuns(a.id, { status: 'running' }).map((r) => r.id)).toEqual([second.id]);
  expect(store.listRuns(a.id, { status: 'queued' }).map((r) => r.id)).toEqual([third.id, first.id]);
});

it('unblocks every idle waiter when the last queued plan is invalidated before dispatch', async () => {
  const { store, a, b } = fixture();
  const registry = new AutomationActionRegistry();
  let release!: () => void;
  const gate = new Promise<void>((done) => {
    release = done;
  });
  const execute = vi.fn(async () => {
    await gate;
    return { ok: true };
  });
  registry.register({
    type: 'test',
    title: 'test',
    icon: 'table',
    category: 'data',
    version: 1,
    defaultConfig: {},
    configSchema: { type: 'object', properties: {} },
    execute,
  });
  const runner = new AutomationRunner({ store, registry, maxConcurrentRuns: 1 });
  const running = runner.run(a, 'manual');
  const queued = await runner.run(b, 'manual');
  expect(queued.status).toBe('queued');
  const idle = vi.fn();
  const waiting = Promise.all([runner.waitForIdle(), runner.waitForIdle()]).then(idle);
  store.update(b.id, {
    actionGraph: {
      ...b.actionGraph,
      nodes: b.actionGraph.nodes.map((n) => ({ ...n, config: { edited: true } })),
    },
  });
  await Promise.resolve();
  expect(idle).not.toHaveBeenCalled();
  release();
  await running;
  await waiting;
  expect(execute).toHaveBeenCalledOnce();
  expect(store.listRuns(b.id)[0]).toMatchObject({ id: queued.id, status: 'cancelled' });
});
