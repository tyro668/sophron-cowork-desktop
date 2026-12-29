// @vitest-environment happy-dom
import { DatabaseSync } from 'node:sqlite';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { IPC_INPUT_SCHEMAS } from '../../src/shared/contracts/ipc/schemas';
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
    add.run(String(i), `日报-${i}`, 30 - i);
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
const filtered = { includeRawTables: false, pipelineRunStatus: 'failed' as const };
it('L01 filters latest runs before ranking/counting, including per-group pages and search', async () => {
  const page = await service.getDashboard({ ...filtered, pipelinePerGroupLimit: 10 });
  expect(page.summary.pipelineCount).toBe(22);
  expect(page.totalPipelines).toBe(11);
  expect(page.pipelineGroupCounts).toEqual({ ungrouped: 11 });
  expect(page.pipelines.map((p) => p.id)).toEqual([
    '11',
    '12',
    '13',
    '14',
    '15',
    '16',
    '17',
    '18',
    '19',
    '20',
  ]);
  const tail = await service.getDashboard({
    ...filtered,
    pipelineGroupId: null,
    pipelineLimit: 10,
    pipelineOffset: 10,
  });
  expect(tail.pipelines.map((p) => p.id)).toEqual(['21']);
  const hit = await service.getDashboard({ ...filtered, query: '报-2', pipelineLimit: 10 });
  expect(hit.totalPipelines).toBe(2);
  expect(hit.pipelines.map((p) => p.id)).toEqual(['20', '21']);
});
async function openPage() {
  const data = {
    getAppConfig: async () => ({}),
    listRawSources: async () => [],
    listRawTableDrafts: async () => [],
    getDashboard: async (q: DataDashboardQuery) =>
      q.includePipelines ? service.getDashboard(q) : EMPTY_DASHBOARD,
    getPipelineWorkflow: async () => ({ nodes: [] }),
    listPipelineRuns: async (id: string) =>
      db
        .prepare(
          'SELECT status FROM data_pipeline_runs WHERE pipeline_id=? ORDER BY seq DESC LIMIT 1'
        )
        .all(id),
  };
  vi.stubGlobal('electronAPI', {
    platform: 'linux',
    data,
    automation: { list: async () => ({ automations: [] }) },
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
it('L02 data page status can reach rows outside the loaded ten, then reset', async () => {
  const { names, select } = await openPage();
  fireEvent.change(select, { target: { value: 'failed' } });
  await waitFor(() => expect(names()[0]).toBe('日报-11'));
  expect(names()).toHaveLength(10);
  expect(names()).not.toContain('日报-1');
  expect(screen.getByText('1/2')).toBeTruthy();
  fireEvent.click(screen.getByLabelText(i18n.t('data.groups.nextPage')));
  await waitFor(() => expect(names()).toEqual(['日报-21']));
  expect(screen.getByText('2/2')).toBeTruthy();
  fireEvent.change(select, { target: { value: '' } });
  await waitFor(() => expect(names()[0]).toBe('日报-1'));
});

it('L03 filtered counts are independent across groups and ignore missing runs', async () => {
  db.exec(`INSERT INTO data_groups VALUES ('g','销售','pipeline',1,1);
 UPDATE data_pipelines SET group_id='g' WHERE id IN ('1','11','12','22');
 INSERT INTO data_pipeline_runs VALUES ('13',2,'running');`);
  const matches = await service.getDashboard({ ...filtered, pipelinePerGroupLimit: 1 });
  expect(matches.pipelineGroupCounts).toEqual({ 'g:g': 2, ungrouped: 8 });
  expect(matches.pipelines.map((p) => p.id)).toEqual(['11', '14']);
  const current = await service.getDashboard({
    ...filtered,
    pipelineRunStatus: 'running',
    pipelinePerGroupLimit: 1,
  });
  expect(current.pipelines.map((p) => p.id)).toEqual(['13']);
  const none = await service.getDashboard({
    ...filtered,
    query: '日报-22',
    pipelinePerGroupLimit: 10,
  });
  expect(none.totalPipelines).toBe(0);
  expect(none.pipelines).toEqual([]);
});
it('L04 rejects draft status at the IPC boundary', () => {
  const schema = IPC_INPUT_SCHEMAS['data.getDashboard'][0];
  for (const pipelineRunStatus of ['failed', 'completed', 'running', undefined])
    expect(schema.safeParse({ pipelineRunStatus }).success).toBe(true);
  expect(schema.safeParse({ pipelineRunStatus: 'draft' }).success).toBe(false);
});

it('L06 menu blocks delete all even for a nonempty status-filtered list', async () => {
  const { select, names } = await openPage();
  fireEvent.change(select, { target: { value: 'completed' } });
  await waitFor(() => expect(names()).toHaveLength(10));
  fireEvent.keyDown(screen.getByRole('button', { name: i18n.t('data.actions.more') }), {
    key: 'Enter',
  });
  const item = await screen.findByRole('menuitem', { name: i18n.t('data.actions.deleteAll') });
  expect(item.getAttribute('aria-disabled')).toBe('true');
});
