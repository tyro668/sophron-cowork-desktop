import { expect, it } from 'vitest';
import Database from 'better-sqlite3';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrateMainSchema } from '../../src/main/db/database';
import { createAutomationStore } from '../../src/main/automation/automation-store';
import { AutomationService } from '../../src/main/automation/automation-service';
import { AutomationRunner } from '../../src/main/automation/automation-runner';
import { createDefaultAutomationActionRegistry } from '../../src/main/automation/default-actions';
import { createDataPipelineStore } from '../../src/main/data/data-pipeline-store';
import { jflowTestWorkflow } from '../helpers/jflow-test-workflow';

it('runs against the chosen local file version, stops on missing input, and recovers', async () => {
  const root = fs.mkdtempSync(join(tmpdir(), 'pipeline-inputs-'));
  const dbPath = join(root, 'store.duckdb');
  const path = join(root, 'orders.csv');
  fs.writeFileSync(
    path,
    'order_id,status,channel\nW014,paid,\nW015,cancelled,web\nW016,paid,retail\nW017,paid,web\n'
  );
  const raw = new Database(':memory:');
  migrateMainSchema(raw);
  const store = createAutomationStore({ raw } as never);
  const data = createDataPipelineStore(dbPath);
  const sent: number[] = [];
  const registry = createDefaultAutomationActionRegistry({
    automationStore: store,
    dataPipelineStore: data,
    sessionManager: {} as never,
    dataCommandService: {
      async syncResultTableToCloud(id: string) {
        sent.push((await data.previewBoundTable('result', id)).rowCount);
        return { fileId: 'mock', fileName: 'orders.csv', version: 1, writeMode: 'replace' };
      },
    } as never,
  });
  const runner = new AutomationRunner({ store, registry });
  const service = new AutomationService({ store, registry, runner });
  try {
    const created = await data.createRawSource({ sourcePath: path, buildMode: 'single' });
    const table = created.tables[0];
    const p = await data.createPipeline({ name: 'Orders' });
    const { nodes, edges } = jflowTestWorkflow(`source orders = @id('local:raw/${table.id}')

orders
  | where [status] = 'paid'
  | fill [channel] with 'unknown'
  | select [order_id], [channel]
  | write @new('out')
`);
    const output = await data.createResultTable({ name: 'weekly_result' });
    await data.savePipelineWorkflow(p.id, {
      nodes: nodes.map((n) =>
        n.type === 'output'
          ? { ...n, config: { outputResultTableId: output.id, mode: 'replace' } }
          : n
      ),
      edges,
    });
    const timezone = 'Asia/Shanghai';

    const createJob = (inputVersion?: string, outputMode = 'persisted') =>
      service.create({
        name: inputVersion ?? 'default',
        enabled: true,
        trigger: { kind: 'manual', timezone },
        actionGraph: {
          version: 1,
          edges: [],
          nodes: [
            {
              id: 'step',
              type: 'data.pipeline.run',
              enabled: true,
              config: { pipelineId: p.id, outputMode, inputVersion },
            },
          ],
        },
      });
    const latest = createJob();
    const imported = createJob('imported');
    const preview = () => data.previewBoundTable('result', output.id);
    expect((await service.runNow(latest.id))?.status).toBe('succeeded');
    const saved = (await preview()).rows;
    expect(saved).toHaveLength(3);
    expect(saved).toContainEqual({ order_id: 'W014', channel: 'unknown' });
    fs.appendFileSync(path, 'W024,paid,web\n');
    const persisted = (await service.runNow(imported.id))!;
    expect(persisted.status).toBe('succeeded');
    expect((await preview()).rows).toEqual(saved);
    const [artifact] = store.listArtifacts(persisted.id);
    expect(artifact.dataRef).toEqual({ kind: 'result_table', id: output.id });
    const temporary = createJob('latest', 'temporary');
    const trial = (await service.runNow(temporary.id))!;
    expect(trial.status).toBe('succeeded');
    const [summary] = store.listArtifacts(trial.id);
    expect(summary.summary).toMatch(/(Temporary run|临时执行).*4 rows, 2 columns/);
    expect(summary.dataRef).toBeUndefined();
    const payload = raw
      .prepare('SELECT payload_json FROM automation_artifacts WHERE id = ?')
      .get(summary.id) as { payload_json: string };
    expect(JSON.parse(payload.payload_json).dataRef).toBeNull();
    expect((await preview()).rows).toEqual(saved);
    expect(store.listArtifacts(persisted.id)[0].dataRef).toEqual(artifact.dataRef);
    // A sync pinned to the saved table must not bypass the missing trial
    // dataRef. A transitive dependency is sufficient even with onFailure=continue.
    const sync = {
      id: 'upload',
      type: 'cloud.sync',
      enabled: true,
      config: {
        direction: 'output',
        type: 'drive_file',
        spaceId: 'mock',
        projectId: 'test',
        resultTableId: output.id,
        writeMode: 'create',
      },
      failurePolicy: { onFailure: 'continue' as const, emitErrorArtifact: false },
    };
    const previewNode = {
      id: 'preview',
      type: 'data.raw.preview',
      enabled: true,
      config: { rawTableId: table.id },
    };
    const uploadGraph = {
      version: 1 as const,
      nodes: [...temporary.actionGraph.nodes, previewNode, sync],
      edges: [
        { id: 'first', sourceNodeId: 'step', targetNodeId: 'preview' },
        { id: 'next', sourceNodeId: 'preview', targetNodeId: 'upload' },
      ],
    };
    service.update(temporary.id, { actionGraph: uploadGraph });
    expect(await service.runTriggered(temporary.id, 'timer')).toMatchObject({
      status: 'failed',
      error: expect.stringContaining('E_TEMPORARY_OUTPUT_SYNC'),
      executionSummary: { executedNodeIds: ['step', 'preview'] },
    });
    expect(sent).toEqual([]);
    expect((await preview()).rows).toEqual(saved);
    // The reader must be stopped before a second pipeline can materialize a
    // stale copy. Its destination starts empty and must remain untouched.
    const derived = await data.createPipeline({ name: 'Downstream' });
    const copy = await data.createResultTable({ name: 'weekly_copy' });
    const g = jflowTestWorkflow(`source x = @id('local:result/${output.id}')
x | select [order_id] | write @new('copy')`);
    await data.savePipelineWorkflow(derived.id, {
      nodes: g.nodes.map((n) =>
        n.type === 'output'
          ? { ...n, config: { outputResultTableId: copy.id, mode: 'replace' } }
          : n
      ),
      edges: g.edges,
    });
    const initial = await data.getResultTableRecord(copy.id);
    const middle = {
      id: 'preview',
      type: 'data.pipeline.run',
      enabled: true,
      failurePolicy: { onFailure: 'continue' as const, emitErrorArtifact: false },
      config: { pipelineId: derived.id, inputVersion: 'imported', outputMode: 'persisted' },
    };
    service.update(temporary.id, {
      actionGraph: {
        ...uploadGraph,
        nodes: [
          ...temporary.actionGraph.nodes,
          middle,
          { ...sync, config: { ...sync.config, resultTableId: copy.id } },
        ],
      },
    });
    expect(await service.runNow(temporary.id)).toMatchObject({
      status: 'failed',
      error: expect.stringContaining('E_TEMPORARY_OUTPUT_READ'),
      executionSummary: { executedNodeIds: ['step'] },
    });
    expect(await data.getResultTableRecord(copy.id)).toEqual(initial);
    expect(sent).toEqual([]);
    // An independent branch may still export the explicitly selected saved table.
    service.update(temporary.id, { actionGraph: { ...uploadGraph, edges: [] } });
    expect((await service.runNow(temporary.id))?.status).toBe('succeeded');
    expect(sent).toEqual([3]);
    service.update(latest.id, {
      actionGraph: { ...uploadGraph, nodes: [...latest.actionGraph.nodes, previewNode, sync] },
    });
    const refreshed = (await service.runNow(latest.id))!;
    expect(sent).toEqual([3, 4]);
    expect(refreshed.status).toBe('succeeded');
    expect(store.listArtifacts(refreshed.id)[0].dataRef).toEqual(artifact.dataRef);
    expect(store.listArtifacts(trial.id)[0].dataRef).toBeUndefined();
    expect((await preview()).rows).toContainEqual(expect.objectContaining({ order_id: 'W024' }));
    // A successful, causally later write of this exact table lifts the guard.
    service.update(temporary.id, {
      actionGraph: {
        ...uploadGraph,
        nodes: [
          ...temporary.actionGraph.nodes,
          {
            ...middle,
            config: { pipelineId: p.id, outputMode: 'persisted', inputVersion: 'latest' },
          },
          sync,
        ],
      },
    });
    expect((await service.runNow(temporary.id))?.status).toBe('succeeded');
    expect(sent).toEqual([3, 4, 4]);
    fs.renameSync(path, path + '.offline');
    expect((await service.runNow(latest.id))?.status).toBe('failed');
    expect((await preview()).rowCount).toBe(4);
    fs.renameSync(path + '.offline', path);
    expect((await service.runNow(latest.id))?.status).toBe('succeeded');
  } finally {
    await data.close();
    raw.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
