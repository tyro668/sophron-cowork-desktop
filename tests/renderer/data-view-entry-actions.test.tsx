// @vitest-environment happy-dom
vi.mock('@glideapps/glide-data-grid', async (imp) => ({
  ...(await imp()),
  default: ({
    getCellContent,
    rows,
  }: {
    rows: number;
    getCellContent: (cell: [number, number]) => { displayData: string };
  }) => (rows ? <output>{getCellContent([0, 0]).displayData}</output> : null),
}));
import { render, fireEvent, screen, act, cleanup } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import i18n from './i18n-test';
import { EMPTY_DASHBOARD } from '../../src/renderer/features/data/model/types';
import { ConfirmDialogProvider } from '../../src/renderer/components/ConfirmDialog';
import { DataViewPage } from '../../src/renderer/features/data/pages/DataViewPage';

import { within, waitFor } from '@testing-library/react';
import { afterEach } from 'vitest';
import { useAppStore as store } from '../../src/renderer/store';
const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el);
  });
};
const s = screen;
async function ready(tab: string) {
  const pipeline = {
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
  const initial = {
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
        config: { rawTableId: 'raw' },
        createdAt: 1,
        updatedAt: 1,
      },
    ],
  };

  const raw = {
    id: 'raw',
    name: '门店月报',
    inputConfig: {
      sourceKind: 'excel',
      headerMode: 'auto',
      sheetNames: [],
      dataProcessing: { strategy: 'auto' },
    },
    sourceKind: 'excel',
    sourcePath: '/qa/month.xlsx',
    rowCount: 2,
    columnCount: 2,
    relatedPipelineNames: [],
    createdAt: 1,
    updatedAt: 1,
  };
  const result = { ...raw, id: 'out', name: '对账结果', columns: [] };
  const data = {
    pipeline,
    getPipelineWorkflow: async () => initial,
    savePipelineWorkflow: vi.fn(),
    generatePipelineFromRequirement: vi.fn(),
    getAppConfig: async () => ({}),
    getDashboard: async () => ({
      ...EMPTY_DASHBOARD,
      pipelines: [{ ...pipeline, name: '已有任务', id: 'hist' }],
      totalPipelines: 1,
      rawTables: [raw],
      totalRawTables: 1,
      resultTables: [result],
      totalResultTables: 1,
    }),
    listRawSources: async () => [],
    createResultTable: vi.fn().mockRejectedValue(Error('out-conflict')),
    createPipeline: vi.fn().mockRejectedValue(Error('flow-conflict')),
    runPipelineWithDiagnostics: vi
      .fn()
      .mockResolvedValue({ pipeline, nodeStats: [], failure: { message: 'qa-source-missing' } }),
    previewRawTable: vi.fn().mockResolvedValue({
      columns: ['ticket'],
      rows: [{ ticket: '0001' }],
      totalRows: 1,
      offset: 0,
      limit: 50,
      fileCount: 1,
    }),
    aiGeneratePipeline: vi.fn(),
    updateResultTable: vi.fn(),
  };
  vi.stubGlobal('electronAPI', {
    automation: { list: async () => [] },
    data: new Proxy(data, {
      has: () => true,
      get: (o, p) => (p in o ? Reflect.get(o, p) : async () => []),
    }),
  });
  await i18n.changeLanguage('zh');
  await act(async () => {
    render(
      <ConfirmDialogProvider>
        <DataViewPage />
      </ConfirmDialogProvider>
    );
  });
  await click(s.getByRole('tab', { name: tab }));
  return data;
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
it('T12 脱离原始表新建加工被拒不执行', async () => {
  const a = await ready('数据加工');
  await s.findAllByText('已有任务');
  const btn = await s.findByRole('button', { name: i18n.t('data.newPipeline') });
  expect((btn as HTMLButtonElement).disabled).toBe(false);
  await click(btn);
  expect(a.createPipeline.mock.calls).toEqual([
    [{ name: expect.any(String), sourceRawTableId: null }],
  ]);
  expect(a.runPipelineWithDiagnostics).not.toHaveBeenCalled();
  expect(store.getState().globalNotice?.message).toContain('flow-conflict');
});
it('T13 新增结果空表去首尾空白，拒绝不复制', async () => {
  const a = await ready('结果表');
  await click(await s.findByText('新增结果表'));
  fireEvent.change(s.getByPlaceholderText(i18n.t('data.resultTables.create.namePlaceholder')), {
    target: { value: '  收款  ' },
  });
  await click(s.getByTestId('result-table-create-confirm'));
  expect(a.createResultTable.mock.calls).toEqual([[{ name: '收款' }]]);
  expect(a.updateResultTable).not.toHaveBeenCalled();
  expect(store.getState().globalNotice?.message).toContain('out-conflict');
});
it('T14 原始表预览保持零前缀，关闭不二次请求', async () => {
  const a = await ready('原始表');
  await click((await s.findAllByText('门店月报')).find((n) => n.closest('tr'))!);
  await click(s.getByRole('button', { name: '预览' }));
  const head = await s.findByTestId('raw-table-preview-header');
  expect(head.textContent).toContain('门店月报');
  expect(s.getByRole('dialog').textContent).toContain('0001');
  await click(within(head).getByLabelText('关闭'));
  expect(s.queryByTestId('raw-table-preview-header')).toBeNull();
  expect(a.previewRawTable).toHaveBeenCalledOnce();
});
it('T15 原始表更多菜单到 AI 生成入口，只打开再关闭', async () => {
  const a = await ready('原始表');
  await click((await s.findAllByText('门店月报')).find((n) => n.closest('tr'))!);
  fireEvent.keyDown(s.getByRole('button', { name: /更多/ }), { key: 'Enter' });
  fireEvent.keyDown(
    (await s.findByText(i18n.t('data.rawTables.actions.createPipelineMenu'))).closest(
      '[role=menuitem]'
    )!,
    { key: 'ArrowRight' }
  );
  await click(await s.findByText(i18n.t('data.rawTables.actions.createPipelineAi')));
  const head = await s.findByTestId('data-pipeline-ai-header');
  expect(s.getByRole('dialog').textContent).toContain('门店月报');
  await click(within(head).getByLabelText('关闭'));
  await waitFor(() => expect(s.queryByTestId('data-pipeline-ai-header')).toBeNull());
  expect(a.createPipeline).not.toHaveBeenCalled();
  expect(a.generatePipelineFromRequirement).not.toHaveBeenCalled();
});
it('T16 加工主页到真实编辑器，试运行仅临时模式且不写正式结果', async () => {
  const a = await ready('数据加工');
  a.createPipeline.mockResolvedValueOnce(a.pipeline);
  await s.findAllByText('已有任务');
  const btn = await s.findByRole('button', { name: i18n.t('data.newPipeline') });
  expect((btn as HTMLButtonElement).disabled).toBe(false);
  await click(btn);
  await click(await s.findByTestId('pipeline-trial-run'));
  expect(a.runPipelineWithDiagnostics).toHaveBeenCalledOnce();
  expect(a.runPipelineWithDiagnostics.mock.calls[0]).toMatchObject([
    'pipeline',
    { outputMode: 'temporary', workflow: { nodes: [{ config: { rawTableId: 'raw' } }] } },
  ]);
  expect(a.savePipelineWorkflow).not.toHaveBeenCalled();
  expect(a.createResultTable).not.toHaveBeenCalled();
});
