// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import Database from 'better-sqlite3';
import i18n from './i18n-test';
import { SettingsSchedule } from '../../src/renderer/components/settings/SettingsSchedule';
import { migrateMainSchema, type DatabaseInstance } from '../../src/main/db/database';
import { createAutomationStore } from '../../src/main/automation/automation-store';
import type { AutomationRun, AutomationRunQuery } from '../../src/shared/automation/types';

vi.mock('../../src/renderer/components/settings/schedule/types', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('../../src/renderer/components/settings/schedule/types')
  >()),
  isElectron: true,
}));
vi.mock('../../src/renderer/utils/toast', () => ({ showToast: vi.fn() }));
vi.mock('../../src/renderer/components/ConfirmDialog', () => ({
  useConfirmDialog: () => ({ confirm: vi.fn(() => false) }),
}));
vi.mock('../../src/renderer/features/data/api/data-pipeline-resources', () => ({
  loadDataPipelineResources: async () => ({ pipelines: [], rawTables: [], resultTables: [] }),
}));
const dbs: Database.Database[] = [];
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  dbs.splice(0).forEach((db) => db.close());
});
function fixture() {
  const raw = new Database(':memory:');
  dbs.push(raw);
  migrateMainSchema(raw);
  const store = createAutomationStore({ raw } as DatabaseInstance);
  const task = (name: string) =>
    store.create({
      name,
      trigger: { kind: 'manual', timezone: 'UTC' },
      actionGraph: { version: 1, nodes: [], edges: [] },
    }).id;
  const add = (automationId: string, status: AutomationRun['status'], at: number) =>
    store.createRun({
      automationId,
      triggerReason: 'manual',
      status,
      ...(status === 'queued' ? { queuedAt: at } : { startedAt: at }),
    });
  const listRuns = vi.fn(async (id: string, query: AutomationRunQuery) =>
    store.listRuns(id, query)
  );
  const runNow = vi.fn();
  const show = () => {
    vi.stubGlobal('electronAPI', {
      automation: {
        list: async () => store.list(),
        listRuns,
        runNow,
        groups: { list: async () => [] },
        listActionDefinitions: async () => [],
      },
    });
    render(<SettingsSchedule isActive />);
    fireEvent.click(screen.getByRole('button', { name: String(i18n.t('automationUI.logs')) }));
  };
  return { task, add, listRuns, runNow, show, store };
}
const rows = () =>
  Array.from(document.querySelectorAll('button.au-log-row')).map((row) => [
    row.querySelector('strong')?.textContent,
    row.querySelector('[data-status]')?.getAttribute('data-status'),
  ]);
async function selectStatus(name: string) {
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'All statuses' }), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('option', { name }));
}

it('merges tasks by execution order, even if the newest failure has the oldest timestamp', async () => {
  const f = fixture();
  const a = f.task('Orders'),
    b = f.task('Regions');
  f.add(a, 'succeeded', 9000);
  f.add(b, 'cancelled', 9000);
  f.add(a, 'failed', 7000);
  f.show();
  await waitFor(() => expect(rows()).toHaveLength(3));
  expect(rows()).toEqual([
    ['Orders', 'failed'],
    ['Regions', 'cancelled'],
    ['Orders', 'succeeded'],
  ]);
  expect(
    document
      .querySelector('button.au-log-row[aria-pressed=true] [data-status]')
      ?.getAttribute('data-status')
  ).toBe('failed');
  expect(f.runNow).not.toHaveBeenCalled();
});

it('fetches matching failures outside the initial twenty and clears the filter without running', async () => {
  const f = fixture();
  const id = f.task('Orders');
  for (let n = 0; n < 11; n++) f.add(id, 'failed', 2000 + n);
  for (let n = 0; n < 22; n++) f.add(id, 'succeeded', 5000 + n);
  f.show();
  await waitFor(() => expect(rows()).toHaveLength(20));
  await selectStatus('Failed');
  await waitFor(() => expect(rows()).toHaveLength(11));
  expect(rows().every(([, s]) => s === 'failed')).toBe(true);
  expect(f.listRuns).toHaveBeenCalledWith(id, { limit: 20, status: 'failed' });
  await selectStatus('All statuses');
  await waitFor(() => expect(rows()).toHaveLength(20));
  expect(rows().every(([, s]) => s === 'succeeded')).toBe(true);
  expect(f.runNow).not.toHaveBeenCalled();
});

it('does not let a late failed filter replace the combined running and queued window', async () => {
  const f = fixture();
  const id = f.task('Monthly');
  f.add(id, 'failed', 1000);
  f.add(id, 'running', 2000);
  f.add(id, 'queued', 3000);
  let resolve!: (runs: AutomationRun[]) => void;
  const late = new Promise<AutomationRun[]>((done) => {
    resolve = done;
  });
  f.listRuns.mockImplementation(async (key, q) =>
    q.status === 'failed' ? late : f.store.listRuns(key, q)
  );
  f.show();
  await waitFor(() => expect(rows()).toHaveLength(3));
  await selectStatus('Failed');
  expect(f.listRuns).toHaveBeenCalledWith(id, { limit: 20, status: 'failed' });
  await selectStatus('Running');
  await waitFor(() =>
    expect(rows()).toEqual([
      ['Monthly', 'queued'],
      ['Monthly', 'running'],
    ])
  );
  await act(async () => {
    resolve(f.store.listRuns(id, { status: 'failed' }));
    await late;
  });
  expect(rows()).toEqual([
    ['Monthly', 'queued'],
    ['Monthly', 'running'],
  ]);
  expect(f.listRuns).toHaveBeenLastCalledWith(id, {
    limit: 20,
    status: 'running',
    includeQueued: true,
  });
});

it('keeps timestamp ordering for legacy payloads without any execution order', async () => {
  const f = fixture();
  const id = f.task('Legacy');
  f.add(id, 'failed', 5000);
  f.add(id, 'succeeded', 3000);
  f.listRuns.mockImplementation(async (key, q) =>
    f.store.listRuns(key, q).map((run) => ({ ...run, historyOrder: undefined }))
  );
  f.show();
  await waitFor(() => expect(rows()).toHaveLength(2));
  expect(rows()).toEqual([
    ['Legacy', 'failed'],
    ['Legacy', 'succeeded'],
  ]);
});

const search = (value: string) =>
  fireEvent.change(screen.getByPlaceholderText('Search runs'), { target: { value } });
async function chooseTime(name: string) {
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'All time' }), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('option', { name }));
}
const footer = () => document.querySelector('.au-log-table footer')?.textContent;
const detail =
  'Expect failed at node internal-step: 1 of 8 row(s) violate the assertion; unique InvoiceNo';

it('scans past two full status pages for recent rows despite clock rollback, intersects the localized summary', async () => {
  const f = fixture(),
    id = f.task('Batch');
  const recent = f.add(id, 'failed', Date.now());
  const old = f.add(id, 'failed', 1000);
  const other = f.add(id, 'succeeded', Date.now());
  for (const run of [recent, old, other]) f.store.updateRun(run.id, { error: detail });
  f.add(id, 'failed', Date.now());
  for (let n = 0; n < 204; n++) f.add(id, 'failed', 1000);
  f.show();
  await waitFor(() => expect(rows()).toHaveLength(20));
  await selectStatus('Failed');
  await waitFor(() => expect(rows()).toHaveLength(20));
  await chooseTime('Last 24 hours');
  await waitFor(() => expect(rows()).toHaveLength(2));
  search('  DUpliCAte KEY  ');
  await waitFor(() => expect(rows()).toEqual([['Batch', 'failed']]));
  expect(screen.getByText(detail)).toBeTruthy();
  expect(f.listRuns).toHaveBeenLastCalledWith(id, {
    status: 'failed',
    limit: 100,
    summary: 'duplicate key',
    locale: 'en',
    since: expect.any(Number),
  });
  await chooseTime('All time');
  await waitFor(() => expect(rows()).toHaveLength(2));
  await selectStatus('Succeeded');
  await waitFor(() => expect(rows()).toEqual([['Batch', 'succeeded']]));
  expect(f.runNow).not.toHaveBeenCalled();
});

it('searches names and business summaries but never raw errors, paths, node names or run IDs on a later page', async () => {
  const f = fixture(),
    id = f.task('Invoices');
  const first = f.add(id, 'failed', 9000);
  f.store.updateRun(first.id, { error: detail });
  const second = f.add(id, 'failed', 8000);
  f.store.updateRun(second.id, { error: 'Cannot read /private/invoice-42.csv' });
  for (let n = 0; n < 103; n++) f.add(id, 'failed', 7000);
  f.show();
  await waitFor(() => expect(rows()).toHaveLength(20));
  for (const value of ['internal-step', 'Expect failed', 'invoice-42.csv', first.id]) {
    search(value);
    expect(screen.queryByText('No execution records yet')).toBeNull();
    expect(await screen.findByText('No matching execution records')).toBeTruthy();
    expect(rows()).toHaveLength(0);
    expect(screen.queryByText(detail)).toBeNull();
  }
  search('invOICEno');
  await waitFor(() => expect(rows()).toHaveLength(1));
  expect(screen.getByText(detail)).toBeTruthy();
  search('');
  await waitFor(() => expect(rows()).toHaveLength(20));
  expect(screen.queryByText(detail)).toBeNull();
  expect(f.runNow).not.toHaveBeenCalled();
});

it('labels the preview and loads more from a single task, then from a global search in execution order', async () => {
  const f = fixture(),
    a = f.task('Daily A'),
    b = f.task('Daily B');
  f.add(b, 'failed', 5000);
  for (let n = 0; n < 100; n++) f.add(a, 'failed', 4000);
  f.show();
  await waitFor(() => expect(rows()).toHaveLength(20));
  expect(rows().every(([name]) => name === 'Daily A')).toBe(true);
  expect(footer()).toContain('Showing 20 records');
  fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
  await waitFor(() => expect(rows()).toHaveLength(101));
  expect(rows()[100]).toEqual(['Daily B', 'failed']);
  expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  await selectStatus('Failed');
  await waitFor(() => expect(rows()).toHaveLength(20));
  search('daily');
  await waitFor(() => expect(rows()).toHaveLength(100));
  expect(rows().every(([name]) => name === 'Daily A')).toBe(true);
  expect(footer()).toContain('Showing 100 records');
  fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
  await waitFor(() => expect(rows()).toHaveLength(101));
  expect(rows()[100]).toEqual(['Daily B', 'failed']);
  expect(footer()).toBe('101 records');
  search('Daily B');
  await waitFor(() => expect(rows()).toEqual([['Daily B', 'failed']]));
  expect(f.runNow).not.toHaveBeenCalled();
});

it('applies the running + queued union before searching across a page boundary and uses queued time', async () => {
  const f = fixture(),
    id = f.task('Backlog');
  f.add(id, 'queued', Date.now());
  f.add(id, 'failed', Date.now());
  for (let i = 0; i < 100; i++) f.add(id, 'running', 1000);
  f.show();
  await waitFor(() => expect(rows()).toHaveLength(20));
  await selectStatus('Running');
  await waitFor(() => expect(rows()).toHaveLength(20));
  await chooseTime('Last 24 hours');
  await waitFor(() => expect(rows()).toEqual([['Backlog', 'queued']]));
  expect(f.listRuns).toHaveBeenLastCalledWith(id, {
    status: 'running',
    includeQueued: true,
    limit: 100,
    since: expect.any(Number),
  });
  expect(f.runNow).not.toHaveBeenCalled();
});

it.each(['resolve', 'reject'])(
  'discards an obsolete second-page %s after changing the text and date',
  async (mode) => {
    const f = fixture(),
      a = f.task('Delta'),
      b = f.task('Gamma');
    const hit = f.add(a, 'failed', 2000);
    f.store.updateRun(hit.id, { error: detail });
    for (let n = 0; n < 200; n++) f.store.updateRun(f.add(a, 'failed', 2000).id, { error: detail });
    f.add(b, 'failed', Date.now());
    let finish!: () => void;
    const blocked = new Promise<AutomationRun[]>((resolve, reject) => {
      finish = () =>
        mode === 'resolve'
          ? resolve(f.store.listRuns(a, { limit: 100, offset: 100 }))
          : reject(new Error('old failure'));
    });
    let held = false;
    f.listRuns.mockImplementation(async (key, q) => {
      if (!held && key === a && q.limit === 100 && q.beforeOrder !== undefined) {
        held = true;
        return blocked;
      }
      return f.store.listRuns(key, q);
    });
    f.show();
    await waitFor(() => expect(rows()).toHaveLength(21));
    search('InvoiceNo');
    await waitFor(() => expect(held).toBe(true));
    expect(footer()).not.toContain('0 records');
    search('Gamma');
    await chooseTime('Last 24 hours');
    await waitFor(() => expect(rows()).toEqual([['Gamma', 'failed']]));
    const calls = f.listRuns.mock.calls.length;
    await act(async () => {
      finish();
      await blocked.catch(() => {});
    });
    expect(f.listRuns).toHaveBeenCalledTimes(calls);
    expect(rows()).toEqual([['Gamma', 'failed']]);
    expect(footer()).toBe('1 records');
    expect(screen.queryByText('Failed to load execution log')).toBeNull();
    expect(f.runNow).not.toHaveBeenCalled();
  }
);

it('distinguishes a failed search page from zero matches and retries the same criteria on Refresh', async () => {
  const f = fixture(),
    id = f.task('Daily');
  const hit = f.add(id, 'failed', 5000);
  f.store.updateRun(hit.id, { error: detail });
  for (let n = 0; n < 100; n++) f.add(id, 'failed', 5000);
  let fail = true;
  f.listRuns.mockImplementation(async (key, q) => {
    if (fail && q.summary === 'invoiceno') {
      fail = false;
      throw new Error('simulation');
    }
    return f.store.listRuns(key, q);
  });
  f.show();
  await waitFor(() => expect(rows()).toHaveLength(20));
  search('InvoiceNo');
  expect(await screen.findByText('Failed to load execution log')).toBeTruthy();
  expect(screen.queryByText('No matching execution records')).toBeNull();
  expect(footer()).not.toContain('0 records');
  fireEvent.click(screen.getByRole('button', { name: String(i18n.t('common.refresh')) }));
  await waitFor(() => expect(rows()).toEqual([['Daily', 'failed']]));
  expect(screen.getByText(detail)).toBeTruthy();
  expect(footer()).toBe('1 records');
  expect(f.runNow).not.toHaveBeenCalled();
});

it('does not report zero records when the task directory itself failed', async () => {
  const list = vi.fn(async () => {
    throw new Error('unavailable');
  });
  vi.stubGlobal('electronAPI', {
    automation: {
      list,
      listRuns: vi.fn(),
      groups: { list: async () => [] },
      listActionDefinitions: async () => [],
    },
  });
  render(<SettingsSchedule isActive />);
  fireEvent.click(screen.getByRole('button', { name: String(i18n.t('automationUI.logs')) }));
  expect(await screen.findByText('Failed to load execution log')).toBeTruthy();
  expect(screen.queryByText('No execution records yet')).toBeNull();
  expect(footer()).not.toContain('0 records');
});

it('keeps a contiguous preview across interleaved tasks and rollback of wall time', async () => {
  const f = fixture(),
    a = f.task('Recent'),
    b = f.task('Bursts');
  for (let i = 0; i < 20; i++) f.add(b, 'succeeded', 9000);
  for (let i = 0; i < 29; i++) f.add(a, 'failed', 4000);
  f.add(b, 'succeeded', 2000);
  f.add(a, 'failed', 1000);
  f.show();
  await waitFor(() => expect(rows()).toHaveLength(21));
  const prefix = rows();
  expect(prefix[1]).toEqual(['Bursts', 'succeeded']);
  expect(prefix.filter(([name]) => name === 'Recent')).toHaveLength(20);
  fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
  await waitFor(() => expect(rows()).toHaveLength(51));
  expect(rows().slice(0, 21)).toEqual(prefix);
});
