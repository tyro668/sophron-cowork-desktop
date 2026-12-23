// @vitest-environment happy-dom
import Mapping from '../../src/renderer/components/workflow-forms/FormFieldMapping';
import Calc from '../../src/renderer/components/workflow-forms/FormCalculateField';
import Sort from '../../src/renderer/components/workflow-forms/FormSort';
import Sql from '../../src/renderer/components/workflow-forms/FormSqlQuery';
import Join from '../../src/renderer/components/workflow-forms/FormJoin';
import { GlassValueInput } from '../../src/renderer/components/workflow-forms/shared/GlassValueInput';
import { GlassRowList } from '../../src/renderer/components/workflow-forms/shared/GlassRowList';
import { useState } from 'react';
import { EditorView } from '@codemirror/view';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import './i18n-test';
import Aggregate from '../../src/renderer/components/workflow-forms/FormAggregate';
import Pivot from '../../src/renderer/components/workflow-forms/FormPivot';
import TypeConvert from '../../src/renderer/components/workflow-forms/FormTypeConvert';
import Expect from '../../src/renderer/components/workflow-forms/FormExpect';
import MissingValue from '../../src/renderer/components/workflow-forms/FormMissingValue';
import Unpivot from '../../src/renderer/components/workflow-forms/FormUnpivot';
import Unnest from '../../src/renderer/components/workflow-forms/FormUnnest';
import SetOp from '../../src/renderer/components/workflow-forms/FormSetOp';
import Limit from '../../src/renderer/components/workflow-forms/FormLimit';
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
const distinct = vi.fn();
async function mount(Form: typeof Aggregate, config: Record<string, unknown> = {}) {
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
    type:
      Form === Mapping
        ? 'rename'
        : Form === Calc
          ? 'derive'
          : Form === Sort
            ? 'sort'
            : Form === Sql
              ? 'sql'
              : Form === Join
                ? 'join'
                : Form === Expect
                  ? 'expect'
                  : Form === Aggregate
                    ? 'aggregate'
                    : Form === Pivot
                      ? 'pivot'
                      : Form === MissingValue
                        ? 'missing_value'
                        : Form === TypeConvert
                          ? 'cast'
                          : Form === Unpivot
                            ? 'unpivot'
                            : Form === Limit
                              ? 'limit'
                              : Form === SetOp
                                ? 'set_op'
                                : 'unnest',
    config,
  };
  let current = initial;
  vi.stubGlobal('electronAPI', {
    data: {
      getWorkflowNodeColumnValues: distinct,
      getWorkflowNodeColumns: async () => ['store', 'region'],
      getWorkflowNodeColumnTypes: async () => [
        { name: 'date', type: 'date' },
        { name: 'amount', type: 'decimal' },
      ],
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
        fieldCompletions={['ticket', 'code', 'amount', 'revision', 'region', 'date']}
        onNodeChange={setNode}
      />
    );
  }
  render(<Host />);
  await act(async () => {});
  expect(current).toBe(initial);
  return () => current.config;
}
function choose(name: string, v: string) {
  click(label(name));
  option(v);
}
function pick(v: string, i = 0) {
  down(screen.getAllByLabelText('Select field').filter((x) => x.hasAttribute('aria-haspopup'))[i]);
  click(screen.getByRole('option', { name: new RegExp(v) }));
}
function multi(v: string) {
  click(screen.getAllByLabelText('Select field').find((x) => !x.hasAttribute('aria-haspopup'))!);
  click(text(v));
  key(document.body, 'Escape');
}
function formula(v: string) {
  click(screen.getByTestId('expression-preview'));
  const ed = EditorView.findFromDOM(document.querySelector('.cm-content')!)!;
  act(() => ed.dispatch({ changes: { from: 0, to: ed.state.doc.length, insert: v } }));
  click(document.querySelector('button[aria-disabled]')!);
}
it('校验：唯一键由单列扩为复合键后清空', async () => {
  const cfg = await mount(Expect, { kind: 'unique', fields: ['ticket'] });
  multi('region');
  expect(cfg().fields).toEqual(['ticket', 'region']);
  click(screen.getAllByText('ticket').at(-1)!);
  click(screen.getAllByText('region').at(-1)!);
  expect(cfg().fields ?? []).toEqual([]);
});
it('校验：切到行数不遗留表达式与分组键', async () => {
  const cfg = await mount(Expect, { kind: 'unique', fields: ['ticket'] });
  choose('Assertion type', 'Row count');
  expect(cfg().fields).toBeUndefined();
  expect(cfg().operator).toBe('>=');
  click(text('≥ at least'));
  option('≤');
  const e = label('Row threshold');
  fireEvent.focus(e);
  input(e, '15');
  fireEvent.blur(e);
  expect(cfg()).toMatchObject({ kind: 'row_count', operator: '<=', value: 15 });
});
it.each(['-1', '2.5', '2e3', '9007199254740992'])(
  '校验：无效行数%s不能悄悄改成另一个阈值',
  async (v) => {
    const cfg = await mount(Expect, { kind: 'row_count', value: 10 });
    const e = label('Row threshold');
    fireEvent.focus(e);
    input(e, v);
    fireEvent.blur(e);
    expect(cfg().value).toBeUndefined();
    expect(e.getAttribute('aria-invalid')).toBe('true');
  }
);
it('校验：显式0有效', async () => {
  const cfg = await mount(Expect, { kind: 'row_count', value: 10 });
  const e = label('Row threshold');
  fireEvent.focus(e);
  input(e, '0');
  fireEvent.blur(e);
  expect(cfg().value).toBe(0);
});
it('校验：复合公式确认', async () => {
  const cfg = await mount(Expect, { kind: 'expression', expression: '[amount] + 1 > [revision]' });
  formula('[amount] + 2 > [revision]');
  expect(cfg().expression).toBe('[amount] + 2 > [revision]');
});
it('类型：金额指定精度与错误策略', async () => {
  const cfg = await mount(TypeConvert);
  pick('amount');
  click(text('Text'));
  option('Decimal');
  click(screen.getByText(/Keep \d+ places/));
  option('Keep 2 places');
  choose('On failure', 'Report error');
  expect(cfg().conversions).toMatchObject([
    { type: 'decimal', field: 'amount', scale: 2, onError: 'fail' },
  ]);
});
it('类型：切出小数清理仅小数有效的总精度', async () => {
  const cfg = await mount(TypeConvert, {
    conversions: [{ field: 'amount', type: 'decimal', scale: 2, precision: 12 }],
  });
  click(text('Decimal'));
  option('Integer');
  expect(cfg().conversions).toMatchObject([
    { type: 'integer', precision: undefined, scale: undefined },
  ]);
});
it('类型：指定小数位不能超过导入总精度', async () => {
  const cfg = await mount(TypeConvert, {
    conversions: [{ field: 'amount', type: 'decimal', scale: 2, precision: 3 }],
  });
  click(text('Keep 2 places'));
  expect(screen.queryByRole('option', { name: /Keep 4 places/ })).toBeNull();
  option('Keep 3 places');
  expect(cfg().conversions).toMatchObject([{ precision: 3, scale: 3 }]);
});
it('类型：未指定小数位不应显示为零位', async () => {
  await mount(TypeConvert, { conversions: [{ field: 'amount', type: 'decimal' }] });
  expect(document.body.textContent).not.toContain('Keep 0 places');
});
it('类型：日期格式与自动解析往返', async () => {
  const cfg = await mount(TypeConvert, { conversions: [{ field: 'date', type: 'date' }] });
  click(text('Auto parse'));
  option('^%Y-%m-%d$');
  expect(JSON.stringify(cfg())).toContain('%Y');
  click(text('%Y-%m-%d'));
  option('Auto parse');
  expect(JSON.stringify(cfg())).not.toContain('%Y');
});
it('缺失值：行列策略互换，选择判空列并清空', async () => {
  const cfg = await mount(MissingValue);
  choose('Process mode', 'Row process');
  multi('code');
  expect(cfg().fields).toEqual(['code']);
  choose('Trigger condition', 'All.*null');
  expect(cfg()).toMatchObject({ condition: 'all_null', strategy: 'drop_rows_by_nulls' });
  click(document.querySelector('button[aria-label="code"]')!);
  expect(cfg().fields).toBeUndefined();
  choose('Process mode', 'Column process');
  expect(cfg().strategy).toBe('by_column');
});
it('缺失值：选字段并配置常量填充', async () => {
  const cfg = await mount(MissingValue);
  pick('region');
  const e = screen.getByRole('textbox');
  fireEvent.focus(e);
  input(e, 'UNKNOWN');
  fireEvent.blur(e);
  expect(cfg().rules).toMatchObject([{ field: 'region', value: 'UNKNOWN' }]);
});
it('聚合：分组日期按月再全部删除', async () => {
  const cfg = await mount(Aggregate);
  multi('date');
  expect(cfg().groupBy).toEqual(['date']);
  fireEvent.pointerDown(screen.getByTitle('Date granularity'), {
    button: 0,
    ctrlKey: false,
    pointerType: 'mouse',
  });
  click(await screen.findByText('By month'));
  expect(JSON.stringify(cfg())).toContain('month');
  click(document.querySelector('button[aria-label*="date"]')!);
  expect(cfg().groupBy ?? []).toEqual([]);
  expect(JSON.stringify(cfg())).not.toContain('month');
});
it('聚合：度量切换表达式计算', async () => {
  const cfg = await mount(Aggregate);
  click(text('Count'));
  option('Sum');
  pick('amount');
  expect(JSON.stringify(cfg())).toContain('[amount]');
  click(label('Use an expression'));
  formula('[amount] * 2');
  expect(JSON.stringify(cfg())).toContain('[amount] * 2');
});
it('聚合：切换到表达式后加列不能重置编辑模式', async () => {
  const cfg = await mount(Aggregate);
  click(label('Use an expression'));
  multi('region');
  expect(cfg().groupBy).toEqual(['region']);
  expect(screen.getByTestId('expression-preview')).toBeTruthy();
});
it('透视：新增轴及分组，再清空分组', async () => {
  distinct.mockResolvedValue([]);
  const cfg = await mount(Pivot);
  down(label('Select a pivot field'));
  click(text('code'));
  await act(async () => {});
  expect(cfg().on).toMatchObject([{ field: 'code' }]);
  multi('region');
  expect(cfg().groupBy).toEqual(['region']);
  click(screen.getAllByText('region').at(-1)!);
  expect(cfg().groupBy).toBeUndefined();
});
it('透视：取值异常后重新读取并限选，清空恢复自动', async () => {
  distinct.mockReset().mockRejectedValue(new Error('offline'));
  const cfg = await mount(Pivot, { on: [{ field: 'region', values: [], customValues: [] }] });
  click(text('All values (auto)'));
  const retry = await screen.findByText(/Failed to load values/);
  distinct.mockResolvedValue(['East', 'West']);
  click(retry);
  click(await screen.findByText('West'));
  expect(cfg().on).toMatchObject([{ values: ['West'] }]);
  click(text('All values (incl. future)'));
  expect(cfg().on).toMatchObject([{ values: [] }]);
  expect(distinct.mock.calls.length).toBeGreaterThanOrEqual(2);
});
it('转行：手工选择、包含空行不丢字段', async () => {
  const cfg = await mount(Unpivot);
  multi('amount');
  choose('Nulls', 'Include null rows');
  expect(cfg()).toMatchObject({ includeNulls: true, fields: ['amount'] });
});
it('展开：列表切换对象不留下隐藏下标', async () => {
  const cfg = await mount(Unnest, { withIndex: 'idx' });
  pick('code');
  click(label('Prefix with source field name'));
  click(label('Preserve original row order'));
  expect(cfg()).toMatchObject({ field: 'code', keepParentNames: true, preserveOrder: true });
  choose('Expand mode', 'Expand to columns');
  expect(cfg().sourceKind).toBe('json');
  expect(cfg().withIndex).toBeUndefined();
});
it('集合：按位置去重', async () => {
  const cfg = await mount(SetOp, { operation: 'union' });
  choose('Duplicates', 'Deduplicate');
  choose('Match mode', 'By position');
  expect(cfg()).toMatchObject({ quantifier: 'distinct', match: 'by_position' });
});
it('抽样：按百分比按行抽样', async () => {
  const cfg = await mount(Limit, { limit: 40, unit: 'percent', sampling: 'random' });
  choose('Sample method', 'Row-based');
  expect(cfg().method).toBe('bernoulli');
});
it('抽样：并列保留再切随机不留排序及偏移', async () => {
  const cfg = await mount(Limit, {
    limit: 40,
    unit: 'rows',
    offset: 3,
    orderBy: [{ field: 'ticket', direction: 'asc' }],
  });
  click(screen.getByRole('checkbox'));
  expect(cfg().ties).toBe(true);
  choose('Mode', 'Random sample');
  expect(cfg().ties).toBeUndefined();
  expect(cfg().offset).toBeUndefined();
});

it('类型：复制金额转换保留总精度但不复用原字段', async () => {
  const cfg = await mount(TypeConvert, {
    conversions: [{ field: 'amount', type: 'decimal', precision: 12, scale: 2 }],
  });
  click(label('Copy row'));
  expect(cfg().conversions).toMatchObject([
    { field: 'amount' },
    { field: '', type: 'decimal', scale: 2, precision: 12 },
  ]);
});
it('排序：键盘选择首字段并将空值排到最后', async () => {
  const cfg = await mount(Sort);
  down(label('Select field'));
  key(screen.getByRole('listbox'), 'Enter');
  choose('Null handling', 'Null last');
  expect(cfg().orderBy).toMatchObject([{ field: 'ticket', nulls: 'last' }]);
});
it('转行：匹配规则仅添加数字列，保留原日期', async () => {
  const cfg = await mount(Unpivot, { fields: ['date'] });
  click(text('Any type'));
  option('Number');
  input(screen.getByTestId('field-pattern-input'), '*');
  click(screen.getByTestId('field-pattern-apply'));
  expect(cfg().fields).toEqual(['date', 'amount']);
});
it('计算：新建改为替换，并确认公式', async () => {
  const cfg = await mount(Calc);
  choose('Field operation', 'Replace field');
  pick('amount');
  formula('[amount] + 1');
  expect(JSON.stringify(cfg())).toContain('replace');
  expect(JSON.stringify(cfg())).toContain('[amount] + 1');
});
it('映射：选择源后改成前缀，不动来源', async () => {
  const cfg = await mount(Mapping);
  pick('ticket');
  choose('Mode', 'Prefix');
  const prefix = screen.getByRole('textbox');
  fireEvent.focus(prefix);
  input(prefix, 'ord_');
  fireEvent.blur(prefix);
  expect(JSON.stringify(cfg())).toContain('ticket');
  expect(JSON.stringify(cfg())).toContain('ord_');
  expect(JSON.stringify(cfg())).toContain('prefix');
});
it('SQL：插入上游标识', async () => {
  const cfg = await mount(Sql);
  click(screen.getByTitle('Insert keyword input'));
  await act(async () => {});
  expect(JSON.stringify(cfg())).toContain('input');
});
it('类型：键盘移动保留每行策略，首行上移不反转', async () => {
  const cfg = await mount(TypeConvert, {
    conversions: [
      { field: 'amount', type: 'decimal', scale: 2 },
      { field: 'ticket', type: 'integer', onError: 'fail' },
    ],
  });
  const handles = document.querySelectorAll('[draggable=true][role=button]');
  key(handles[0], 'ArrowUp');
  expect(cfg().conversions).toMatchObject([{ field: 'amount' }, { field: 'ticket' }]);
  key(handles[1], 'ArrowUp');
  expect(cfg().conversions).toMatchObject([
    { field: 'ticket', onError: 'fail' },
    { field: 'amount', scale: 2 },
  ]);
});
it('列表：末行不能下移，可向上移动一次', () => {
  const move = vi.fn();
  render(<GlassRowList items={['ticket', 'code']} draggable columns={[]} onKeyboardMove={move} />);
  const last = document.querySelectorAll('[data-row-drag-handle]')[1];
  key(last, 'ArrowDown');
  key(last, 'ArrowUp');
  expect(move.mock.calls).toEqual([[1, 'up']]);
});
it('多值：重载、候选、自填和移除，保留其余枚举', () => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(420);
  const retry = vi.fn(),
    values = vi.fn();
  function Host() {
    const [v, set] = useState<string[]>([]);
    return (
      <GlassValueInput
        multi
        suggestions={['East', 'West']}
        addLabel="Append"
        values={v}
        onValuesChange={(n) => {
          set(n);
          values(n);
        }}
        error
        onRetry={retry}
      />
    );
  }
  render(<Host />);
  down(screen.getByRole('button'));
  click(text('Failed to load. Click to retry'));
  expect(retry).toHaveBeenCalledOnce();
  down(text('East'));
  const el = screen.getByRole('textbox');
  fireEvent.focus(el);
  input(el, 'North');
  down(text('Append "North"'));
  expect(values.mock.calls).toEqual([[['East']], [['East', 'North']]]);
  click(document.querySelector('button[aria-label="East"]:not(:disabled)')!);
  expect(values).toHaveBeenLastCalledWith(['North']);
});
it('聚合：表达式退回字段模式，弹出名单按Esc关闭', async () => {
  const cfg = await mount(Aggregate);
  click(label('Use an expression'));
  click(label('Pick a field'));
  click(text('Count'));
  const option = screen.getByRole('option', { name: 'Sum' });
  key(option, 'Escape');
  expect(screen.queryByRole('option', { name: 'Sum' })).toBeNull();
  expect(JSON.stringify(cfg())).not.toContain('sum');
});
it('最近匹配：在等值条件末尾新增行', async () => {
  const cfg = await mount(Join, {
    joinType: 'asof',
    asof: {
      left: 'orders.date',
      right: 'shops.date',
      by: [{ left: 'orders.code', right: 'shops.store' }],
    },
  });
  click(label('Add condition'));
  expect(JSON.stringify(cfg())).toContain('orders.code');
  expect(screen.getAllByLabelText('Add condition').length).toBe(2);
});
it('类型：同类型确认不重置金额格式和错误策略', async () => {
  const cfg = await mount(TypeConvert, {
    conversions: [{ field: 'amount', type: 'decimal', scale: 2, precision: 12, onError: 'fail' }],
  });
  click(text('Decimal'));
  option('Decimal');
  expect(cfg().conversions).toMatchObject([
    { field: 'amount', scale: 2, precision: 12, onError: 'fail' },
  ]);
});
