import { expect, it } from 'vitest';
import { mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import Database from 'better-sqlite3';
import { AutomationService } from '../src/main/automation/automation-service';
import { AutomationRunner } from '../src/main/automation/automation-runner';
import { AutomationScheduler } from '../src/main/automation/automation-scheduler';
import { createDefaultAutomationActionRegistry } from '../src/main/automation/default-actions';
import { createDataPipelineStore } from '../src/main/data/data-pipeline-store';
import { jflowTestWorkflow } from './helpers/jflow-test-workflow';
import { migrateMainSchema } from '../src/main/db/database';
import { createAutomationStore } from '../src/main/automation/automation-store';

// No fake clock or manual dispatch. Each one-shot is explicitly armed and persisted.
it('联接去重：本地单次定时→缺源失败→补源重新定时，逐轮重开任务库与结果仓对账', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'timer-ledger-'));
  const orders = join(dir, 'orders.csv'),
    shops = join(dir, 'shops.csv');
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
    const scheduler = new AutomationScheduler(service);
    return {
      service,
      scheduler,
      store,
      data,
      close: async () => {
        scheduler.stop();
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
    const ledger = 'ticket,code,amount,revision\n';
    writeFileSync(orders, ledger + 'A,0001,99,1\nA,0001,125,2\nB,01,35,2\nB,01,30,1\nC,1,7,1\n');
    writeFileSync(shops, 'code,region\n0001,East\n01,West\n1,North\n');
    const source = async (sourcePath: string) =>
      (await env.data.createRawSource({ sourcePath, buildMode: 'single' })).tables[0];
    const o = await source(orders),
      s = await source(shops);
    const flow = await env.data.createPipeline({ name: 'Latest receipts' });
    const dest = await env.data.createResultTable({ name: 'ledger' });
    const graph = jflowTestWorkflow(`source orders = @id('local:raw/${o.id}')
source shops = @id('local:raw/${s.id}')
orders | join inner shops on [code] keep: [left].*, [shops].[region]
 | distinct by: [ticket] sort: -[revision] keep: first
 | select [ticket], [code], [region], [amount] | write @new('ledger')`);
    expect(graph.nodes.map((n) => n.type)).toEqual(
      expect.arrayContaining(['join', 'deduplicate', 'output'])
    );
    await env.data.savePipelineWorkflow(flow.id, {
      nodes: graph.nodes.map((n) =>
        n.type === 'output'
          ? { ...n, config: { outputResultTableId: dest.id, mode: 'replace' } }
          : n
      ),
      edges: graph.edges,
    });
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
    const ids: string[] = [];
    async function fire(expected: 'failed' | 'succeeded', values: string[]) {
      const runAt = Date.now() + 1000;
      env.service.update(job.id, {
        trigger: { kind: 'once', runAt, timezone: 'UTC' },
        enabled: true,
      });
      await restart();
      expect(env.store.get(job.id)?.nextRunAt).toBe(runAt);
      expect(env.store.listRuns(job.id)).toHaveLength(ids.length);
      env.scheduler.start();
      const deadline = runAt + 12000;
      while (Date.now() < deadline) {
        const r = env.store.listRuns(job.id)[0];
        if (r && r.finishedAt && !ids.includes(r.id) && !env.store.get(job.id)?.lockedRunId) break;
        await sleep(40);
      }
      env.scheduler.stop();
      await restart();
      const history = env.store.listRuns(job.id);
      expect(history).toHaveLength(ids.length + 1);
      const [log] = history;
      expect(log.status, log.error ?? '').toBe(expected);
      expect(log.triggerReason).toBe('timer');
      expect(log.deliveryStatus).toBe('skipped');
      expect(log.executionSummary?.steps).toMatchObject([{ nodeId: 'step', status: expected }]);
      expect(log.startedAt).toBeGreaterThanOrEqual(runAt);
      expect(log.finishedAt).toBeGreaterThanOrEqual(log.startedAt!);
      expect(history.slice(1).map((r) => r.id)).toEqual(ids);
      expect(ids).not.toContain(log.id);
      ids.unshift(log.id);
      expect(env.store.get(job.id)).toMatchObject({
        enabled: false,
        nextRunAt: null,
        lockedRunId: null,
        lastRunStatus: expected,
      });
      const files = env.store.listArtifacts(log.id);
      expect(log.artifactCount).toBe(files.length);
      if (expected === 'failed') {
        expect(log.error).toMatch(/ENOENT.*shops\.csv/);
        expect(files).toHaveLength(0);
      } else {
        expect(files.map((f) => f.dataRef)).toEqual([{ kind: 'result_table', id: dest.id }]);
      }
      const result = await env.data.previewBoundTable('result', dest.id);
      expect((await env.data.getResultTableRecord(dest.id))?.rowCount).toBe(values.length);
      expect(
        result.rows.map((r) => `${r.ticket}:${r.code}:${r.region}:${r.amount}`).sort()
      ).toEqual(values);
      if (process.env.JIUSI_TIMER_TRACE === '1')
        console.info(
          'TIMER_LEDGER',
          JSON.stringify({
            runAt,
            log,
            rows: result.rows,
            artifactRefs: files.map((f) => f.dataRef),
            ids,
          })
        );
    }
    const prior = ['A:0001:East:125', 'B:01:West:35', 'C:1:North:7'];
    await fire('succeeded', prior);
    unlinkSync(shops);
    writeFileSync(orders, ledger + 'D,01,68,3\nD,01,55,2\n');
    await fire('failed', prior);
    writeFileSync(shops, 'code,region\n01,South\n0001,East\n');
    await fire('succeeded', ['D:01:South:68']);
    expect(env.store.listRuns(job.id).map((r) => r.status)).toEqual([
      'succeeded',
      'failed',
      'succeeded',
    ]);
  } finally {
    await env.close();
    rmSync(dir, { recursive: true, force: true });
  }
}, 50000);
