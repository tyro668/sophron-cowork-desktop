import { expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import Database from 'better-sqlite3';
import { AutomationService } from '../src/main/automation/automation-service';
import { AutomationRunner } from '../src/main/automation/automation-runner';
import { createDefaultAutomationActionRegistry } from '../src/main/automation/default-actions';
import { createDataPipelineStore } from '../src/main/data/data-pipeline-store';
import { jflowTestWorkflow } from './helpers/jflow-test-workflow';
import { migrateMainSchema } from '../src/main/db/database';
import { createAutomationStore } from '../src/main/automation/automation-store';

import * as XLSX from '../src/main/utils/xlsx';
it('R01 Excel 双表合并→手动任务，源缺表、校验失败、修正、关库重开', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'month-end-'));
  const file = join(dir, 'months.xlsx');
  function write(first: string, other?: string) {
    const wb = XLSX.utils.book_new();
    for (const [name, amt, code] of [
      ['March', first, '0001'],
      ['April', other, '01'],
      ['Excluded', '9999', '99'],
    ] as const) {
      if (amt === undefined) continue;
      const rows = [
        ['ticket', 'amount'],
        [code, amt],
      ];
      if (name === 'April') rows.unshift(['Report']);
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
    }
    XLSX.writeFile(wb, file);
  }
  function open() {
    const db = new Database(join(dir, 'jobs.sqlite'));
    migrateMainSchema(db);
    const data = createDataPipelineStore(join(dir, 'local.db'));
    const store = createAutomationStore({ raw: db } as never);
    const registry = createDefaultAutomationActionRegistry({
      automationStore: store,
      dataPipelineStore: data,
      sessionManager: {} as never,
      dataCommandService: {} as never,
    });
    const service = new AutomationService({
      store,
      registry,
      runner: new AutomationRunner({ store, registry }),
    });
    return {
      service,
      store,
      data,
      close: async () => {
        await data.close();
        db.close();
      },
    };
  }
  let env = open();
  async function restart() {
    await env.close();
    env = open();
  }
  try {
    write('12.75', '7.15');
    const cfg = {
      sourcePath: file,
      buildMode: 'excel_merge_sheets' as const,
      sheets: ['March', 'April'],
      fieldStrategy: 'all_text' as const,
      mergeHeaderRows: { March: 1, April: 2 },
      tableName: 'Sales All',
    };
    const {
      tables: [o],
      source,
    } = await env.data.createRawSource(cfg);
    const flow = await env.data.createPipeline({ name: 'Monthly' });
    const dest = await env.data.createResultTable({ name: 'ledger' });
    const graph = jflowTestWorkflow(`source orders = @id('local:raw/${o.id}')
 orders | cast [amount] as decimal(12,2) on_error: null
 | check [amount] > 0
 | select [ticket], [amount]
 | write @new('ledger')`);
    const saved = await env.data.savePipelineWorkflow(flow.id, {
      nodes: graph.nodes.map((n) =>
        n.type === 'output'
          ? { ...n, config: { outputResultTableId: dest.id, mode: 'replace' } }
          : n
      ),
      edges: graph.edges,
    });
    const checks = saved.nodes.filter((n) => n.type === 'expect');
    const job = env.service.create({
      name: 'Reconcile',
      enabled: false,
      trigger: { kind: 'manual', timezone: 'UTC' },
      delivery: null,
      failurePolicy: {
        notifyOnFailure: false,
        disableOnFailure: false,
        retry: { enabled: false, maxAttempts: 0, backoffMs: 60000 },
      },
      actionGraph: {
        version: 1,
        nodes: [
          {
            id: 'step',
            enabled: true,
            type: 'data.pipeline.run',
            config: { pipelineId: flow.id, outputMode: 'persisted' },
          },
        ],
        edges: [],
      },
    });

    await restart();
    expect(
      (await env.data.getPipelineWorkflow(flow.id)).nodes.map((n) => [n.id, n.config])
    ).toEqual(saved.nodes.map((n) => [n.id, n.config]));

    expect((await env.data.getRawTableRecord(o.id))?.inputConfig).toMatchObject({
      mergeSheets: cfg.sheets,
      mergeHeaderRows: cfg.mergeHeaderRows,
      fieldStrategy: 'all_text',
    });
    const rows = async (kind: 'raw' | 'result') =>
      (await env.data.previewBoundTable(kind, kind === 'raw' ? o.id : dest.id)).rows
        .map((x) => `${x.ticket}:${Number(x.amount).toFixed(2)}`)
        .sort();
    const history: string[] = [];
    async function check(cause: string, expected: string[], input = expected) {
      const log = await env.service.runNow(job.id);
      await restart();
      const runs = env.store.listRuns(job.id);
      const head = runs[0];
      const status = cause ? 'failed' : 'succeeded';
      history.unshift(status);
      const artifacts = env.store.listArtifacts(head.id).map((x) => x.dataRef);
      const raw = await rows('raw'),
        result = await rows('result');
      if (process.env.JIUSI_TIMER_TRACE === '1')
        console.info(
          'MERGE_LEDGER',
          JSON.stringify({ cause, head, history, artifacts, raw, result })
        );
      expect(head).toMatchObject({
        id: log?.id,
        status,
        deliveryStatus: 'skipped',
        triggerReason: 'manual',
        artifactCount: cause ? 0 : 1,
      });
      expect(runs.map((x) => x.status)).toEqual(history);
      expect(env.store.get(job.id)?.lockedRunId).toBeNull();
      expect(artifacts).toEqual(cause ? [] : [{ kind: 'result_table', id: dest.id }]);
      if (cause) expect(head.error).toContain(cause);
      if (cause === '[amount]')
        expect((await env.data.listPipelineRuns(flow.id))[0].failedNodeId).toBe(checks[0].id);
      expect(result).toEqual(expected);
      expect(raw).toEqual(input);
    }
    const before = ['0001:12.75', '01:7.15'];
    await check('', before);
    write('88');
    const failed = await env.data.refreshRawSource(source.id);
    expect(failed.failed[0].error).toContain('E_MERGE_SHEET_MISSING');
    await restart();
    expect(await rows('raw')).toEqual(before);
    await check('April', before);
    write('18', '-11');
    await check('[amount]', before, ['0001:18.00', '01:-11.00']);
    write('18', '11');
    expect((await env.data.refreshRawSource(source.id)).failed).toEqual([]);
    await restart();
    await check('', ['0001:18.00', '01:11.00']);
  } finally {
    await env.close();
    rmSync(dir, { recursive: true, force: true });
  }
}, 60000);
