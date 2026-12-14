// @vitest-environment happy-dom
import { test, expect, vi } from 'vitest';
import { act, render, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { ConfirmDialogProvider } from '../../../components/ConfirmDialog';
import { WorkspaceRoute, useActiveWorkspaceTitle } from '../../../hooks/use-workspace-title';

function Breadcrumb() {
  return <output data-testid="automation-crumb">{useActiveWorkspaceTitle('automation')}</output>;
}

const ipc = {
  on: () => () => {},
  config: { get: async () => ({ theme: 'light' }), isConfigured: async () => true },
  getSystemTheme: async () => ({ shouldUseDarkColors: false }),
};
const task = {
  id: 'one',
  name: '更新渠道周报',
  trigger: { kind: 'manual' },
  enabled: true,
  status: 'enabled',
  actionGraph: {
    version: 1,
    nodes: [
      {
        id: 'a',
        type: 'data.pipeline.run',
        enabled: true,
        label: '',
        config: { pipelineId: 'pipe', pipelineName: '汇总' },
      },
    ],
    edges: [],
  },
  updatedAt: Date.now(),
};
const run = {
  id: 'rec',
  triggerReason: 'manual',
  automationId: 'one',
  startedAt: Date.now(),
  durationMs: 71,
  artifactCount: 1,
  status: 'succeeded',
  deliveryStatus: 'skipped',
  executionSummary: { executedNodeIds: ['a'], skippedNodeIds: [] },
};
const automation = {
  list: vi.fn(async () => ({ automations: [task], groupCounts: { ungrouped: 1 } })),
  groups: { list: async () => [] },
  listActionDefinitions: async () =>
    ['data.pipeline.run', 'script.run', 'cloud.sync', 'conversation.run'].map((type) => ({ type })),
  update: vi.fn(async (_id: string, payload: { name: string }) => ({ ...task, ...payload })),
  runNow: vi.fn(async (_id: string) => run),
  listRuns: async () => [run],
  listArtifacts: async () => [{ id: 'r', kind: 'data_output', title: '周报', summary: '5 行' }],
};
vi.mock('../../data/api/data-pipeline-resources', () => ({
  loadDataPipelineResources: async () => ({
    pipelines: [{ id: 'pipe', name: '汇总' }],
    resultTables: [],
    rawTables: [],
  }),
}));
test('automation views and live controls', async () => {
  Object.defineProperty(window, 'electronAPI', {
    value: { ...ipc, platform: 'win32', automation },
    configurable: true,
  });
  const { default: i18n } = await import('../../../i18n/config');
  await i18n.changeLanguage('zh');
  const { AutomationView } = await import('../../../components/AutomationView');
  const view = render(
    <ConfirmDialogProvider>
      <Breadcrumb />
      <WorkspaceRoute.Provider value="automation">
        <AutomationView isActive />
      </WorkspaceRoute.Provider>
    </ConfirmDialogProvider>
  );
  const get = (q: string) => document.querySelector(q) as HTMLElement;
  const click = (q: string) => {
    expect(get(q), q).toBeTruthy();
    fireEvent.click(get(q));
  };
  await waitFor(() => expect(get('.au-task')).toBeTruthy());
  const crumb = () => view.getByTestId('automation-crumb').textContent;
  expect(crumb()).toBe('自动化列表');
  expect(document.body.textContent).toContain('全部自动化');
  expect(get('[role=checkbox]')).toBeFalsy();
  click('.au-section header button');
  expect(get('.au-task')).toBeFalsy();
  click('.au-section header button');
  click('.au-name');
  expect(crumb()).toBe('自动化配置');
  expect(get('.au-action')).toBeTruthy();
  expect(document.body.textContent).toContain('数据处理');
  expect(document.body.textContent).toContain('复用数据加工');
  click('.au-title');
  fireEvent.change(get('.au-editor-toolbar input'), { target: { value: '新渠道周报' } });
  fireEvent.blur(get('.au-editor-toolbar input'));
  click('[data-testid=automation-save]');
  await waitFor(() =>
    expect(automation.update).toHaveBeenCalledWith(
      'one',
      expect.objectContaining({ name: '新渠道周报' })
    )
  );
  await waitFor(() => expect(get('.au-editor-toolbar .au-tag').textContent).toBe('已保存'));
  click('[data-testid=automation-run-now]');
  await waitFor(() => expect(automation.runNow).toHaveBeenCalledWith('one'));
  click('.au-editor-toolbar button');
  click('.au-new');
  expect(crumb()).toBe('新建自动化');
  expect(get('.au-first')).toBeTruthy();
  click('.au-first button');
  expect(crumb()).toBe('选择动作');
  expect(document.querySelectorAll('.au-picker>div button')).toHaveLength(4);
  click('.au-picker>header button');
  expect(crumb()).toBe('新建自动化');
  click('.au-footer button:last-child');
  expect(crumb()).toBe('执行日志');
  await waitFor(() => expect(get('.au-details')).toBeTruthy());
  click('.au-details button');
  await waitFor(() => expect(document.body.textContent).toContain('5 行'));
  click('[role=dialog] header button');
  click('.au-footer button');
  expect(crumb()).toBe('自动化列表');
  click('.au-new');
  click('.au-first button');
  click('.au-picker>div button:nth-child(2)');
  expect(get('.au-action')).toBeTruthy();
  view.unmount();
  cleanup();
}, 30000);
test('macOS onboarding, create, edit trigger and open picker', async () => {
  Object.defineProperty(window, 'electronAPI', {
    value: {
      ...ipc,
      platform: 'darwin',
      automation: { ...automation, list: async () => ({ automations: [], groupCounts: {} }) },
    },
    configurable: true,
  });
  const { AutomationView } = await import('../../../components/AutomationView');
  const view = render(
    <ConfirmDialogProvider>
      <Breadcrumb />
      <WorkspaceRoute.Provider value="automation">
        <AutomationView isActive />
      </WorkspaceRoute.Provider>
    </ConfirmDialogProvider>
  );
  await waitFor(() => expect(view.container.querySelector('.au-mac .au-hero')).toBeTruthy());
  expect(view.getByTestId('automation-crumb').textContent).toBe('自动化引导');
  fireEvent.click(view.container.querySelector('.au-start button')!);
  expect(view.container.querySelector('[data-testid=times-editor-flush]')).toBeTruthy();
  fireEvent.click(view.container.querySelector('.au-basic .au-segments button')!);
  expect(view.container.querySelector('.au-manual')).toBeTruthy();
  fireEvent.click(view.container.querySelector('.au-first button')!);
  expect(document.querySelector('.au-mac .au-picker')).toBeTruthy();
  const { default: i18n } = await import('../../../i18n/config');
  await act(async () => {
    await i18n.changeLanguage('en');
  });
  expect(view.getByTestId('automation-crumb').textContent).toBe('Choose action');
  await act(async () => {
    await i18n.changeLanguage('zh');
  });
  view.unmount();
  cleanup();
});

test('refreshes the run lock without erasing edits or bypassing the discard prompt', async () => {
  let running = true;
  const list = async () => ({
    automations: [running ? { ...task, status: 'running', lockedRunId: run.id } : task],
    groupCounts: { ungrouped: 1 },
  });
  Object.defineProperty(window, 'electronAPI', {
    value: {
      ...ipc,
      platform: 'win32',
      automation: { ...automation, list, runNow: async () => ({ ...run, status: 'failed' }) },
    },
    configurable: true,
  });
  const { AutomationView } = await import('../../../components/AutomationView');
  const { useAppStore } = await import('../../../store');
  const renderPage = (isActive: boolean) => (
    <ConfirmDialogProvider>
      <AutomationView isActive={isActive} />
    </ConfirmDialogProvider>
  );
  const view = render(renderPage(true));
  try {
    const rename = (name: string) => {
      fireEvent.click(view.container.querySelector('.au-title')!);
      const input = view.container.querySelector('.au-editor-toolbar input')!;
      fireEvent.change(input, { target: { value: name } });
      fireEvent.blur(input);
    };
    fireEvent.click(await view.findByText(task.name));
    const runButton = view.getByTestId('automation-run-now') as HTMLButtonElement;
    expect(runButton.disabled).toBe(true);
    rename('草稿 A');
    running = false;
    view.rerender(renderPage(false));
    view.rerender(renderPage(true));
    await waitFor(() => expect(runButton.disabled).toBe(false));
    expect(view.getByText('草稿 A')).toBeTruthy();
    fireEvent.click(view.container.querySelector('.au-editor-toolbar .au-draft + button')!);
    fireEvent.click(runButton);
    await waitFor(() =>
      expect(useAppStore.getState().globalNotice?.onAction).toBeTypeOf('function')
    );
    rename('草稿 B');
    act(() => {
      useAppStore.getState().globalNotice?.onAction?.();
    });
    const cancel = await view.findByText('取消');
    fireEvent.click(cancel);
    expect(view.getByText('草稿 B')).toBeTruthy();
  } finally {
    view.unmount();
    useAppStore.getState().clearGlobalNotice();
    cleanup();
  }
});

test('pages automation sections independently and omits controls at the page limit', async () => {
  const groups = [
    { id: 'a', name: 'North' },
    { id: 'b', name: 'South' },
  ];
  const automations = [21, 20, 22].flatMap((n, i) =>
    Array.from({ length: n }, (_, j) => ({
      ...task,
      id: `${i}-${j}`,
      name: `Task ${i}-${j}`,
      groupId: groups[i]?.id ?? null,
    }))
  );
  Object.defineProperty(window, 'electronAPI', {
    configurable: true,
    value: {
      ...ipc,
      platform: 'win32',
      automation: {
        ...automation,
        list: async () => ({ automations, groupCounts: {} }),
        groups: { list: async () => groups },
      },
    },
  });
  const { AutomationView } = await import('../../../components/AutomationView');
  const view = render(
    <ConfirmDialogProvider>
      <WorkspaceRoute.Provider value="automation">
        <AutomationView isActive />
      </WorkspaceRoute.Provider>
    </ConfirmDialogProvider>
  );
  try {
    const pagers = () => [...view.container.querySelectorAll('.au-section > header .group-pager')];
    const counts = () =>
      [...view.container.querySelectorAll('.au-section')].map(
        (s) => s.querySelectorAll('.au-task').length
      );
    await waitFor(() => expect(pagers()).toHaveLength(2));
    expect(counts()).toEqual([20, 20, 20]);
    expect(view.container.querySelector('.au-list > footer button')).toBeNull();
    fireEvent.click(pagers()[0].querySelectorAll('button')[1]);
    expect(counts()).toEqual([1, 20, 20]);
    fireEvent.click(pagers()[1].querySelectorAll('button')[1]);
    expect(counts()).toEqual([1, 20, 2]);
    fireEvent.click(pagers()[0].querySelectorAll('button')[0]);
    expect(counts()).toEqual([20, 20, 2]);
  } finally {
    view.unmount();
    cleanup();
  }
});
