import { expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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

it.each(['保护对账', '定位原因'])(
  '质量账 %s：清洗→唯一性/金额/行数→聚合透视，失败留旧、修正后重开核对两套日志',
  async (mode) => {
    const dir = mkdtempSync(join(tmpdir(), 'quality-ledger-'));
    const csv = join(dir, 'orders.csv');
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
      const write = (rows: string) => writeFileSync(csv, 'ticket,region,channel,amount\n' + rows);
      write('A,East,card,10.25\nB,East,card,2.50\nC,,cash,7.15\n');
      const [o] = (await env.data.createRawSource({ sourcePath: csv, buildMode: 'single' })).tables;
      const flow = await env.data.createPipeline({ name: 'Sales' });
      const dest = await env.data.createResultTable({ name: 'ledger' });
      const graph = jflowTestWorkflow(`source orders = @id('local:raw/${o.id}')
 orders | fill [region] with 'UNKNOWN'
 | cast [amount] as decimal(12,2) on_error: null
 | check unique [ticket]
 | check [amount] > 0
 | check rows >= 2
 | group [region], [channel] (agg [sales] = sum([amount]))
 | select [region], [channel], [sales]
 | pivot [channel] values: sum([sales])
 | write @new('ledger')`);
      const compiled = graph.nodes.filter((n) => n.type === 'expect');
      expect(compiled.map((n) => n.config?.kind)).toEqual(['unique', 'expression', 'row_count']);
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
      const ids: string[] = [];
      async function execute(index: number, expectedRows: string[]) {
        const r = await env.service.runNow(job.id);
        await restart();
        const rec = env.store.listRuns(job.id);
        const log = rec[0];
        const runs = await env.data.listPipelineRuns(flow.id);
        const run = runs[0];
        const stats = await env.data.getPipelineRunNodeStats(flow.id, run.id);
        const table = await env.data.previewBoundTable('result', dest.id);
        const files = env.store.listArtifacts(log.id);
        if (process.env.JIUSI_TIMER_TRACE === '1')
          console.info(
            'QUALITY_LEDGER',
            JSON.stringify({
              mode,
              log,
              run: { ...run, workflowSignature: undefined },
              stats,
              rows: table.rows,
              refs: files.map((f) => f.dataRef),
            })
          );
        expect(log.id).toBe(r?.id);
        expect(rec.slice(1).map((x) => x.id)).toEqual(ids);
        ids.unshift(log.id);
        expect(runs).toHaveLength(ids.length);
        const status = index < 0 ? 'succeeded' : 'failed';
        expect(log).toMatchObject({
          triggerReason: 'manual',
          status,
          deliveryStatus: 'skipped',
          artifactCount: index < 0 ? 1 : 0,
          executionSummary: { steps: [{ nodeId: 'step', status }] },
        });
        expect(env.store.get(job.id)).toMatchObject({ lockedRunId: null, lastRunStatus: status });
        expect(files.map((f) => f.dataRef)).toEqual(
          index < 0 ? [{ kind: 'result_table', id: dest.id }] : []
        );
        expect(run.status).toBe(index < 0 ? 'completed' : 'failed');
        if (mode === '定位原因') expect(run.failedNodeId).toBe(index < 0 ? null : checks[index].id);
        expect((await env.data.getResultTableRecord(dest.id))?.rowCount).toBe(expectedRows.length);
        expect(table.rows.map((v) => `${v.region}:${v.card}:${v.cash}`).sort()).toEqual(
          expectedRows
        );
        if (index >= 0) {
          expect(log.error).toContain('Expect failed at node');
          expect(log.executionSummary?.steps?.[0].error).toBe(log.error);
          expect(run.error).toBe(log.error);
          const rejected = stats.find((x) => x.nodeId === checks[index].id);
          expect(rejected).toMatchObject({
            nodeType: 'expect',
            inputRows: index === 2 ? 1 : 3,
            outputRows: 0,
            runId: run.id,
          });
          expect(rejected?.rejectedRows ?? 0).toBe([2, 1, 0][index]);
          expect(rejected?.sample?.map((v) => v.ticket) ?? []).toEqual(
            [['X', 'X'], ['Z'], []][index]
          );
          expect(log.error).not.toMatch(/West|-11|"ticket"/);
          if (mode === '定位原因')
            expect(run.error).toContain(
              [
                '2 of 3 row(s) violate the assertion; unique [ticket]',
                '1 of 3 row(s) violate the assertion; check [amount] > 0',
                'row count 1 does not satisfy rows >= 2',
              ][index]
            );
        }
      }
      const old = ['East:12.75:null', 'UNKNOWN:null:7.15'];
      await execute(-1, old);
      write('X,West,card,10\nX,West,cash,11\nY,West,card,8\n');
      await execute(0, old);
      write('X,West,card,10\nZ,West,cash,-11\nY,West,card,8\n');
      await execute(1, old);
      write('Y,West,card,8\n');
      await execute(2, old);
      write('X,West,card,10\nZ,West,cash,11\nY,West,card,8\n');
      await execute(-1, ['West:18.00:11.00']);
    } finally {
      await env.close();
      rmSync(dir, { recursive: true, force: true });
    }
  },
  30000
);
