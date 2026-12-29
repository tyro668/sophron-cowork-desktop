// @vitest-environment happy-dom
import { DatabaseSync } from 'node:sqlite';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import i18n from './i18n-test';
import { DashboardService } from '../../src/main/data/store/services/dashboard-service';
import type { DataStoreContext } from '../../src/main/data/store/data-store-context';
import type { DataDashboardQuery } from '../../src/shared/contracts';
import { ConfirmDialogProvider } from '../../src/renderer/components/ConfirmDialog';
import { DataViewPage } from '../../src/renderer/features/data/pages/DataViewPage';
import { EMPTY_DASHBOARD } from '../../src/renderer/features/data/model/types';

let db: DatabaseSync;
let service: DashboardService;
beforeEach(async () => {
  await i18n.changeLanguage('zh');
  db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE data_groups (id TEXT, name TEXT, scope TEXT, sort_index INTEGER, created_at INTEGER);
    CREATE TABLE data_pipelines (id TEXT PRIMARY KEY, name TEXT, status TEXT, group_id TEXT, node_count INTEGER,
      source_path TEXT, source_raw_table_id TEXT, result_table TEXT, row_count INTEGER, column_count INTEGER,
      error TEXT, scheduled_for INTEGER, created_at INTEGER, updated_at INTEGER, last_run_at INTEGER);
    CREATE TABLE data_pipeline_runs(pipeline_id TEXT, seq INTEGER, status TEXT, PRIMARY KEY (pipeline_id, seq));`);
  const add =
    db.prepare(`INSERT INTO data_pipelines (id,name,status,created_at,updated_at,node_count)
      VALUES (?,?,'draft',1,?,2)`);
  const run = db.prepare('INSERT INTO data_pipeline_runs VALUES (?, ?, ?)');
  for (let i = 1; i <= 22; i++) {
    add.run(String(i), `日报-${i}`, 1000 - i);
    if (i <= 21) run.run(String(i), 1, 'failed');
    if (i <= 10) run.run(String(i), 2, 'completed');
  }
  service = new DashboardService({
    ensureMetadataReady: async () => {},
    now: () => 1,
    metaQueryRows: async (sql: string, args: Record<string, string | number | null> = {}) =>
      db.prepare(sql).all(args),
  } as unknown as DataStoreContext);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  db.close();
});
async function openPage(log: {
  addAt: number;
  batches: number[];
  deleted: string[];
  workflow: number;
  runs: number;
  automations: number;
}) {
  const data = {
    listDeleteTargets: service.listDeleteTargets.bind(service),
    deletePipeline: async (id: string) => {
      if (log.deleted.length > 240) throw new Error('unbounded request loop');
      log.deleted.push(id);
      // Only test-fixture rows in SQLite :memory:; no mutation via real IPC.
      expect(db.prepare('DELETE FROM data_pipelines WHERE id=?').run(id).changes).toBe(1);
      if (log.deleted.length === log.addAt) {
        db.prepare(
          `INSERT INTO data_pipelines (id,name,status,created_at,updated_at,node_count)
          VALUES ('NEW','插入的加工','draft',500,500,2)`
        ).run();
      }
      return { success: true };
    },
    getAppConfig: async () => ({}),
    listRawSources: async () => [],
    listRawTableDrafts: async () => [],
    getDashboard: async (q: DataDashboardQuery) => {
      if (!q.includePipelines) return EMPTY_DASHBOARD;
      const page = await service.getDashboard(q);
      if (q.pipelineLimit === 200) log.batches.push(page.pipelines.length);
      return page;
    },
    getPipelineWorkflow: async () => {
      log.workflow++;
      return { nodes: [] };
    },
    listPipelineRuns: async (id: string) => {
      log.runs++;
      return db
        .prepare(
          'SELECT status FROM data_pipeline_runs WHERE pipeline_id=? ORDER BY seq DESC LIMIT 1'
        )
        .all(id);
    },
  };
  vi.stubGlobal('electronAPI', {
    platform: 'linux',
    data,
    automation: {
      list: async () => {
        log.automations++;
        return { automations: [] };
      },
    },
  });
  const { container } = render(
    <ConfirmDialogProvider>
      <DataViewPage />
    </ConfirmDialogProvider>
  );
  fireEvent.click(await screen.findByText('数据加工'));
  const names = () =>
    Array.from(container.querySelectorAll('tbody tr'))
      .map((r) => r.textContent?.match(/日报-\d+/)?.[0])
      .filter(Boolean);
  await waitFor(() => expect(names()).toHaveLength(10));
  expect(names()[0]).toBe('日报-1');
  const select = screen.getByLabelText(i18n.t('jade.statuses'));
  return { names, select };
}

for (const [n, addAt, confirm] of [
  [22, -1, true],
  [22, 1, false],
  [22, 1, true],
  [201, 200, true],
] as const) {
  it(`unfiltered delete-all confirmed scope: n=${n} addAt=${addAt} confirm=${confirm}`, async () => {
    const add = db.prepare(
      `INSERT INTO data_pipelines (id,name,status,created_at,updated_at,node_count) VALUES (?,?,'draft',1,?,2)`
    );
    for (let i = 23; i <= n; i++) add.run(String(i), `日报-${i}`, 1000 - i);
    const log = {
      deleted: [] as string[],
      batches: [] as number[],
      workflow: 0,
      runs: 0,
      automations: 0,
      addAt,
    };
    const { select } = await openPage(log);
    expect((select as HTMLSelectElement).value).toBe('');
    fireEvent.keyDown(screen.getByRole('button', { name: i18n.t('data.actions.more') }), {
      key: 'Enter',
    });
    fireEvent.click(
      await screen.findByRole('menuitem', { name: i18n.t('data.actions.deleteAll') })
    );
    const message = i18n.t('data.deleteAllPipelinesConfirm', { count: n });
    const text = await screen.findByText(message);
    const modal = text.closest('[role=dialog],[role=alertdialog]')!;
    const button = [...modal.querySelectorAll('button')].find(
      (el) => el.textContent?.trim() === i18n.t(confirm ? 'common.delete' : 'common.cancel')
    )!;
    const before = db
      .prepare('SELECT id FROM data_pipelines')
      .all()
      .map((r) => r.id);
    expect(before.length).toBe(n);
    expect(before).not.toContain('NEW');
    expect(log.deleted).toHaveLength(0);
    fireEvent.click(button);
    await waitFor(() => expect(screen.queryByText(message)).toBeNull());
    if (confirm) await waitFor(() => expect(log.deleted).toHaveLength(n));
    expect(log.runs).toBe(0);
    expect(log.workflow).toBeLessThanOrEqual(2);
    expect(log.batches).toEqual([]);
    const outside = log.deleted.filter((id) => !before.includes(id));
    const hit = log.deleted.filter((id) => before.includes(id));
    expect(new Set(hit).size).toBe(confirm ? n : 0);
    expect(outside).toEqual([]);
  });
}
