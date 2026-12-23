// @vitest-environment happy-dom
import { useState } from 'react';
import { EditorView } from '@codemirror/view';
import { render, screen, cleanup, fireEvent, act, within } from '@testing-library/react';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import './i18n-test';
import Join from '../../src/renderer/components/workflow-forms/FormJoin';
import Dedup from '../../src/renderer/components/workflow-forms/FormDeduplicate';
import Fields from '../../src/renderer/components/workflow-forms/FormFieldSelect';
import type { DataWorkflowNode } from '../../src/renderer/types';
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    measureText: (s: string) => ({ width: s.length * 7 }),
  } as never);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
const click = (e: Element) => fireEvent.click(e);
const text = (v: string) => screen.getByText(v);
const label = (v: string) => screen.getByLabelText(v);
const key = (e: Element, key: string) => fireEvent.keyDown(e, { key });
const input = (e: Element, value: string) => fireEvent.change(e, { target: { value } });
const down = (e: Element, button = 0) => fireEvent.mouseDown(e, { button });
function option(v: string) {
  down(screen.getByRole('option', { name: new RegExp(v) }));
}
async function mount(Form: typeof Join, config: Record<string, unknown> = {}) {
  const source: DataWorkflowNode = {
    id: 'orders',
    type: 'input',
    pipelineId: 'local',
    x: 0,
    y: 0,
    createdAt: 1,
    updatedAt: 1,
    label: 'Orders',
    config: { alias: 'orders' },
  };
  const right = { ...source, id: 'shops', label: 'Shops', config: { alias: 'shops' } };
  const initial: DataWorkflowNode = {
    ...source,
    id: 'step',
    type: Form === Join ? 'join' : Form === Dedup ? 'deduplicate' : 'select',
    config,
  };
  let current = initial;
  vi.stubGlobal('electronAPI', {
    data: {
      getWorkflowNodeColumns: async () => ['store', 'region'],
      getWorkflowNodeColumnTypes: async () => [],
    },
  });
  function Host() {
    const [node, setNode] = useState(initial);
    current = node;
    return (
      <Form
        node={node}
        pipelineId="local"
        otherNodes={[source, right]}
        sourceNode={source}
        rightSourceNode={right}
        workflowEdges={[]}
        fieldCompletions={['ticket', 'code', 'amount', 'revision']}
        onNodeChange={setNode}
      />
    );
  }
  render(<Host />);
  await act(async () => {});
  expect(current).toBe(initial);
  return () => current.config;
}
it('选列：排除/保留切换不清空已选，搜索中仅切换可见项', async () => {
  const cfg = await mount(Fields, { fields: ['code'] });
  click(label('Selection mode'));
  option('Exclude fields');
  expect(cfg()).toMatchObject({ fields: ['code'], selection: 'exclude' });
  const q = screen.getByPlaceholderText('Search fields…');
  input(q, ' TICK ');
  click(label('Select all'));
  expect(cfg().fields).toEqual(['code', 'ticket']);
  click(label('Select all'));
  expect(cfg().fields).toEqual(['code']);
  input(q, '');
  click(label('Selection mode'));
  option('Keep fields');
  expect(cfg()).toMatchObject({ fields: ['code'], selection: 'include' });
});
it('选列：规则只追加匹配字段，不重复；键盘移动、头尾置换和删除', async () => {
  const cfg = await mount(Fields, { fields: ['code', 'ticket'] });
  const apply = screen.getByTestId('field-pattern-apply') as HTMLButtonElement;
  const pattern = screen.getByTestId('field-pattern-input');
  input(pattern, 'absent');
  expect(apply.disabled).toBe(true);
  input(pattern, '*');
  click(apply);
  click(apply);
  expect(cfg().fields).toEqual(['code', 'ticket', 'amount', 'revision']);
  const drag = () => screen.getAllByLabelText('Drag to reorder');
  key(drag()[2], 'ArrowUp');
  expect(cfg().fields).toEqual(['code', 'amount', 'ticket', 'revision']);
  key(drag()[1], 'ArrowDown');
  click(screen.getAllByLabelText('To top')[2]);
  expect(cfg().fields).toEqual(['amount', 'code', 'ticket', 'revision']);
  click(screen.getAllByLabelText('To bottom')[0]);
  expect(cfg().fields).toEqual(['code', 'ticket', 'revision', 'amount']);
  click(label('revision'));
  expect(cfg().fields).toEqual(['code', 'ticket', 'amount']);
});
it('选列：未选字段不能借用末位索引移动已选项，首尾越界不改顺序', async () => {
  const cfg = await mount(Fields, { fields: ['ticket', 'code'] });
  const drag = screen.getAllByLabelText('Drag to reorder');
  key(drag[2], 'ArrowDown');
  key(drag[0], 'ArrowUp');
  key(drag[1], 'ArrowDown');
  expect(cfg().fields).toEqual(['ticket', 'code']);
});
it('去重：整行清除分组，选回指定列，清空后报告未选字段', async () => {
  const cfg = await mount(Dedup, { fields: ['ticket'] });
  click(text('Selected fields'));
  option('Entire row');
  expect(cfg().strategy).toBe('all_columns');
  expect(cfg().fields).toBeUndefined();
  click(text('Entire row'));
  option('Selected fields');
  click(label('Select field'));
  click(text('code'));
  expect(cfg()).toMatchObject({ strategy: 'by_columns', fields: ['code'] });
  key(document.body, 'Escape');
  click(document.querySelector('button[aria-label="code"]')!);
  expect(cfg().fields).toBeUndefined();
  expect(text('Select at least one dedupe field.')).toBeTruthy();
});
it('去重：按版本降序保留首条，切末条和清排序不改分组', async () => {
  const cfg = await mount(Dedup, { fields: ['ticket'] });
  down(label('Optional: pick an order field'));
  click(screen.getByRole('option', { name: /revision/ }));
  click(text('Desc'));
  expect(cfg()).toMatchObject({
    orderBy: [{ field: 'revision', direction: 'desc' }],
    fields: ['ticket'],
  });
  click(text('First'));
  option('Last');
  expect(cfg().keep).toBe('last');
  click(screen.getAllByLabelText('Clear all').at(-1)!);
  expect(cfg().orderBy).toBeUndefined();
  expect(cfg().fields).toEqual(['ticket']);
  expect(screen.queryByRole('radio')).toBeNull();
});
it.each([1, 2])('字段下拉不响应非主键 %i', async (n) => {
  const cfg = await mount(Dedup, { fields: ['ticket'] });
  down(label('Optional: pick an order field'), n);
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(cfg().orderBy).toBeUndefined();
});
it('联接：条件左右字段分别限定到输入别名，复制后单行修改及删除互不影响', async () => {
  const cfg = await mount(Join);
  down(label('[left field]'));
  click(screen.getByRole('option', { name: /code/ }));
  down(label('[right field]'));
  click(screen.getByRole('option', { name: /store/ }));
  const read = () =>
    cfg().conditions as { left: string; operator: string; right: string; id: string }[];
  expect(read()[0]).toMatchObject({
    left: expect.stringMatching(/orders.*code/),
    right: expect.stringMatching(/shops.*store/),
    operator: '=',
  });
  const first = read()[0];
  click(label('Duplicate row'));
  expect(read()).toHaveLength(2);
  expect(read()[1].id).not.toBe(first.id);
  click(screen.getAllByText('Equals')[1]);
  option('Greater than or equal');
  expect(read()[1].operator).toBe('>=');
  expect(read()[0]).toEqual(first);
  click(screen.getAllByLabelText('Delete row')[1]);
  expect(read()).toEqual([first]);
});
it('联接：打开字段设置、屏蔽非键和起别名，确认后保留连接条件', async () => {
  const conditions = [{ id: 'c', left: 'orders.code', right: 'shops.store', operator: '=' }];
  const cfg = await mount(Join, { conditions });
  click(text('Field settings'));
  const dlg = within(screen.getByRole('dialog'));
  const toggles = dlg.getAllByRole('checkbox');
  click(toggles[1]);
  input(dlg.getByPlaceholderText('region'), 'Zone');
  click(dlg.getByText('Confirm'));
  expect(cfg().conditions).toEqual(conditions);
  expect(JSON.stringify(cfg().keep)).toContain('Zone');
  expect(JSON.stringify(cfg().keep)).not.toContain('ticket');
});
it('联接：额外表达式点确认才写入，清空后取消保留原式', async () => {
  const cfg = await mount(Join);
  const open = () => click(screen.getByTestId('expression-preview'));
  open();
  const editor = EditorView.findFromDOM(document.querySelector('.cm-content')!)!;
  act(() => editor.dispatch({ changes: { from: 0, insert: '1=1' } }));
  expect(cfg().expression).toBeUndefined();
  click(document.querySelector('button[aria-disabled]')!);
  expect(cfg().expression).toBe('1=1');
  open();
  click(text('Clear'));
  click(screen.getAllByRole('button', { name: 'Cancel' })[0]);
  click(text('Discard'));
  expect(cfg().expression).toBe('1=1');
});
it.each([1, 2])('选列：中键或右键 %i 不能改变保留/排除模式', async (n) => {
  const cfg = await mount(Fields, { fields: ['ticket'], selection: 'include' });
  click(label('Selection mode'));
  down(screen.getByRole('option', { name: /Exclude fields/ }), n);
  expect(cfg().selection).toBe('include');
  expect(cfg().fields).toEqual(['ticket']);
});
it.each(['晚成功', '晚失败'])('联接：右表切换后忽略过期列推断：%s', async (mode) => {
  let resolve!: (v: string[]) => void, reject!: (e: Error) => void;
  const deferred = new Promise<string[]>((r, j) => {
    resolve = r;
    reject = j;
  });
  const getWorkflowNodeColumns = vi.fn(async ({ nodeId }: { nodeId: string }) =>
    nodeId === 'old' ? deferred : ['current']
  );
  vi.stubGlobal('electronAPI', { data: { getWorkflowNodeColumns } });
  const base: DataWorkflowNode = {
    id: 'a',
    type: 'input',
    pipelineId: 'local',
    x: 0,
    y: 0,
    createdAt: 1,
    updatedAt: 1,
    label: 'A',
    config: { alias: 'a' },
  };
  const next = { ...base, id: 'new', config: { alias: 'new' } };
  const old = { ...base, id: 'old', config: { alias: 'old' } };
  const onChange = vi.fn();
  const view = (r: DataWorkflowNode) => (
    <Join
      node={{ ...base, id: 'step', type: 'join' }}
      pipelineId="flow"
      fieldCompletions={['receipt']}
      sourceNode={base}
      rightSourceNode={r}
      otherNodes={[base, r]}
      onNodeChange={onChange}
    />
  );
  const { rerender } = render(view(old));
  rerender(view(next));
  await act(async () => {});
  await act(async () => {
    if (mode === '晚成功') resolve(['stale']);
    else reject(new Error('gone'));
  });
  down(label('[right field]'));
  expect(screen.getByRole('option', { name: /current/ })).toBeTruthy();
  expect(screen.queryByRole('option', { name: /stale/ })).toBeNull();
  expect(onChange).not.toHaveBeenCalled();
  expect(getWorkflowNodeColumns.mock.calls.map(([v]) => v.nodeId)).toEqual(['old', 'new']);
});
it.each([1, 2])('去重：非主键 %i 不展开字段多选', async (n) => {
  const cfg = await mount(Dedup, { fields: ['code'] });
  const e = label('Select field').closest('[role=button]')!;
  down(e, n);
  expect(e.getAttribute('aria-expanded')).toBe('false');
  expect(cfg().fields).toEqual(['code']);
});
it('选列：只匹配单列的规则不能删掉之前已选但未匹配的列', async () => {
  const cfg = await mount(Fields, { fields: ['revision', 'ticket'] });
  input(screen.getByTestId('field-pattern-input'), 'cod*');
  click(screen.getByTestId('field-pattern-apply'));
  expect(cfg().fields).toEqual(['revision', 'ticket', 'code']);
});
