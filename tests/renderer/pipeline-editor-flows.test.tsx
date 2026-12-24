// @vitest-environment happy-dom
import { useAppStore } from '../../src/renderer/store';
import { within } from '@testing-library/react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import type { DataPipeline, DataPipelineWorkflow } from '../../src/shared/contracts/data';
import { ConfirmDialogProvider } from '../../src/renderer/components/ConfirmDialog';
import { PipelineEditor } from '../../src/renderer/components/data-view/data-pipelines/workflow/PipelineEditor';
import { dataClient } from '../../src/renderer/features/data/api/data-client';
import i18n from '../../src/renderer/i18n/config';

const pipeline: DataPipeline = {
  id: 'pipeline',
  name: 'Orders',
  status: 'draft',
  groupId: null,
  nodeCount: 1,
  sourcePath: null,
  sourceRawTableId: null,
  resultTable: null,
  rowCount: null,
  columnCount: null,
  error: null,
  scheduledFor: null,
  createdAt: 1,
  updatedAt: 1,
  lastRunAt: null,
};
const initial: DataPipelineWorkflow = {
  pipeline,
  edges: [],
  nodes: [
    {
      id: 'input',
      pipelineId: pipeline.id,
      type: 'input',
      label: 'Orders',
      x: 0,
      y: 0,
      config: {},
      createdAt: 1,
      updatedAt: 1,
    },
  ],
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function workbench(mode: 'empty' | 'missing' | 'invalid' | 'broken' | 'resolved') {
  const graph = {
    ...initial,
    nodes:
      mode === 'empty'
        ? []
        : initial.nodes.map((n) => ({
            ...n,
            ...(mode === 'invalid'
              ? { type: 'select' as const, config: { fields: [] } }
              : { config: { rawTableId: 'r' } }),
          })),
  };
  const item = {
    id: 'r',
    name: 'Stores',
    memberStatus: mode === 'missing' ? 'missing' : 'available',
  };
  vi.spyOn(dataClient, 'isAvailable').mockReturnValue(true);
  vi.spyOn(dataClient, 'has').mockImplementation((k) => k === 'getDashboard');
  vi.spyOn(dataClient, 'getDashboard').mockResolvedValue({
    rawTables: [item],
    resultTables: [],
  } as never);
  const load = vi.spyOn(dataClient, 'getPipelineWorkflow').mockResolvedValue(graph);
  if (mode === 'broken') load.mockRejectedValueOnce(Error('read fault'));
  const save = vi
    .spyOn(dataClient, 'savePipelineWorkflow')
    .mockImplementation(async (_id, input) => ({ ...graph, ...input }) as DataPipelineWorkflow);
  const run = vi.fn();
  const renderEditor = (id: string) => (
    <ConfirmDialogProvider>
      <PipelineEditor
        pipeline={{ ...pipeline, id }}
        resultTables={[]}
        actionId={null}
        onBack={vi.fn()}
        onRun={run}
        onWorkflowSaved={vi.fn()}
      />
    </ConfirmDialogProvider>
  );
  const view = render(renderEditor(pipeline.id));
  await act(async () => {});
  return { load, save, run, graph, view, renderEditor };
}
const word = (k: string) => String(i18n.t('data.workflow.' + k));
async function editorButton(key: string) {
  const b = await screen.findByRole('button', { name: word(key) });
  fireEvent.click(b);
}
it('画布：读取异常可重试，未载入的画布不允许生成或保存', async () => {
  const p = await workbench('broken');
  expect(await screen.findByText(/read fault/)).toBeTruthy();
  await editorButton('aiGenerate');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(p.save).not.toHaveBeenCalled();
  expect(p.run).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: i18n.t('common.retry') }));
  await screen.findByTestId('workflow-canvas-toolbar');
  expect(p.load).toHaveBeenCalledTimes(2);
  expect(screen.queryByText(/read fault/)).toBeNull();
});
it('画布：空白引导导入空 DSL，显示错误，取消后仍空白', async () => {
  const p = await workbench('empty');
  const entry = () => screen.getByText(i18n.t('jade.dsl'));
  fireEvent.click(entry());
  const modal = within(await screen.findByRole('dialog', { name: word('importDsl') }));
  await editorButton('applyDsl');
  expect(screen.getByRole('dialog').querySelector('.text-error')?.textContent?.trim()).toBeTruthy();
  fireEvent.click(modal.getByRole('button', { name: i18n.t('common.cancel') }));
  expect(entry()).toBeTruthy();
  expect(p.save).not.toHaveBeenCalled();
  expect(p.run).not.toHaveBeenCalled();
});
it('画布：未选字段试运行被拦截，错误卡可点击定位；不调用执行', async () => {
  const p = await workbench('invalid');
  fireEvent.click(screen.getByTestId('pipeline-trial-run'));
  const locate = await screen.findByRole('button', { name: /Locate issue/ });
  fireEvent.click(locate);
  expect(screen.getByTestId('workflow-canvas-toolbar').textContent).toContain('Orders');
  fireEvent.click(screen.getByRole('button', { name: /Dismiss|Close/ }));
  expect(screen.queryByRole('button', { name: /Locate issue/ })).toBeNull();
  expect(p.run).not.toHaveBeenCalled();
  expect(p.save).not.toHaveBeenCalled();
});
it('画布：AI 生成窗口按 Esc 关闭不发起请求，不替换草稿', async () => {
  const p = await workbench('empty');
  await editorButton('aiGenerate');
  const dialog = await screen.findByRole('dialog');
  fireEvent.keyDown(dialog, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByText(i18n.t('jade.dsl'))).toBeTruthy();
  expect(p.save).not.toHaveBeenCalled();
});
it('画布：说明窗口展示当前节点，关闭无变更', async () => {
  const p = await workbench('resolved');
  fireEvent.keyDown(screen.getByRole('button', { name: i18n.t('data.actions.more') }), {
    key: 'Enter',
  });
  fireEvent.click(await screen.findByRole('menuitem', { name: word('explainTitle') }));
  const dialog = await screen.findByRole('dialog');
  expect(dialog.textContent).toContain('Orders');
  fireEvent.keyDown(dialog, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(p.save).not.toHaveBeenCalled();
  expect(p.run).not.toHaveBeenCalled();
});
it('画布：明确允许缺失源以后消除告警，手动保存只改对应输入标记', async () => {
  const p = await workbench('missing');
  const banner = await screen.findByTestId('pipeline-missing-member-banner');
  expect(banner.textContent).toContain('Stores');
  fireEvent.click(within(banner).getByRole('button'));
  expect(screen.getByTestId('input-allow-missing-member')).toBeTruthy();
  fireEvent.click(screen.getByTestId('input-allow-missing-member'));
  expect(screen.queryByTestId('pipeline-missing-member-banner')).toBeNull();
  expect(p.save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: i18n.t('common.save') }));
  await waitFor(() => expect(p.save).toHaveBeenCalledOnce());
  expect(p.save.mock.calls[0][1].nodes[0].config).toMatchObject({
    rawTableId: 'r',
    allowMissingSourceMember: true,
  });
  expect(p.run).not.toHaveBeenCalled();
});
it('画布：切回已修改加工，取消加载保留修改，确认后才从磁盘接口读取', async () => {
  const p = await workbench('missing');
  fireEvent.click(
    within(await screen.findByTestId('pipeline-missing-member-banner')).getByRole('button')
  );
  fireEvent.click(screen.getByTestId('input-allow-missing-member'));
  p.load.mockResolvedValue({ ...p.graph, nodes: [] });
  const prior = useAppStore.getState().mainView;
  try {
    act(() => useAppStore.setState({ mainView: 'automation' as never }));
    act(() => useAppStore.setState({ mainView: 'data' }));
    await editorButton('loadSavedVersion');
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: i18n.t('common.cancel'),
      })
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(p.load).toHaveBeenCalledTimes(2);
    await editorButton('loadSavedVersion');
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', {
        name: word('loadSavedVersion'),
      })
    );
    expect(await screen.findByText(i18n.t('jade.dsl'))).toBeTruthy();
    expect(p.load).toHaveBeenCalledTimes(3);
    expect(p.save).not.toHaveBeenCalled();
  } finally {
    cleanup();
    useAppStore.setState({ mainView: prior });
  }
});
it('画布：切换加工后旧的延迟读取不能覆盖当前画布', async () => {
  const p = await workbench('resolved');
  let finish!: (w: DataPipelineWorkflow) => void;
  p.load
    .mockImplementationOnce(
      () =>
        new Promise((r) => {
          finish = r;
        })
    )
    .mockResolvedValueOnce({ ...p.graph, nodes: [] });
  p.view.rerender(p.renderEditor('slow'));
  p.view.rerender(p.renderEditor('empty'));
  expect(await screen.findByText(i18n.t('jade.dsl'))).toBeTruthy();
  await act(async () => finish(p.graph));
  expect(screen.queryByText(i18n.t('jade.dsl'))).toBeTruthy();
  expect(p.save).not.toHaveBeenCalled();
});
