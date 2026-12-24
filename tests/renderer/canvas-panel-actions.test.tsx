// @vitest-environment happy-dom
import { useState } from 'react';
import { EditorView } from '@codemirror/view';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, it, expect, vi } from 'vitest';
import i18n from './i18n-test';
import {
  WorkflowNodeDataPager,
  WorkflowCompositeFrames,
  WorkflowDslDialog,
} from '../../src/renderer/components/data-view/data-pipelines/workflow/WorkflowUi';
import { WorkflowInspector } from '../../src/renderer/components/data-view/data-pipelines/workflow/WorkflowInspector';
import { WorkflowOutputConfig } from '../../src/renderer/components/data-view/data-pipelines/workflow/WorkflowOutputConfig';
import { WorkflowExplainDialog } from '../../src/renderer/components/data-view/data-pipelines/workflow/WorkflowExplainDialog';
import { WorkflowOperatorPalette } from '../../src/renderer/components/data-view/data-pipelines/workflow/WorkflowOperatorPalette';
import type { DataWorkflowNode } from '../../src/shared/contracts/data';
const stop = (event: Event) => event.stopImmediatePropagation();
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.removeEventListener('selectionchange', stop, true);
});
const tr = (key: string) => String(i18n.t(`data.workflow.${key}`));
const click = (el: Element) => fireEvent.click(el);
const byId = (id: string) => screen.getByTestId(id);
const key = (el: Element, name: string) => fireEvent.keyDown(el, { key: name });
const change = (el: Element, value: string) => fireEvent.change(el, { target: { value } });
const by = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
function pager(page: number, busy = false) {
  const move = vi.fn(),
    size = vi.fn();
  render(
    <WorkflowNodeDataPager
      currentPage={page}
      preview={{
        columns: [],
        columnTypes: [],
        rows: [],
        fileCount: 1,
        offset: 0,
        totalRows: 123,
        limit: 50,
      }}
      pageSizeOptions={[50, 100]}
      isLoading={busy}
      onPageChange={move}
      onPageSizeChange={size}
    />
  );
  return { move, size };
}
it.each([1, 2, 3, 99, 0])('节点翻页 %s 边界只发合法页码', (page) => {
  const p = pager(page);
  const prev = by(String(i18n.t('common.previous')));
  const next = by(String(i18n.t('common.next')));
  expect(prev.disabled).toBe(page <= 1);
  expect(next.disabled).toBe(page >= 3);
  click(prev);
  click(next);
  expect(p.move.mock.calls.flat()).toEqual(page === 2 ? [1, 3] : [2]);
});
it('预览加载中：页大小、前后和页码不可操作', () => {
  const p = pager(2, true);
  for (const el of screen.getAllByRole('button')) {
    expect((el as HTMLButtonElement).disabled).toBe(true);
    click(el);
  }
  expect((byId('node-data-page-size') as HTMLButtonElement).disabled).toBe(true);
  expect(p.move).not.toHaveBeenCalled();
  expect(p.size).not.toHaveBeenCalled();
});
it('预览页大小：选择百行传数字、不触发翻页', async () => {
  const p = pager(2);
  key(byId('node-data-page-size'), 'Enter');
  click(await screen.findByRole('option', { name: /100/ }));
  expect(p.size.mock.calls).toEqual([[100]]);
  expect(p.move).not.toHaveBeenCalled();
});
it('组合框：忽略缺失成员和已收起步骤，仅发送当前框 ID', () => {
  const close = vi.fn();
  render(
    <WorkflowCompositeFrames
      nodes={[{ id: 'n', position: { x: -3, y: 2 } }] as never}
      composites={
        new Map(
          ['one', 'two', 'three'].map((id) => [
            id,
            { id, label: id, expanded: id !== 'two', memberIds: id === 'three' ? ['x'] : ['n'] },
          ])
        ) as never
      }
      onCollapse={close}
    />
  );
  click(byId('workflow-composite-collapse'));
  expect(close.mock.calls).toEqual([['one']]);
});
it('算子搜索：结果只剩匹配项，清空可恢复目录', () => {
  render(<WorkflowOperatorPalette />);
  const field = screen.getByRole('textbox');
  const count = screen.getAllByRole('button').length;
  change(field, 'Filter');
  expect(screen.getAllByRole('button').length).toBeLessThan(count);
  expect(screen.getByText('Filter')).toBeTruthy();
  change(field, '');
  expect(screen.getAllByRole('button')).toHaveLength(count);
});
function dsl(mode: 'import' | 'export', value = 'source') {
  document.addEventListener('selectionchange', stop, true);
  const p = {
    mode,
    value,
    error: null,
    onChange: vi.fn(),
    onClose: vi.fn(),
    onApply: vi.fn(),
    onCopy: vi.fn(),
  };
  render(<WorkflowDslDialog {...p} />);
  return p;
}
it.each(['header', 'escape', 'cancel'])('DSL 导入 %s：只关闭，不应用', (how) => {
  const p = dsl('import');
  if (how === 'escape') key(document.body, 'Escape');
  else click(by(how === 'header' ? 'Close' : 'Cancel'));
  expect(p.onClose).toHaveBeenCalledOnce();
  expect(p.onApply).not.toHaveBeenCalled();
});
it('DSL 导入：真实编辑器事务传入新文本，应用只分发一次', () => {
  const p = dsl('import');
  const view = EditorView.findFromDOM(document.querySelector('.cm-content')!)!;
  act(() =>
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: 'filter [qty] > 3' } })
  );
  expect(p.onChange).toHaveBeenCalledWith('filter [qty] > 3');
  click(by(tr('applyDsl')));
  expect(p.onApply).toHaveBeenCalledOnce();
  expect(p.onCopy).not.toHaveBeenCalled();
});
it.each(['', 'source'])('DSL 导出只读，复制随内容切换：%s', (value) => {
  const p = dsl('export', value);
  const copy = by(tr('copyDsl'));
  expect(copy.disabled).toBe(!value);
  click(copy);
  expect(p.onCopy).toHaveBeenCalledTimes(value ? 1 : 0);
  expect(p.onApply).not.toHaveBeenCalled();
  expect(EditorView.findFromDOM(document.querySelector('.cm-content')!)!.state.readOnly).toBe(true);
});
const step: DataWorkflowNode = {
  id: 'n',
  pipelineId: 'p',
  label: 'Gate',
  type: 'filter',
  config: { condition: '[qty] > 3' },
  createdAt: 1,
  updatedAt: 1,
  x: 1,
  y: 10,
};
it.each(['escape', 'header'])('流程解释 %s：复制与页面一致的 DSL、无执行副作用', (how) => {
  const copied = vi.fn();
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: copied } });
  const close = vi.fn();
  render(
    <WorkflowExplainDialog
      open
      nodes={[
        {
          ...step,
          id: 'src',
          type: 'input',
          config: {
            alias: 'east',
            source: 'rawTable',
            rawTableId: 'orders',
            ref: { uri: 'local:raw/orders', name: 'Orders' },
          },
        },
        step,
        {
          ...step,
          id: 'sink',
          type: 'output',
          config: {
            outputStrategy: 'auto',
            resultTableName: 'Monthly',
            table: 'monthly',
            destination: 'duckdb_table',
            mode: 'replace',
          },
        },
      ]}
      edges={
        [
          { id: 'a', sourceNodeId: 'src', targetNodeId: 'n', targetPort: 'input' },
          { id: 'b', sourceNodeId: 'n', targetNodeId: 'sink', targetPort: 'input' },
        ] as never
      }
      onOpenChange={close}
    />
  );
  click(by(tr('copyDsl')));
  expect(copied.mock.calls[0][0]).toContain('qty');
  expect(screen.getByRole('dialog').textContent).toContain(copied.mock.calls[0][0]);
  if (how === 'escape') key(document.body, 'Escape');
  else click(by('Close'));
  expect(close.mock.calls).toEqual([[false]]);
});
function inspect(busy = false) {
  let current = step;
  const preview = vi.fn(async () => ({
    columns: ['qty'],
    rows: [{ qty: 5 }],
    columnTypes: [],
    offset: 0,
    totalRows: 1,
    limit: 100,
  }));
  Object.assign(window, { electronAPI: { data: { previewWorkflowNode: preview } } });
  const run = vi.fn();
  function Host() {
    const [node, set] = useState(step);
    current = node;
    const [tab, setTab] = useState<'config' | 'data'>('config');
    return (
      <WorkflowInspector
        pipelineId="p"
        node={node}
        workflowNodes={[node]}
        workflowEdges={[]}
        rawTables={[]}
        isRawTablesLoading={false}
        resultTables={[]}
        activeTab={tab}
        onActiveTabChange={(v) => setTab(v as typeof tab)}
        onNodeChange={set}
        onApplyOperatorDsl={vi.fn()}
        isRunningOperatorDsl={false}
        nodeDataRefreshVersion={0}
        onPreviewToHere={run}
        isPreviewRunning={busy}
      />
    );
  }
  render(<Host />);
  return { run, preview, read: () => current };
}
it.each(['Enter', 'Escape', 'composing', 'blur', 'blank'])(
  '算子标题 %s：仅确认后提交，取消与空白不改名',
  (action) => {
    const p = inspect();
    click(screen.getByTitle('Edit'));
    const input = screen.getByDisplayValue('Gate');
    change(input, action === 'blank' ? '  ' : 'North');
    expect(p.read().label).toBe('Gate');
    if (action === 'composing') {
      fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
      expect(document.activeElement).toBe(input);
      return;
    }
    if (action === 'blur') fireEvent.blur(input);
    else key(input, action === 'blank' ? 'Enter' : action);
    expect(p.read().label).toBe(action === 'Enter' || action === 'blur' ? 'North' : 'Gate');
    expect(p.read().config).toEqual(step.config);
  }
);
it.each([true, false])('试运行到当前节点，忙碌 %s 不重复触发', (busy) => {
  const p = inspect(busy);
  const btn = byId('preview-to-here');
  expect((btn as HTMLButtonElement).disabled).toBe(busy);
  click(btn);
  expect(p.run).toHaveBeenCalledTimes(busy ? 0 : 1);
  expect(p.preview).not.toHaveBeenCalled();
});
it.each(['header', 'escape'])('节点数据页放大、%s 关闭保留页签与原预览', async (how) => {
  const p = inspect();
  click(screen.getByRole('tab', { name: tr('data') }));
  click(await screen.findByTestId('preview-maximize'));
  const dialog = screen.getByRole('dialog');
  if (how === 'header') click(within(dialog).getByRole('button', { name: 'Close' }));
  else key(dialog, 'Escape');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(p.preview).toHaveBeenCalledOnce();
  expect(byId('preview-maximize')).toBeTruthy();
  expect(p.run).not.toHaveBeenCalled();
});
function output() {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    measureText: (s: string) => ({ width: s.length * 8 }),
  } as unknown as CanvasRenderingContext2D);
  let current = step;
  function Host() {
    const [node, set] = useState<DataWorkflowNode>({
      ...step,
      type: 'output',
      config: {
        outputStrategy: 'auto',
        resultTableName: 'Monthly',
        table: 'monthly',
        destination: 'duckdb_table',
        mode: 'replace',
      },
    });
    current = node;
    return (
      <WorkflowOutputConfig
        node={node}
        fieldCompletions={['qty', 'price']}
        resultTables={
          [
            {
              id: 'orders',
              tableName: 'db_orders',
              name: 'Orders',
              groupId: null,
              relatedPipelineNames: [],
            },
          ] as never
        }
        onNodeChange={set}
      />
    );
  }
  render(<Host />);
  return () => current.config;
}
function choose(key: string, option: string) {
  click(screen.getByLabelText(tr(key)));
  fireEvent.mouseDown(screen.getByText(tr(`values.${option}`), { selector: '[role=option] *' }));
}
it('输出模式：合并勾选业务键，追加清键，扩展策略恢复缺省', () => {
  const read = output();
  choose('outputMode', 'outputModes.merge');
  fireEvent.mouseDown(document.querySelector('[aria-expanded][role=button]')!);
  click(screen.getByText('qty'));
  fireEvent.mouseDown(document.body);
  expect(read().mergeKeys).toEqual(['qty']);
  choose('schemaPolicy', 'schemaPolicies.strict');
  expect(read().schemaPolicy).toBe('strict');
  choose('outputMode', 'outputModes.append');
  expect(read().mergeKeys).toBeUndefined();
  choose('schemaPolicy', 'schemaPolicies.extend');
  expect(read().schemaPolicy).toBeUndefined();
});
it('指定已有表再切回自动输出，不能残留旧表 ID', () => {
  const read = output();
  choose('outputStrategy', 'outputStrategies.existing');
  expect(read()).toMatchObject({ outputResultTableId: 'orders', table: 'db_orders' });
  choose('outputStrategy', 'outputStrategies.auto');
  expect(read().outputResultTableId).toBeUndefined();
  expect(read().resultTableId).toBeUndefined();
});
