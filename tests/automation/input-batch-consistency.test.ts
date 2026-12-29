import { expect, it } from 'vitest';
import { mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';

import { AutomationService } from '../../src/main/automation/automation-service';
import { AutomationRunner } from '../../src/main/automation/automation-runner';
import { AutomationScheduler } from '../../src/main/automation/automation-scheduler';
import { createDefaultAutomationActionRegistry } from '../../src/main/automation/default-actions';
import { createDataPipelineStore } from '../../src/main/data/data-pipeline-store';
import { jflowTestWorkflow } from '../helpers/jflow-test-workflow';
import { openDatabase } from '../../src/main/db/database';
import { createAutomationStore } from '../../src/main/automation/automation-store';

import * as XLSX from '../../src/main/utils/xlsx';

const defaults = 'code,region\n0001,East\n01,West\n1,North\n';
const updated = 'code,region\n0001,South\n01,Central\n1,North\n';
// One disk-backed harness for the four cross-task regression matrices.
const faults = ['lost-sheet', 'lost-csv', 'timer-csv', 'header-csv'];
it.each([
  ...faults.map((fault) => ({ mode: 'duck', fault })),
  ...faults.map((fault) => ({ mode: 'sqlite', fault })),
  ...['lost-csv', 'timer-csv', 'timer-A', 'order-xlsx-first', 'order-csv-first'].map((fault) => ({
    mode: 'separate',
    fault,
  })),
  ...['duck', 'sqlite'].map((mode) => ({ mode, fault: 'detach' })),
])(
  'reopening $mode: refresh failure must not mix inputs ($fault)',
  async ({ mode, fault }) => {
    const independent = mode === 'separate';
    const dir = mkdtempSync(join(tmpdir(), 'qa11-'));
    const file = join(dir, 'months.xlsx'),
      shops = join(dir, 'shops.csv');
    function write(stage: string) {
      const b = XLSX.utils.book_new();
      const prices = stage === 'initial' ? ['12.75', '7.15', '0.10'] : ['41.01', '14.99', '0.05'];
      const header = ['ticket', 'code', 'amount'];
      XLSX.utils.book_append_sheet(
        b,
        XLSX.utils.aoa_to_sheet([header, ['A', '0001', prices[0]], ['B', '01', prices[1]]]),
        'March'
      );
      if (stage !== 'lost-sheet')
        XLSX.utils.book_append_sheet(
          b,
          XLSX.utils.aoa_to_sheet([['Region report'], header, ['C', '1', prices[2]]]),
          'April'
        );
      XLSX.utils.book_append_sheet(
        b,
        XLSX.utils.aoa_to_sheet([header, ['D', '01', '9999']]),
        'Ignore'
      );
      XLSX.writeFile(b, file);
      if (stage === 'lost-csv') unlinkSync(shops);
      else
        writeFileSync(
          shops,
          stage === 'initial'
            ? defaults
            : stage === 'header-csv'
              ? 'different,place\n0001,South\n'
              : updated
        );
    }
    function open() {
      const db = openDatabase(join(dir, 'jobs.sqlite'));
      const data = createDataPipelineStore(
        join(dir, 'workspace.duckdb'),
        mode === 'duck' ? undefined : { metadataDb: db }
      );
      const store = createAutomationStore(db);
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
      write('initial');
      const o = (
        await env.data.createRawSource({
          sourcePath: file,
          buildMode: 'excel_merge_sheets',
          sheets: ['March', 'April'],
          mergeHeaderRows: { March: 1, April: 2 },
          fieldStrategy: 'all_text',
          tableName: 'Orders',
        })
      ).tables[0];
      const s = (
        await env.data.createRawSource({
          sourcePath: shops,
          buildMode: 'single',
          fieldStrategy: 'all_text',
        })
      ).tables[0];
      const flow = await env.data.createPipeline({ name: 'Monthly Reconciliation' }),
        dest = await env.data.createResultTable({ name: 'ledger' });
      const graph = jflowTestWorkflow(`source orders = @id('local:raw/${o.id}')
source stores = @id('local:raw/${s.id}')
orders | cast [amount] as decimal(12,2) on_error: null
 | check unique [ticket]
 | check [amount] > 0
 | lookup stores on [code] get [region]
 | check coalesce([region], '') != ''
 | sort [ticket]
 | select [ticket], [code], [region], [amount]
 | write @new('ledger')`);
      const ins = graph.nodes.map((x, i) => (x.type === 'input' ? i : -1)).filter((i) => i >= 0);
      expect(ins).toHaveLength(2);
      const [i, j] = ins;
      if (fault === 'order-csv-first')
        [graph.nodes[i], graph.nodes[j]] = [graph.nodes[j], graph.nodes[i]];
      await env.data.savePipelineWorkflow(flow.id, {
        nodes: graph.nodes.map((n) =>
          n.type === 'output'
            ? { ...n, config: { outputResultTableId: dest.id, mode: 'replace' } }
            : n
        ),
        edges: graph.edges,
      });
      const stored = await env.data.getPipelineWorkflow(flow.id);
      const order = stored.nodes
        .filter((n) => n.type === 'input')
        .map((n) => {
          const ref = JSON.stringify(n.config);
          return ref.includes(o.id) ? 'xlsx' : ref.includes(s.id) ? 'csv' : 'other';
        });
      expect(order).toEqual(fault === 'order-csv-first' ? ['csv', 'xlsx'] : ['xlsx', 'csv']);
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
              config: { pipelineId: flow.id, inputVersion: 'latest', outputMode: 'persisted' },
            },
            {
              id: 'read',
              type: 'data.result.preview',
              enabled: true,
              config: { resultTableId: dest.id, limit: 10 },
            },
          ],
          edges: [{ id: 'edge', sourceNodeId: 'step', targetNodeId: 'read' }],
        },
      });
      const timer = fault === 'timer-csv';
      const otherFlow = independent
        ? await env.data.createPipeline({ name: 'Independent dashboard' })
        : flow;
      const otherDest = independent ? await env.data.createResultTable({ name: 'ledgerB' }) : dest;
      if (independent)
        await env.data.savePipelineWorkflow(otherFlow.id, {
          nodes: graph.nodes.map((n) =>
            n.type === 'output'
              ? { ...n, config: { outputResultTableId: otherDest.id, mode: 'replace' } }
              : n
          ),
          edges: graph.edges,
        });
      const graphB = structuredClone(job.actionGraph);
      graphB.nodes[0].config.inputVersion = 'imported';
      graphB.nodes[0].config.pipelineId = otherFlow.id;
      graphB.nodes[1].config.resultTableId = otherDest.id;
      const alternate = env.service.create({
        name: 'B imported',
        enabled: false,
        trigger: { kind: 'manual', timezone: 'Asia/Shanghai' },
        actionGraph: graphB,
        delivery: null,
        failurePolicy: job.failurePolicy,
      });
      const normalize = (rows: Record<string, unknown>[]) =>
        rows.map((r) => [r.ticket, r.code, r.region, Number(r.amount).toFixed(2)].join('/')).sort();
      const before = ['A/0001/East/12.75', 'B/01/West/7.15', 'C/1/North/0.10'];
      const complete = ['A/0001/South/41.01', 'B/01/Central/14.99', 'C/1/North/0.05'];

      async function fire(stage: string, id: string) {
        const onTimer = (timer && stage === 'B') || (fault === 'timer-A' && stage === 'A2');
        const runAt = Date.now() + 1300;
        if (onTimer)
          env.service.update(id, {
            trigger: { kind: 'once', runAt, timezone: 'Asia/Shanghai' },
            enabled: true,
          });
        await restart();
        if (onTimer) {
          env.scheduler.start();
          while (Date.now() < runAt + 12000) {
            const l = env.store.listRuns(id)[0];
            if (l?.finishedAt && l.triggerReason === 'timer' && !env.store.get(id)?.lockedRunId)
              break;
            await sleep(40);
          }
          env.scheduler.stop();
        } else await env.service.runNow(id);
        await restart();
        const log = env.store.listRuns(id)[0];
        const state = env.store.get(id)!;
        const files = env.store.listArtifacts(log.id);
        const preview = files.find((x) => x.sourceNodeId === 'read');
        const previewRows = preview ? normalize(JSON.parse(preview.content!)) : [];
        const results = normalize(
          (await env.data.previewBoundTable('result', stage === 'B' ? otherDest.id : dest.id)).rows
        );
        expect(state.actionGraph.nodes[0].config.inputVersion).toBe(
          stage === 'B' ? 'imported' : 'latest'
        );
        expect(state.lockedRunId).toBeNull();
        expect(log.deliveryStatus).toBe('skipped');
        expect(log.triggerReason).toBe(onTimer ? 'timer' : 'manual');
        if (log.status === 'succeeded') expect(previewRows).toEqual(results);
        else expect(files).toHaveLength(0);
        return { log, results };
      }
      const a = await fire('A1', job.id);
      expect(a.results).toEqual(before);
      expect(a.log.status).toBe('succeeded');
      write(
        fault === 'detach'
          ? 'lost-sheet'
          : fault === 'lost-sheet' || fault === 'header-csv'
            ? fault
            : 'lost-csv'
      );
      const bad = await fire('A2', job.id);
      const b = await fire('B', alternate.id);
      if (fault === 'detach') {
        await env.data.updateRawTable({ id: s.id, config: s.inputConfig });
        await restart();
        await expect(env.data.runPipeline(flow.id, { refreshLocalInputs: false })).rejects.toThrow(
          /April/
        );
        await expect(env.data.runPipeline(flow.id)).rejects.toThrow(/April/);
        await expect(env.data.runPipeline(flow.id, { outputMode: 'temporary' })).rejects.toThrow(
          /April/
        );
        expect(normalize((await env.data.previewBoundTable('result', dest.id)).rows)).toEqual(
          before
        );
      }
      write('restored');
      const end = await fire('A3', job.id);
      expect(end.results).toEqual(complete);
      expect(end.log.status).toBe('succeeded');
      expect(bad.log.status).toBe('failed');
      expect(b.log.status).toBe('succeeded');
      if (independent) {
        expect(flow.id).not.toBe(otherFlow.id);
        expect(dest.id).not.toBe(otherDest.id);
      }
      expect(bad.results).toEqual(before);
      expect(b.results).toEqual(before);
    } finally {
      await env.close();
      rmSync(dir, { recursive: true, force: true });
    }
  },
  45000
);
