// @vitest-environment happy-dom
import { afterEach, it, expect, vi } from 'vitest';
import { renderHook, cleanup } from '@testing-library/react';
import { openDatabase } from '../../src/main/db/database';
import { DataStoreContext } from '../../src/main/data/store/data-store-context';
import { DashboardService } from '../../src/main/data/store/services/dashboard-service';
import { resultTableConfigJson } from '../../src/main/data/store/data-store-records';
import { useRawTableActions } from '../../src/renderer/features/data/hooks/use-raw-table-actions';
import { useResultTableActions } from '../../src/renderer/features/data/hooks/use-result-table-actions';
import i18n from './i18n-test';
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
for (const kind of ['raw', 'output'] as const)
  for (const mode of ['static', 'cancel', 'add', 'rename', 'failure'] as const) {
    it(`${kind}/${mode}: confirm initial matches only`, async () => {
      await i18n.changeLanguage('zh');
      const db = openDatabase(':memory:');
      const raw = db.raw;
      const ctx = new DataStoreContext(':memory:', { metadataDb: db });
      try {
        await ctx.ensureMetadataReady();
        const svc = new DashboardService(ctx);
        const p = raw.prepare(
          'INSERT INTO data_raw_tables(id,name,source_kind,source_path,table_name,row_count,column_count,created_at,updated_at,config_json) VALUES (?,?,?,?,?,2,2,1,1,?)'
        );
        const add = (id: string, name: string) =>
          p.run(
            id,
            name,
            kind === 'raw' ? 'csv' : 'output',
            `${id}.csv`,
            `tbl_${id}`,
            kind === 'output' ? resultTableConfigJson() : null
          );
        add('a', 'monthly-01');
        add('b', 'monthly-02');
        add('c', 'annual-01');
        const q = {
          query: 'monthly',
          includePipelines: false,
          includeRawTables: kind === 'raw',
          includeResultTables: kind === 'output',
          includeSummary: false,
        };
        const before = await svc.getDashboard(q);
        const ids = [...before.rawTables, ...before.resultTables].map((x) => x.id).sort();
        expect(ids).toEqual(['a', 'b']);
        const batches: number[] = [],
          calls: string[] = [],
          errors: string[] = [];
        let message = '';
        vi.stubGlobal('electronAPI', {
          data: {
            listDeleteTargets: svc.listDeleteTargets.bind(svc),
            getDashboard: async (query: typeof q) => {
              const page = await svc.getDashboard(query);
              batches.push(page.rawTables.length + page.resultTables.length);
              return page;
            },
            deleteRawTable: async (id: string) => {
              if (calls.length >= 4) throw new Error('loop guard');
              calls.push(id);
              if (mode === 'failure') return { success: false };
              expect(raw.prepare('DELETE FROM data_raw_tables WHERE id=?').run(id).changes).toBe(1);
              if (calls.length === 1 && mode === 'add') add('late', 'monthly-03');
              if (calls.length === 1 && mode === 'rename')
                raw.prepare("UPDATE data_raw_tables SET name='monthly-04' WHERE id='c'").run();
              return { success: true };
            },
          },
        });
        const opts = {
          ui: {
            setActionId: vi.fn(),
            searchQuery: q.query,
            setError: (err: string | null) => {
              if (err) errors.push(err);
            },
          },
          drafts: { drafts: [] },
          editors: { setEditingRawTableId: vi.fn(), setEditingResultTableId: vi.fn() },
          rawTables: {
            rawTables: before.rawTables,
            totalRawTables: before.totalRawTables,
            loadRawTables: vi.fn(),
            setRawTablePage: vi.fn(),
          },
          dashboard: { dashboard: before, loadDashboard: vi.fn(), setOutputPage: vi.fn() },
          t: i18n.t.bind(i18n),
          confirmDelete: async (x: { message: string }) => {
            message = x.message;
            return mode !== 'cancel';
          },
        };
        const { result } = renderHook(() => ({
          r: useRawTableActions(opts as never),
          o: useResultTableActions(opts as never),
        }));
        if (kind === 'raw') await result.current.r.handleDeleteAllRawTables();
        else await result.current.o.handleDeleteAllResultTables();
        const extra = calls.filter((id) => !ids.includes(id));
        if (mode === 'failure') {
          expect(errors).toHaveLength(1);
          expect(calls).toEqual(['a']);
          return;
        }
        expect(errors).toEqual([]);
        expect(message).toContain('2');
        expect(calls.filter((id) => ids.includes(id)).sort()).toEqual(mode === 'cancel' ? [] : ids);
        expect(extra).toEqual([]);
      } finally {
        ctx.close();
        db.close();
      }
    });
  }
