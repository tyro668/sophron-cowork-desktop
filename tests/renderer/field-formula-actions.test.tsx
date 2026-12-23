// @vitest-environment happy-dom
import { EditorView } from '@codemirror/view';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, it, expect, vi } from 'vitest';
import './i18n-test';
import { GlassExpressionInput } from '../../src/renderer/components/workflow-forms/shared/GlassExpressionInput';
import { CalculateFieldExpressionInput } from '../../src/renderer/components/workflow-forms/calculate-field/CalculateFieldExpressionInput';
const click = (el: Element) => fireEvent.click(el);
const button = (text: string) => screen.getByText(text, { selector: 'button' });
const field = (name: string) =>
  screen.getByText(name, { selector: 'span.truncate' }).closest('button')!;
const text = () =>
  EditorView.findFromDOM(document.querySelector('.cm-content')!)!.state.doc.toString();
const confirm = () => document.querySelector<HTMLButtonElement>('button[aria-disabled]')!;
function open(value: string) {
  const change = vi.fn();
  render(
    <GlassExpressionInput
      value={value}
      fieldCompletions={['name', 'amount']}
      columnTypes={{ name: 'VARCHAR', amount: 'INTEGER' }}
      aggregateContext="row"
      onChange={change}
    />
  );
  click(screen.getByTestId('expression-preview'));
  return change;
}
afterEach(cleanup);
it('字段搜索忽略两侧空格且清除仅重置筛选', () => {
  open('1');
  const input = screen.getByPlaceholderText('Search fields');
  fireEvent.change(input, { target: { value: ' AMou ' } });
  expect(field('amount')).toBeTruthy();
  expect(screen.queryByText('name', { selector: 'span.truncate' })).toBeNull();
  click(input.parentElement!.querySelector('button')!);
  expect(field('name')).toBeTruthy();
  expect(text()).toBe('1');
});
it('函数搜索可粘贴带空白的名字；收起、展开及清空恢复其它函数', () => {
  open('1');
  const input = screen.getByPlaceholderText('Search functions');
  fireEvent.change(input, { target: { value: ' UPPER ' } });
  expect(screen.getAllByRole('option')).toHaveLength(1);
  const toggle = screen
    .getByText('Text', { selector: 'button[aria-expanded] span.truncate' })
    .closest('button')!;
  click(toggle);
  expect(screen.queryByRole('option')).toBeNull();
  click(toggle);
  expect(screen.getByRole('option').textContent).toContain('upper');
  click(input.parentElement!.querySelector('button')!);
  expect(screen.getAllByRole('option').length).toBeGreaterThan(4);
  expect(text()).toBe('1');
});
it('右击字段与运算符不改动草稿', () => {
  open('1');
  fireEvent.mouseDown(button('+'), { button: 2 });
  fireEvent.mouseDown(field('amount'), { button: 2 });
  expect(text()).toBe('1');
});
it('点击运算符与键盘激活字段各插一次，确认后重开保留公式', () => {
  const change = open('1');
  fireEvent.mouseDown(button('+'));
  click(button('+'));
  fireEvent.click(field('amount'), { detail: 0 });
  expect(text()?.replaceAll(' ', '')).toBe('1+[amount]');
  click(confirm());
  expect(change).toHaveBeenCalledOnce();
  const saved = change.mock.calls[0][0];
  cleanup();
  open(saved);
  expect(text()).toBe(saved);
  expect(confirm().disabled).toBe(false);
});
it('清空后取消可继续编辑，再关闭并放弃不写回', () => {
  const change = open('1');
  click(button('Clear'));
  const cancel = () => screen.getAllByRole('button', { name: 'Cancel' });
  click(cancel().at(-1)!);
  click(button('Keep editing'));
  expect(text()).toBe('');
  click(cancel()[0]);
  click(button('Discard'));
  expect(change).not.toHaveBeenCalled();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByTestId('expression-preview').textContent).toBe('1');
});
it('点击未知字段定位后插入函数，保存仍禁用', () => {
  const change = open('2 + [unknown]');
  click(screen.getByText(/not in the upstream/));
  click(screen.getByRole('option', { name: /upper/i }).querySelector('button')!);
  expect(text()).toBe('2 + upper()[unknown]');
  expect(confirm().disabled).toBe(true);
  click(confirm());
  expect(change).not.toHaveBeenCalled();
});
it('行级聚合一键补窗口再确认', () => {
  const change = open('avg([amount])');
  click(button('Add over ()'));
  expect(screen.queryByTestId('expression-aggregate-issue')).toBeNull();
  click(confirm());
  expect(change).toHaveBeenCalledWith(expect.stringMatching(/avg\(\[amount\]\) over\s*\(\)/i));
});
it('键盘选择函数不改公式，详情插入、别名、示例与双击分别替换空稿', () => {
  open('');
  const option = screen.getByRole('option', { name: /upper/i });
  fireEvent.keyDown(option, { key: 'Enter' });
  expect(option.getAttribute('aria-selected')).toBe('true');
  expect(text()).toBe('');
  click(button('Insert at cursor'));
  expect(text()).toBe('upper()');
  click(button('Clear'));
  click(button('大写()'));
  expect(text()).toBe('大写()');
  click(button('Clear'));
  click(button('Insert example'));
  expect(text()).toMatch(/^upper\(\[.+\]\)$/);
  click(button('Clear'));
  fireEvent.doubleClick(option);
  expect(text()).toBe('upper()');
});
// happy-dom fires selectionchange synchronously while CodeMirror is dispatching.
// Keep editor state, transactions and the React update listener real, not browser selection.
const stopSelection = (event: Event) => event.stopImmediatePropagation();
beforeEach(() => document.addEventListener('selectionchange', stopSelection, true));
afterEach(() => document.removeEventListener('selectionchange', stopSelection, true));
function wizard(scenario: string, value = '') {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    measureText: (s: string) => ({ width: s.length * 8 }),
  } as unknown as CanvasRenderingContext2D);
  const save = vi.fn();
  render(
    <CalculateFieldExpressionInput
      value={value}
      fieldCompletions={['amount', 'name', 'day']}
      columnTypes={{ amount: 'decimal', name: 'text', day: 'date' }}
      onChange={save}
    />
  );
  click(screen.getByTestId('expression-preview'));
  click(screen.getByText('Calculation wizard'));
  click(screen.getByText(scenario));
  return save;
}
afterEach(() => {
  vi.restoreAllMocks();
});
const preview = () => screen.getByTestId('calc-wizard-generated-preview').textContent;
const replace = () => button('Replace formula') as HTMLButtonElement;
function pick(name: string, index = 0) {
  const el = [...document.querySelectorAll('button[aria-haspopup="listbox"]')].filter(
    (b) => !b.closest('.hidden')
  )[index];
  fireEvent.mouseDown(el);
  const choice = [...document.querySelectorAll('[role=listbox] [role=option]')].find(
    (o) => o.textContent?.endsWith(name) && o.hasAttribute('data-index')
  );
  expect(choice, `option ${name}`).toBeDefined();
  click(choice!);
}
function option(current: string, next: string) {
  const trigger = [...document.querySelectorAll('button')].find(
    (b) =>
      b.textContent === current &&
      !b.closest('.hidden') &&
      !b.hasAttribute('role') &&
      !b.hasAttribute('aria-haspopup')
  );
  expect(trigger, current).toBeTruthy();
  click(trigger!);
  const choice = [...document.querySelectorAll('[role=option]')].find(
    (o) => o.hasAttribute('data-index') && o.textContent?.startsWith(next)
  );
  expect(choice, next).toBeTruthy();
  fireEvent.mouseDown(choice!);
}
function group() {
  fireEvent.mouseDown(document.querySelector('div[role=button][aria-expanded]')!);
  click(
    screen.getByText('name', { selector: 'label span' }).closest('label')!.querySelector('input')!
  );
  fireEvent.mouseDown(document.body);
}
const input = (value: string) =>
  fireEvent.change(document.querySelector('input:not([placeholder]),input[placeholder=""]')!, {
    target: { value },
  });
it('窗口统计：值与排序必选，倒序后插入、移除次排序并保留分组', () => {
  wizard('Window statistics');
  expect(replace().disabled).toBe(true);
  pick('amount');
  expect(replace().disabled).toBe(true);
  pick('day', 1);
  group();
  click(screen.getByTitle('Asc'));
  click(screen.getByTitle('Add sort key'));
  pick('amount', 2);
  expect(preview()).toMatch(/day.*desc.*amount/i);
  click(screen.getAllByTitle('Remove sort key')[1]);
  expect(screen.getAllByTitle('Remove sort key')).toHaveLength(1);
  expect(preview()).toMatch(/name.*day.*desc/i);
  expect(replace().disabled).toBe(false);
});
it('范围窗口：按日期改周偏移、结束边界和排除当前记录，替换后确认', () => {
  const save = wizard('Window statistics');
  pick('amount');
  pick('day', 1);
  option('Record count', 'Sort value range');
  input('3');
  option('day', 'week');
  option('Current position', 'Partition end');
  option('None', 'Exclude current record');
  expect(preview()).toMatch(/range.*3 'week' preceding.*unbounded following.*exclude current row/i);
  click(replace());
  expect(confirm().disabled).toBe(false);
  click(confirm());
  expect(save).toHaveBeenCalledWith(expect.stringMatching(/3 'week' preceding/i));
});
it('范围窗口：增加第二排序字段禁止生成，移除后重新可用', () => {
  wizard('Window statistics');
  pick('amount');
  pick('day', 1);
  click(screen.getByTitle('Add sort key'));
  pick('name', 2);
  option('Record count', 'Sort value range');
  expect(replace().disabled).toBe(true);
  click(screen.getAllByTitle('Remove sort key')[1]);
  expect(replace().disabled).toBe(false);
});
it('按年累计：日期与聚合单独选择，财年月份越界或小数禁止生成', () => {
  wizard('Time accumulations');
  pick('amount');
  pick('day', 1);
  option('Sum', 'Average');
  for (const bad of ['0', '13', '1.5']) {
    input(bad);
    expect(replace().disabled).toBe(true);
  }
  input('4');
  expect(preview()).toMatch(/avg.*amount.*day.*4/i);
  expect(replace().disabled).toBe(false);
});
it('比较占比：分组和排序独立，收起排序不带入旧键', () => {
  wizard('Compare with overall / group totals');
  pick('amount');
  option('Aggregate value on every row', 'Row ÷');
  group();
  const toggle = screen.getByText('Sort (optional, off by default)');
  click(toggle);
  pick('day', 1);
  click(screen.getByTitle('Asc'));
  expect(preview()).toMatch(/amount.*\/.*avg.*name.*sort: -\[day\]/i);
  click(toggle);
  expect(preview()).not.toContain('day');
  expect(preview()).toContain('name');
  click(replace());
  expect(text()).not.toContain('day');
});
it('多排序窗口转分组比较只用界面可见的首键，切回仍保留第二个排序', () => {
  wizard('Window statistics');
  pick('amount');
  pick('day', 1);
  click(screen.getByTitle('Add sort key'));
  pick('name', 2);
  click(screen.getByTestId('calc-scenario-window-compare'));
  click(screen.getByText('Sort (optional, off by default)'));
  expect(preview()).toContain('[day]');
  expect(preview()).not.toContain('[name]');
  click(screen.getByTitle('Asc'));
  click(screen.getByText('Window statistics'));
  expect(preview()).toMatch(/day.*name/);
});
