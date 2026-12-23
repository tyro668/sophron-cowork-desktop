// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createRef, useState } from 'react';
import { PipelineHeader } from '../../src/renderer/components/data-view/data-pipelines/workflow/PipelineHeader';
import { PipelineExpectFailureBanner } from '../../src/renderer/components/data-view/data-pipelines/workflow/PipelineExpectFailureBanner';
import { WorkflowRunLogsPanel } from '../../src/renderer/components/data-view/data-pipelines/workflow/WorkflowRunLogsPanel';
import { WorkflowCanvas } from '../../src/renderer/components/data-view/data-pipelines/workflow/WorkflowCanvas';
import type { DataWorkflowNode, DataPipelineRun } from '../../src/renderer/types';
import i18n from './i18n-test';
const api = vi.hoisted(() => ({
  isAvailable: () => true,
  has: vi.fn((key: string) => key !== 'getWorkflowNodeColumns'),
  listPipelineRuns: vi.fn(),
  getPipelineRunNodeStats: vi.fn(),
}));
vi.mock('../../src/renderer/features/data/api/data-client', () => ({ dataClient: api }));
const view = vi.hoisted(() => ({ fitView: vi.fn(), zoomIn: vi.fn(), zoomOut: vi.fn() }));
// Keep the real graph components; the headless viewport has no geometry.
vi.mock('@xyflow/react', async (orig) => {
  const mod = await orig<typeof import('@xyflow/react')>();
  return { ...mod, useReactFlow: () => ({ ...mod.useReactFlow(), ...view }) };
});
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const tr = (k: string) => String(i18n.t(k));
const w = (k: string) => tr('data.workflow.' + k);
const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
const click = (name: string | RegExp) => fireEvent.click(button(name));
const n: DataWorkflowNode = {
  id: 'n1',
  type: 'filter',
  createdAt: 1,
  updatedAt: 1,
  label: 'Order totals',
  x: 0,
  y: 0,
  config: {},
  pipelineId: 'p',
};
function canvas() {
  return {
    nodes: [n],
    edges: [],
    selectedNodeIds: ['n1'],
    primaryNodeId: 'n1',
    onSelectionChange: vi.fn(),
    onMoveNode: vi.fn(),
    onAddNode: vi.fn(),
    onTidyCanvas: vi.fn(),
    onConnectNodes: vi.fn(),
    onReconnectEdge: vi.fn(),
    onRemoveEdge: vi.fn(),
    onDuplicateNode: vi.fn(),
    onToggleNodeDisabled: vi.fn(),
    onDeleteNode: vi.fn(),
    canUndo: true,
    canRedo: true,
    onUndo: vi.fn(),
    onRedo: vi.fn(),
    layoutEpoch: 0,
  };
}
it('画布：选中后复制、禁用、删除和历史动作各调用一次；禁用后允许启用', () => {
  const p = canvas();
  const el = render(<WorkflowCanvas {...p} />);
  for (const [name, action] of [
    ['Copy', p.onDuplicateNode],
    ['Disable', p.onToggleNodeDisabled],
    ['Delete', p.onDeleteNode],
    [/Undo/, p.onUndo],
    [/Redo/, p.onRedo],
    [w('tidyLayout'), p.onTidyCanvas],
  ] as const) {
    click(name);
    expect(action).toHaveBeenCalledTimes(1);
  }
  el.rerender(<WorkflowCanvas {...p} nodes={[{ ...n, config: { disabled: true } }]} />);
  click('Enable');
  expect(p.onToggleNodeDisabled).toHaveBeenCalledTimes(2);
});
it('画布：未选、无历史、空画布不可误触，忙态不重排或撤销', () => {
  const p = canvas();
  const el = render(
    <WorkflowCanvas
      {...p}
      primaryNodeId={null}
      selectedNodeIds={[]}
      nodes={[]}
      canUndo={false}
      canRedo={false}
    />
  );
  for (const name of ['Copy', 'Disable', 'Delete', w('tidyLayout'), /Undo/, /Redo/]) {
    expect(button(name).disabled).toBe(true);
    click(name);
  }
  el.rerender(<WorkflowCanvas {...p} isBusy />);
  for (const name of [w('tidyLayout'), /Undo/, /Redo/]) {
    expect(button(name).disabled).toBe(true);
    click(name);
  }
  for (const f of [
    p.onTidyCanvas,
    p.onUndo,
    p.onRedo,
    p.onToggleNodeDisabled,
    p.onDeleteNode,
    p.onDuplicateNode,
  ])
    expect(f).not.toHaveBeenCalled();
});
it('画布：缩放、适应和小地图开关不改变选区', () => {
  const p = canvas();
  render(<WorkflowCanvas {...p} />);
  click('Zoom in');
  expect(view.zoomIn).toHaveBeenCalledOnce();
  click('Zoom out');
  expect(view.zoomOut).toHaveBeenCalledOnce();
  click('Fit view');
  expect(view.fitView).toHaveBeenCalledWith(expect.objectContaining({ duration: 200 }));
  for (const v of [true, false]) {
    click('Minimap');
    expect(button('Minimap').getAttribute('aria-pressed')).toBe(String(v));
    expect(Boolean(document.querySelector('.react-flow__minimap'))).toBe(v);
  }
  expect(p.onSelectionChange).not.toHaveBeenCalled();
});
function header() {
  return {
    pipelineTitle: 'Orders',
    isEditingPipelineTitle: false,
    pipelineTitleInputRef: createRef<HTMLInputElement>(),
    isBusy: false,
    hasWorkflow: true,
    isWorkflowDirty: true,
    saving: false,
    nodeCount: 1,
    runningKind: null,
    workflowMenuOpen: false,
    onBack: vi.fn(),
    onTitleChange: vi.fn(),
    onTitleBlur: vi.fn(),
    onTitleCancel: vi.fn(),
    onStartEditTitle: vi.fn(),
    onOpenAiDialog: vi.fn(),
    onSaveWorkflow: vi.fn(),
    onTrialRun: vi.fn(),
    onSaveAndRun: vi.fn(),
    onWorkflowMenuOpenChange: vi.fn(),
    onOpenExplainDialog: vi.fn(),
    onOpenImportDsl: vi.fn(),
    onOpenExportDsl: vi.fn(),
  };
}
it('加工标题：返回、编辑、取消和回车提交相互独立', () => {
  const p = header();
  const el = render(<PipelineHeader {...p} />);
  click('Back to pipeline list');
  expect(p.onBack).toHaveBeenCalledOnce();
  click(tr('common.edit'));
  expect(p.onStartEditTitle).toHaveBeenCalledOnce();
  el.rerender(<PipelineHeader {...p} isEditingPipelineTitle />);
  const field = screen.getByDisplayValue('Orders');
  field.focus();
  fireEvent.change(field, { target: { value: 'Sales' } });
  expect(p.onTitleChange).toHaveBeenCalledWith('Sales');
  fireEvent.keyDown(field, { key: 'Escape' });
  expect(p.onTitleCancel).toHaveBeenCalledOnce();
  expect(p.onTitleBlur).not.toHaveBeenCalled();
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(p.onTitleBlur).toHaveBeenCalledOnce();
});
it.each(['normal', 'clean', 'busy', 'absent'])(
  '加工：生成、保存、试运行、保存并运行和更多菜单 %s',
  (mode) => {
    const p = header();
    const blocked = mode === 'busy' || mode === 'absent';
    render(
      <PipelineHeader
        {...p}
        isWorkflowDirty={mode !== 'clean'}
        hasWorkflow={mode !== 'absent'}
        isBusy={mode === 'busy'}
      />
    );
    for (const [btn, cb, disabled] of [
      [button(w('aiGenerate')), p.onOpenAiDialog, blocked],
      [button('Save'), p.onSaveWorkflow, blocked || mode === 'clean'],
      [screen.getByTestId('pipeline-trial-run'), p.onTrialRun, blocked],
      [screen.getByTestId('pipeline-save-and-run'), p.onSaveAndRun, blocked],
    ] as const) {
      expect((btn as HTMLButtonElement).disabled).toBe(disabled);
      fireEvent.click(btn);
      expect(cb).toHaveBeenCalledTimes(disabled ? 0 : 1);
    }
    const more = button(tr('data.actions.more'));
    expect(more.disabled).toBe(blocked);
    if (!blocked) {
      fireEvent.keyDown(more, { key: 'Enter' });
      expect(p.onWorkflowMenuOpenChange).toHaveBeenCalledWith(true);
    }
  }
);
it.each(['explainTitle', 'importDsl', 'exportDsl'])(
  '加工：更多菜单 %s 只打开对应入口',
  async (key) => {
    const p = header();
    render(<PipelineHeader {...p} workflowMenuOpen />);
    fireEvent.click(await screen.findByRole('menuitem', { name: w(key) }));
    for (const [k, f] of Object.entries({
      explainTitle: p.onOpenExplainDialog,
      importDsl: p.onOpenImportDsl,
      exportDsl: p.onOpenExportDsl,
    }))
      expect(f).toHaveBeenCalledTimes(k === key ? 1 : 0);
  }
);
it('质量失败：定位、展开、样本开关和关闭；无样本不提供空入口', () => {
  const locate = vi.fn();
  function Host({ has = true }: { has?: boolean }) {
    const [details, setDetails] = useState(false),
      [open, setOpen] = useState(false),
      [visible, setVisible] = useState(true);
    return (
      <PipelineExpectFailureBanner
        visible={visible}
        summary="bad totals"
        failureMessage="Amount must be positive"
        hasSamplePreview={has}
        failedNodeId={has ? 'n1' : undefined}
        detailsOpen={details}
        sampleOpen={open}
        samplePreview={
          has
            ? {
                columns: ['id'],
                columnTypes: [{ name: 'id', type: 'text', storageType: 'text' }],
                rows: [{ id: '0001' }],
                limit: 1,
                fileCount: 1,
                totalRows: 1,
                offset: 0,
              }
            : null
        }
        onOpenSample={() => setOpen(true)}
        onLocateNode={locate}
        onToggleDetails={() => setDetails((v) => !v)}
        onDismiss={() => setVisible(false)}
        onSampleOpenChange={setOpen}
      />
    );
  }
  const el = render(<Host />);
  click('Locate node');
  expect(locate).toHaveBeenCalledWith('n1');
  expect(screen.queryByText('Amount must be positive')).toBeNull();
  click(/Technical details/);
  expect(screen.getByText('Amount must be positive')).toBeTruthy();
  click('View samples');
  expect(screen.getByRole('dialog').textContent).toContain('0001');
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  el.rerender(<Host has={false} />);
  expect(screen.queryByText('View samples')).toBeNull();
  expect(screen.queryByText('Locate node')).toBeNull();
  click('Close');
  expect(screen.queryByRole('alert')).toBeNull();
});
const r: DataPipelineRun = {
  id: 'r2',
  seq: 2,
  pipelineId: 'p',
  trigger: 'run',
  status: 'completed',
  workflowSignature: 'latest signature',
  inputRows: 20,
  outputRows: 10,
  error: null,
  failedNodeId: null,
  startedAt: 1700000000000,
  finishedAt: 1700000002010,
};
function logs() {
  const target = vi.fn();
  render(
    <WorkflowRunLogsPanel
      pipelineId="p"
      node={n}
      workflowNodes={[n]}
      workflowEdges={[]}
      onSelectNode={target}
    />
  );
  return target;
}
it('执行日志：切换历史版本后不沿用新统计；定位节点；已删除节点禁用', async () => {
  api.listPipelineRuns.mockResolvedValue([
    r,
    { ...r, id: 'r1', seq: 1, workflowSignature: 'older snapshot' },
  ]);
  api.getPipelineRunNodeStats.mockImplementation(async (_: string, id: string) => [
    { nodeId: id === 'r2' ? 'n1' : 'gone', nodeType: 'filter', inputRows: 10, outputRows: 3 },
  ]);
  const target = logs();
  fireEvent.click(await screen.findByRole('button', { name: /Order totals/ }));
  expect(target).toHaveBeenCalledWith('n1');
  click(/latest signature/);
  expect(document.querySelector('pre')?.textContent).toContain('latest signature');
  fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('option', { name: /#1/ }));
  const gone = await screen.findByRole('button', { name: /gone/ });
  expect((gone as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(gone);
  expect(target).toHaveBeenCalledOnce();
  expect(document.querySelector('pre')).toBeNull();
  expect(api.getPipelineRunNodeStats.mock.calls).toEqual([
    ['p', 'r2'],
    ['p', 'r1'],
  ]);
  expect(screen.queryByText(/Order totals/)).toBeNull();
});
it('执行日志：读取异常后允许重试并恢复，不能显示空历史', async () => {
  api.listPipelineRuns
    .mockRejectedValueOnce(new Error('history unavailable'))
    .mockResolvedValueOnce([r]);
  api.getPipelineRunNodeStats.mockResolvedValue([]);
  logs();
  await screen.findByText(/history unavailable/);
  click(tr('common.refresh'));
  await waitFor(() => expect(api.listPipelineRuns).toHaveBeenCalledTimes(2));
  expect(await screen.findByText('#2')).toBeTruthy();
  expect(screen.queryByText(/history unavailable/)).toBeNull();
});
it('执行日志：失败节点定位，技术细节按需展开', async () => {
  api.listPipelineRuns.mockResolvedValue([
    { ...r, status: 'failed', failedNodeId: 'n1', error: 'Bad data: duplicate key' },
  ]);
  api.getPipelineRunNodeStats.mockResolvedValue([]);
  const target = logs();
  fireEvent.click(await screen.findByTitle(w('runErrorNodeHint')));
  expect(target).toHaveBeenCalledWith('n1');
  click(w('runErrorDetails'));
  expect(document.querySelector('pre')?.textContent).toContain('duplicate key');
});
it('执行日志：统计失败不冒充空数据，刷新原批次后恢复', async () => {
  api.listPipelineRuns.mockResolvedValue([r]);
  api.getPipelineRunNodeStats
    .mockRejectedValueOnce(new Error('stats offline'))
    .mockResolvedValueOnce([{ nodeId: 'n1', nodeType: 'filter', inputRows: 20, outputRows: 10 }]);
  logs();
  expect((await screen.findByRole('alert')).textContent).toContain('stats offline');
  click('Refresh');
  expect(await screen.findByRole('button', { name: /Order totals/ })).toBeTruthy();
  expect(api.getPipelineRunNodeStats.mock.calls).toEqual([
    ['p', 'r2'],
    ['p', 'r2'],
  ]);
  expect(api.listPipelineRuns).toHaveBeenCalledOnce();
  expect(screen.queryByRole('alert')).toBeNull();
});
it('校验：历史节点ID展开及定位，原文保留，显示重复字段与分母', async () => {
  const error = 'Expect failed at node n1: 2 of 3 row(s) violate the assertion; unique [ticket]';
  api.listPipelineRuns.mockResolvedValue([{ ...r, status: 'failed', failedNodeId: 'n1', error }]);
  api.getPipelineRunNodeStats.mockResolvedValue([
    { nodeId: 'n1', nodeType: 'expect', inputRows: 3, outputRows: 0, rejectedRows: 2 },
  ]);
  const target = logs();
  const summary = await screen.findByText(String(i18n.t('data.nodeId')));
  fireEvent.click(summary);
  expect(summary.parentElement?.querySelector('code')?.textContent).toBe('n1');
  fireEvent.click(screen.getByTitle(w('runErrorNodeHint')));
  expect(target.mock.calls).toEqual([['n1']]);
  expect(screen.getByText(/Duplicate key \[ticket\].*2\/3/)).toBeTruthy();
  click(w('runErrorDetails'));
  expect(document.querySelector('pre')?.textContent).toContain(error);
});
it('校验：样本按 Escape 仅退出样本框，不关闭失败提示', () => {
  const close = vi.fn(),
    dismiss = vi.fn();
  render(
    <PipelineExpectFailureBanner
      visible
      summary="bad totals"
      failureMessage="failed"
      hasSamplePreview
      detailsOpen={false}
      sampleOpen
      samplePreview={{
        columns: ['ticket'],
        columnTypes: [],
        rows: [{ ticket: 'A' }],
        limit: 1,
        fileCount: 1,
        totalRows: 1,
        offset: 0,
      }}
      onOpenSample={vi.fn()}
      onLocateNode={vi.fn()}
      onToggleDetails={vi.fn()}
      onDismiss={dismiss}
      onSampleOpenChange={close}
    />
  );
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  expect(close.mock.calls).toEqual([[false]]);
  expect(dismiss).not.toHaveBeenCalled();
});
