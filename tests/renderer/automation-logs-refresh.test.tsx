// @vitest-environment happy-dom
import { fireEvent, render, screen, waitFor, cleanup } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import i18n from './i18n-test';
import { SettingsSchedule } from '../../src/renderer/components/settings/SettingsSchedule';
import type { Automation } from '../../src/shared/automation/types';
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

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  await i18n.changeLanguage('en');
});
it('S07：U1008 设置页进入日志，刷新读到新失败，保留原文且不触发执行', async () => {
  await i18n.changeLanguage('zh');
  const runs = [
    {
      executionSummary: {
        tables: [],
        executedNodeIds: [],
        skippedNodeIds: [],
        steps: [
          {
            nodeId: 'step',
            type: 'data.pipeline.run',
            status: 'failed',
            startedAt: 1798061037849,
            finishedAt: 1798061038009,
            durationMs: 160,
            error:
              'Expect failed at node 82c46cb5_63a0_45c4_9836_b0a46f25e0c3__n3: 2 of 3 row(s) violate the assertion; unique [ticket]',
          },
        ],
      },
      id: 'a4801b99-e301-49d0-a06b-a0b63e4de52d',
      automationId: 'c4a7b17e-b7c1-486c-925e-32d3767c0213',
      status: 'failed',
      triggerReason: 'manual',
      queuedAt: null,
      startedAt: 1798061037847,
      finishedAt: 1798061038009,
      durationMs: 162,
      error:
        'Expect failed at node 82c46cb5_63a0_45c4_9836_b0a46f25e0c3__n3: 2 of 3 row(s) violate the assertion; unique [ticket]',
      artifactCount: 0,
      deliveryStatus: 'skipped',
      createdSessionId: null,
      createdAt: 1798061037847,
    },
    {
      executionSummary: {
        tables: [],
        executedNodeIds: [],
        skippedNodeIds: [],
        steps: [
          {
            nodeId: 'step',
            type: 'data.pipeline.run',
            status: 'failed',
            startedAt: 1798061038108,
            finishedAt: 1798061038345,
            durationMs: 237,
            error:
              'Expect failed at node 82c46cb5_63a0_45c4_9836_b0a46f25e0c3__n4: 1 of 3 row(s) violate the assertion; check [amount] > 0',
          },
        ],
      },
      id: '7f40f66b-4ce3-4bda-828f-2101ab98360f',
      automationId: 'c4a7b17e-b7c1-486c-925e-32d3767c0213',
      status: 'failed',
      triggerReason: 'manual',
      queuedAt: null,
      startedAt: 1798061038103,
      finishedAt: 1798061038345,
      durationMs: 242,
      error:
        'Expect failed at node 82c46cb5_63a0_45c4_9836_b0a46f25e0c3__n4: 1 of 3 row(s) violate the assertion; check [amount] > 0',
      artifactCount: 0,
      deliveryStatus: 'skipped',
      createdSessionId: null,
      createdAt: 1798061038103,
    },
    {
      executionSummary: {
        tables: [],
        executedNodeIds: [],
        skippedNodeIds: [],
        steps: [
          {
            nodeId: 'step',
            type: 'data.pipeline.run',
            status: 'failed',
            startedAt: 1798061038462,
            finishedAt: 1798061038670,
            durationMs: 208,
            error:
              'Expect failed at node 82c46cb5_63a0_45c4_9836_b0a46f25e0c3__n5: row count 1 does not satisfy rows >= 2',
          },
        ],
      },
      id: '902900d2-69d3-44c7-a5ff-fb92e5451483',
      automationId: 'c4a7b17e-b7c1-486c-925e-32d3767c0213',
      status: 'failed',
      triggerReason: 'manual',
      queuedAt: null,
      startedAt: 1798061038454,
      finishedAt: 1798061038670,
      durationMs: 216,
      error:
        'Expect failed at node 82c46cb5_63a0_45c4_9836_b0a46f25e0c3__n5: row count 1 does not satisfy rows >= 2',
      artifactCount: 0,
      deliveryStatus: 'skipped',
      createdSessionId: null,
      createdAt: 1798061038454,
    },
  ];
  const task: Automation = {
    description: null,
    projectId: null,
    delivery: null,
    id: runs[0].automationId,
    name: 'Job',
    groupId: null,
    trigger: { kind: 'manual', timezone: 'UTC' },
    createdAt: 1,
    updatedAt: 1,
    actionGraph: { version: 1, nodes: [], edges: [] },
    enabled: true,
    status: 'enabled',
    lastError: null,
    lastRunAt: null,
    lastRunStatus: null,
    nextRunAt: null,
    lockedRunId: null,
    concurrencyPolicy: { overlapPolicy: 'skip' },
    failurePolicy: {
      disableOnFailure: false,
      notifyOnFailure: false,
      retry: { enabled: false, maxAttempts: 0, backoffMs: 60000 },
    },
  };

  const runNow = vi.fn();
  let cursor = 0;
  const list = vi.fn(async () => ({ automations: [task], groupCounts: {} }));
  const listRuns = vi.fn(async (id: string, options: unknown) => {
    expect(id).toBe(task.id);
    expect(options).toEqual({ limit: 20, status: 'all' });
    return [runs[cursor]];
  });
  vi.stubGlobal('electronAPI', {
    automation: {
      list,
      listRuns,
      runNow,
      groups: { list: async () => [] },
      listActionDefinitions: async () => [],
    },
  });
  render(<SettingsSchedule isActive />);
  fireEvent.click(screen.getByRole('button', { name: String(i18n.t('automationUI.logs')) }));
  await screen.findByText(runs[0].error);
  expect(screen.getAllByText(/重复键/).length).toBeGreaterThan(0);
  for (const [idx, reason] of [
    [1, /条件不满足/],
    [2, /行数校验失败/],
  ] as const) {
    const before = listRuns.mock.calls.length;
    const tasksBefore = list.mock.calls.length;
    cursor = idx;
    fireEvent.click(screen.getByRole('button', { name: String(i18n.t('common.refresh')) }));
    await waitFor(() => expect(screen.queryByText(runs[idx].error)).toBeTruthy());
    expect(list.mock.calls.length).toBeGreaterThan(tasksBefore);
    expect(listRuns.mock.calls.length).toBeGreaterThan(before);
    expect(screen.getAllByText(reason).length).toBeGreaterThan(0);
    expect(screen.queryByText(runs[idx - 1].error)).toBeNull();
  }
  expect(runNow).not.toHaveBeenCalled();
});
