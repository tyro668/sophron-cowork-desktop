// @vitest-environment happy-dom
import { GlassCommitTextInput } from '../../src/renderer/components/workflow-forms/shared/FormGrid';
import { useState } from 'react';
import { act, render, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getOperatorFormLoader } from '../../src/renderer/components/workflow-forms';
import type { DataWorkflowNode } from '../../src/shared/contracts/data';
import i18n from '../renderer/i18n-test';
vi.mock('../../src/renderer/hooks/useWorkflowNodeColumnTypes', () => {
  const types = { amount: 'decimal', created_at: 'datetime', name: 'text' };
  return { useWorkflowNodeColumnTypes: () => types };
});
vi.mock('../../src/renderer/hooks/useWorkflowNodeColumnValues', () => {
  const data = {
    values: ['甲', '乙'],
    loading: false,
    loaded: true,
    error: false,
    reload: vi.fn(),
  };
  return { useWorkflowNodeColumnValues: () => data };
});
beforeEach(async () => {
  await i18n.changeLanguage('zh');
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
// happy-dom has no canvas; only text metrics are stubbed, not the dropdown.
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    measureText: (s: string) => ({ width: s.length * 12 }),
  } as unknown as CanvasRenderingContext2D);
});
const fields = ['amount', 'created_at', 'name'];
async function mount(type: DataWorkflowNode['type'], config: DataWorkflowNode['config'] = {}) {
  const { default: Form } = await getOperatorFormLoader(type)!();
  const initial: DataWorkflowNode = {
    id: 'n',
    type,
    config: { ...config, untouched: 42 },
    label: '测试节点',
    pipelineId: 'p',
    x: 0,
    y: 0,
    createdAt: 1,
    updatedAt: 1,
  };
  let current = initial;
  function Harness() {
    const [node, change] = useState(initial);
    current = node;
    return (
      <Form
        node={node}
        pipelineId="p"
        fieldCompletions={fields}
        otherNodes={[]}
        sourceNode={{ id: 'source', type: 'input', config: { tableName: 'orders' } }}
        rightSourceNode={{ id: 'other', type: 'input', config: { tableName: 'returns' } }}
        upstreamRowCount={100}
        onNodeChange={change}
      />
    );
  }
  render(<Harness />);
  return () => {
    expect(current).toMatchObject({ id: 'n', type, config: { untouched: 42 } });
    expect(current.updatedAt).toBeGreaterThan(1);
    return current.config;
  };
}
const click = async (el: Element) => {
  await act(async () => {
    fireEvent.click(el);
  });
};
const by = (name: string, i = 0) =>
  Array.from(document.querySelectorAll('button')).filter(
    (b) =>
      (b.getAttribute('title') || b.getAttribute('aria-label') || b.textContent?.trim()) === name
  )[i] as HTMLButtonElement;
const edit = (ph: string, value: string) => {
  const el = screen.getByPlaceholderText(ph);
  fireEvent.focus(el);
  fireEvent.change(el, { target: { value } });
  fireEvent.blur(el);
};
const choose = async (label: string, choice: RegExp) => {
  await click(by(label));
  fireEvent.mouseDown(await screen.findByRole('option', { name: choice }));
};
it.each([
  ['missing_value', 'rules', '添加行', '复制行', '删除行', '添加规则'],
  ['cast', 'conversions', '添加转换', '复制行', '删除转换', '添加转换'],
  ['sort', 'orderBy', '添加排序键', '复制行', '删除排序键', '添加排序键'],
  ['join', 'conditions', '在下方添加', '复制本行', '删除本行', '添加条件'],
  ['aggregate', 'metrics', '在下方添加', '复制本行', '删除本行', '添加聚合'],
  ['derive', 'calculations', '添加计算', '复制行', '删除计算', '添加计算'],
  ['rename', 'mappings', '在下方添加', '复制本行', '删除映射', '添加映射'],
  ['limit', 'orderBy', '添加排序键', '复制行', '删除排序键', '添加排序键'],
  ['pivot', 'using', '在下方添加', '复制本行', '删除本行', '添加度量'],
] as const)(
  '%s：行内新增、复制、按标识移除、末尾追加，保留相邻行和其它配置',
  async (type, key, add, copy, remove, append) => {
    const out = await mount(type);
    const rows = () => out()[key] as { id: string }[];
    await click(by(add));
    expect(rows()).toHaveLength(2);
    const [first, second] = rows();
    expect(first.id).toBeTruthy();
    expect(second.id).toBeTruthy();
    expect(first.id).not.toBe(second.id);
    await click(by(copy));
    expect(rows()).toHaveLength(3);
    const clone = rows()[1];
    expect(clone.id).toBeTruthy();
    expect([first.id, second.id]).not.toContain(clone.id);
    expect(clone).toEqual({ ...first, id: clone.id });
    await click(by(remove, 1));
    expect(rows()).toEqual([first, second]);
    await click(by(append, append === add ? 2 : 0));
    expect(rows()).toHaveLength(3);
    expect(rows().slice(0, 2)).toEqual([first, second]);
  }
);
it('透视：未选字段时不可展开值，新增和删除维度', async () => {
  const out = await mount('pivot');
  expect(by('未显式选择任何值时，默认包含全部值').disabled).toBe(true);
  await click(by('添加透视字段'));
  expect(out().on).toHaveLength(2);
  await click(by('删除透视字段', 1));
  expect(out().on).toHaveLength(1);
});
it('字段选择：全选、单列取消、过滤不丢选择', async () => {
  const out = await mount('select');
  await click(screen.getByTitle('全选'));
  expect(out().fields).toEqual(fields);
  await click(screen.getByLabelText('name'));
  expect(out().fields).toEqual(['amount', 'created_at']);
  edit('搜索字段…', 'amount');
  expect(screen.queryByLabelText('name')).toBeNull();
  expect(out().fields).toEqual(['amount', 'created_at']);
});
it('筛选：复制和移除只影响指定条件', async () => {
  const out = await mount('filter', { condition: '[amount] > 0' });
  await click(by('复制本条'));
  expect(String(out().condition).match(/\[amount\]/g)).toHaveLength(2);
  await click(by('删除此条件', 1));
  expect(String(out().condition).match(/\[amount\]/g)).toHaveLength(1);
});
it('去重：改保留策略', async () => {
  const out = await mount('deduplicate');
  await choose('保留哪条', /最后一条/);
  expect(out().keep).toBe('last');
});
it('排序：改降序，保留排序字段', async () => {
  const out = await mount('sort', { orderBy: [{ field: 'amount', direction: 'asc' }] });
  await choose('排序方式', /降序/);
  expect(out().orderBy).toMatchObject([{ field: 'amount', direction: 'desc' }]);
});
it('类型转换：文本改整数', async () => {
  const out = await mount('cast');
  await choose('文本', /^整数/);
  expect(out().conversions).toMatchObject([{ type: 'integer' }]);
});
it('取样：失焦保存数量、百分比移除偏移量，超过上限给出提示，修正后清除', async () => {
  const out = await mount('limit', { offset: 8 });
  edit('正整数', '101');
  expect(out().limit).toBe(101);
  await choose('单位', /百分比/);
  expect(out().unit).toBe('percent');
  expect(out().offset).toBeUndefined();
  expect(screen.getByText(/100/)).toBeTruthy();
  edit('正整数', '50');
  expect(out().limit).toBe(50);
  expect(screen.queryByText(/100/)).toBeNull();
});
it('逆透视：名称、值列改名，名单匹配为空时不可添加', async () => {
  const out = await mount('unpivot');
  expect(by('添加匹配 (0)').disabled).toBe(true);
  edit('Name', '标签');
  edit('Value', '取值');
  expect(out()).toMatchObject({ nameColumn: '标签', valueColumn: '取值' });
});
it('集合：并集改交集，再改差集', async () => {
  const out = await mount('set_op');
  await choose('合并左右两表中的记录', /^交集/);
  expect(out().operation).toBe('intersect');
  await choose('仅保留两个表共有的记录', /^差集/);
  expect(out().operation).toBe('except');
});
it('展开数组：开启索引列，重命名，关闭后清除索引输出', async () => {
  const out = await mount('unnest');
  const ph = '请输入非空索引名';
  expect(screen.getByPlaceholderText(ph).hasAttribute('disabled')).toBe(true);
  await click(by('索引列: on'));
  expect(out().withIndex).toBe('idx');
  edit(ph, '序号');
  expect(out().withIndex).toBe('序号');
  await click(by('索引列: off'));
  expect(out().withIndex).toBeUndefined();
});
it('断言：违规行输出名称保存与清除', async () => {
  const out = await mount('expect');
  const ph = '可选：违规行写入此名称的输出流';
  edit(ph, '异常行');
  expect(out().rejectStream).toBe('异常行');
  edit(ph, '');
  expect(out().rejectStream).toBeUndefined();
});
it('SQL：筛选字段不改查询，格式化提交至当前节点，不执行查询', async () => {
  const out = await mount('sql', { sql: 'select amount from input where amount>2' });
  edit('搜索字段', 'amount');
  expect(by('插入字段 name')).toBeUndefined();
  expect(by('插入字段 amount')).toBeTruthy();
  await click(by('格式化'));
  expect(out().sql).toBe('SELECT\n    amount\nFROM input\nWHERE amount > 2\n');
});
it('随机取样：保留零种子，修改后按 Esc 还原，Enter 提交新值', async () => {
  const out = await mount('limit', { sampling: 'random', limit: 5, seed: 2 });
  edit('可选', '0');
  expect(out().seed).toBe(0);
  const el = screen.getByPlaceholderText('可选') as HTMLInputElement;
  act(() => el.focus());
  fireEvent.change(el, { target: { value: '7' } });
  fireEvent.keyDown(el, { key: 'Escape' });
  expect(out().seed).toBe(0);
  expect(el.value).toBe('0');
  act(() => el.focus());
  fireEvent.change(el, { target: { value: '9' } });
  fireEvent.keyDown(el, { key: 'Enter' });
  expect(out().seed).toBe(9);
});
it('行数断言：阈值改为零，失焦后更新节点', async () => {
  const out = await mount('expect', { kind: 'row_count', value: 5 });
  edit('0', '0');
  expect(out().value).toBe(0);
});
it('缺失值处理：填写非空默认值，失焦后更新当前字段的规则', async () => {
  const out = await mount('missing_value', {
    rules: [{ id: 's', field: 'name', method: 'literal_fill', value: '原值' }],
  });
  edit('填充值，如 UNKNOWN 或 0', '未填写');
  expect(out().rules).toMatchObject([{ field: 'name', value: '未填写' }]);
});
it.each([true, false])('回车及随后失焦只提交一次；未修改/取消不提交（实时回显=%s）', (echo) => {
  const commit = vi.fn();
  function Host() {
    const [value, set] = useState('甲');
    return (
      <GlassCommitTextInput
        value={value}
        onDraftChange={echo ? set : undefined}
        onCommit={(v) => {
          commit(v);
          set(v);
        }}
      />
    );
  }
  render(<Host />);
  const el = screen.getByRole('textbox') as HTMLInputElement;
  act(() => el.focus());
  fireEvent.change(el, { target: { value: '乙' } });
  expect(commit).not.toHaveBeenCalled();
  fireEvent.keyDown(el, { key: 'Enter' });
  expect(document.activeElement).not.toBe(el);
  expect(commit.mock.calls).toEqual([['乙']]);
  act(() => el.focus());
  fireEvent.change(el, { target: { value: '丙' } });
  fireEvent.keyDown(el, { key: 'Escape' });
  expect(el.value).toBe('乙');
  act(() => el.focus());
  act(() => el.blur());
  expect(commit.mock.calls).toEqual([['乙']]);
});
async function openValues() {
  const out = await mount('pivot', {
    on: [{ field: 'name', values: [], customValues: [] }],
    groupBy: ['amount'],
  });
  await click(screen.getByRole('button', { name: /透视字段「name」/ }));
  expect(screen.getByPlaceholderText('搜索字段值...')).toBeTruthy();
  return () => {
    const cfg = out();
    expect(cfg.groupBy).toEqual(['amount']);
    return cfg.on;
  };
}
it('透视：搜索结果批量切换不影响其他值，可恢复全部值自动纳入', async () => {
  const axes = await openValues();
  await click(screen.getByText('甲'));
  expect(axes()).toMatchObject([{ values: ['甲'] }]);
  edit('搜索字段值...', '乙');
  expect(screen.queryByText('甲')).toBeNull();
  await click(screen.getByTitle('选择或取消当前搜索结果'));
  expect(axes()).toMatchObject([{ values: ['甲', '乙'] }]);
  await click(screen.getByText('全部值（含后续新增值）'));
  expect(axes()).toMatchObject([{ values: [] }]);
});
it.each(['Enter', '确定'])('透视：%s 增加自定义值，再移除，保留原有选择', async (method) => {
  const axes = await openValues();
  await click(screen.getByText('甲'));
  await click(screen.getByTitle('添加自定义值'));
  const el = screen.getByPlaceholderText('输入自定义值');
  fireEvent.change(el, { target: { value: '  ' } });
  expect(by('确定').disabled).toBe(true);
  fireEvent.change(el, { target: { value: '丙' } });
  if (method === 'Enter') fireEvent.keyDown(el, { key: method });
  else await click(by(method));
  expect(axes()).toMatchObject([{ values: ['甲', '丙'], customValues: ['丙'] }]);
  await click(screen.getByTitle('移除自定义值'));
  expect(axes()).toMatchObject([{ values: ['甲'], customValues: [] }]);
});
it('透视：取消自定义值，不写入、重开清空输入', async () => {
  const axes = await openValues();
  await click(screen.getByText('乙'));
  await click(screen.getByTitle('添加自定义值'));
  edit('输入自定义值', '丙');
  await click(by('取消'));
  await click(screen.getByTitle('添加自定义值'));
  expect((screen.getByPlaceholderText('输入自定义值') as HTMLInputElement).value).toBe('');
  expect(axes()).toMatchObject([{ values: ['乙'] }]);
});
