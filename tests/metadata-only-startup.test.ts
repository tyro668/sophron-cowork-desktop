import { afterEach, expect, it, vi } from 'vitest';
import Database from 'better-sqlite3';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrateMainSchema, type DatabaseInstance } from '../src/main/db/database';
import { createAutomationStore } from '../src/main/automation/automation-store';
import { AutomationService } from '../src/main/automation/automation-service';
import { AutomationRunner } from '../src/main/automation/automation-runner';
import { AutomationActionRegistry } from '../src/main/automation/automation-action-registry';
import { createDataPipelineStore } from '../src/main/data/data-pipeline-store';

const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup();
  cleanups.length = 0;
});
function fixture(maxConcurrentRuns = 4) {
  const raw = new Database(':memory:');
  cleanups.push(() => {
    raw.close();
  });
  migrateMainSchema(raw);
  const store = createAutomationStore({ raw } as DatabaseInstance);
  const registry = new AutomationActionRegistry();
  const execute = vi.fn(async (_config: Record<string, unknown>) => ({}));
  registry.register({
    type: 'test',
    title: 'test',
    category: 'data',
    icon: 'table',
    version: 1,
    defaultConfig: {},
    configSchema: { type: 'object', properties: {} },
    execute,
  });
  const runner = new AutomationRunner({ store, registry, maxConcurrentRuns });
  const service = new AutomationService({ store, registry, runner });
  const create = (id: string, runOnChange = true) =>
    service.create({
      name: id,
      trigger: { kind: 'manual', timezone: 'UTC' },
      outputBindings: [{ resultTableId: id, runOnChange }],
      actionGraph: {
        version: 1,
        edges: [],
        nodes: [{ id: 'node', type: 'test', enabled: true, config: {} }],
      },
    });
  return { raw, store, service, create, execute };
}
it('readiness only after reopening pauses legacy generated cloud-table writes while retaining their targets', async () => {
  const f = fixture();
  const directory = mkdtempSync(join(tmpdir(), 'generated-output-migration-'));
  const path = join(directory, 'data.duckdb');
  let data = createDataPipelineStore(path, { metadataDb: { raw: f.raw } as DatabaseInstance });
  cleanups.push(async () => {
    await data.close();
    rmSync(directory, { recursive: true, force: true });
  });
  await data.getDashboard();
  const legacy = f.store.create({
    name: 'Legacy process',
    trigger: { kind: 'daily', times: ['09:00'], timezone: 'UTC' },
    actionGraph: {
      version: 1,
      edges: [],
      nodes: [
        {
          id: 'n',
          type: 'cloud.table.process',
          enabled: true,
          config: {
            pipelineId: 'pipeline',
            output: {
              location: 'cloud',
              targetTableId: 'analysis-table',
              localResultTableId: 'local-output',
            },
          },
        },
      ],
    },
  });
  f.raw.prepare('DELETE FROM data_schema_migrations WHERE version = 10').run();
  await data.close();
  data = createDataPipelineStore(path, { metadataDb: { raw: f.raw } as DatabaseInstance });
  await data.initializeMetadata();
  const migrated = f.store.get(legacy.id)!;
  expect(migrated.status).toBe('paused');
  expect(migrated.nextRunAt).toBeNull();
  expect(migrated.actionGraph).toEqual(legacy.actionGraph);
  expect(migrated.lastError).toBe('schedule.cloudSync.useOutputAction');
});
