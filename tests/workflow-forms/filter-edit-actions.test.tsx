// @vitest-environment happy-dom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, it, vi, expect } from 'vitest';
import '../renderer/i18n-test';
import FormFilter from '../../src/renderer/components/workflow-forms/FormFilter';
import type { DataWorkflowNode } from '../../src/shared/contracts/data';
import { exportStep, parseStep } from '../helpers/jflow-step';
vi.mock('../../src/renderer/hooks/useWorkflowNodeColumnTypes', () => {
  const types = { amount: 'decimal', name: 'text' };
  return { useWorkflowNodeColumnTypes: () => types };
});
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    measureText: (s: string) => ({ width: s.length * 8 }),
  } as unknown as CanvasRenderingContext2D);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
function mount(condition: string) {
  let current = condition;
  function Host() {
    const [node, setNode] = useState<DataWorkflowNode>({
      id: 'n',
      type: 'filter',
      config: { condition },
      label: 'gate',
      pipelineId: 'p',
      x: 0,
      y: 0,
      createdAt: 1,
      updatedAt: 1,
    });
    current = String(node.config.condition);
    return (
      <FormFilter
        node={node}
        pipelineId="p"
        otherNodes={[]}
        fieldCompletions={['amount', 'name']}
        onNodeChange={setNode}
      />
    );
  }
  render(<Host />);
  return () => current;
}
function reopen(condition: string) {
  const parsed = parseStep(
    exportStep({ id: 'test', type: 'filter', config: { condition } }),
    'filter'
  );
  expect(parsed.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  cleanup();
  return mount(String(parsed.operator!.config.condition));
}
const change = (el: Element, value: string) => fireEvent.change(el, { target: { value } });
const edit = (ph: string, value: string) => {
  const el = screen.getByPlaceholderText(ph);
  fireEvent.focus(el);
  change(el, value);
  fireEvent.blur(el);
};
const pickOp = (label: string, next: string) => {
  fireEvent.click(screen.getByText(label));
  fireEvent.mouseDown(screen.getByRole('option', { name: next }));
};
const val = () => screen.getByPlaceholderText('Enter or pick a value') as HTMLInputElement;
const tags = () => screen.getByTestId('filter-row-0').querySelector('input')!;
it('筛选区间：失焦提交两端，DSL 重开仍是数值范围', () => {
  const read = mount('[amount] between 1 and 8');
  edit('Enter or pick a value', '3');
  edit('Value 2', '12');
  expect(read()).toBe('[amount] between 3 and 12');
  reopen(read());
  expect(val().value).toBe('3');
  expect((screen.getByPlaceholderText('Value 2') as HTMLInputElement).value).toBe('12');
});
it('切换列表到等号改值再转排除列表不得恢复旧标签', () => {
  const read = mount("[name] in ('A', 'B')");
  pickOp('In', 'Equals');
  edit('Enter or pick a value', 'New');
  expect(read()).toBe("[name] = 'New'");
  pickOp('Equals', 'Not in');
  expect(read()).toBe("[name] not in ('New')");
  expect(reopen(read())()).toBe(read());
  expect(screen.getByTestId('filter-row-0').textContent).toContain('New');
});
it('输入法选词回车不提前提交单值', () => {
  const read = mount("[name] = 'A'");
  change(val(), 'pin');
  fireEvent.keyDown(val(), { key: 'Enter', isComposing: true, keyCode: 229 });
  expect(read()).toBe("[name] = 'A'");
  change(val(), '品');
  fireEvent.keyDown(val(), { key: 'Enter' });
  expect(read()).toBe("[name] = '品'");
});
it('输入法选词回车不提前追加标签，正式提交仅一次，再退格删除', () => {
  const read = mount("[name] in ('A')");
  change(tags(), 'bei');
  fireEvent.keyDown(tags(), { key: 'Enter', isComposing: true, keyCode: 229 });
  expect(read()).toBe("[name] in ('A')");
  change(tags(), '北');
  fireEvent.keyDown(tags(), { key: 'Enter' });
  expect(read()).toBe("[name] in ('A', '北')");
  fireEvent.keyDown(tags(), { key: 'Backspace' });
  expect(read()).toBe("[name] in ('A')");
});
it('筛选列表：输入带逗号的值保留为单个标签，重新解析仍可删除', () => {
  const read = mount("[name] in ('A')");
  change(tags(), 'B,C');
  fireEvent.keyDown(tags(), { key: 'Enter' });
  expect(read()).toBe("[name] in ('A', 'B,C')");
  const next = reopen(read());
  fireEvent.keyDown(tags(), { key: 'Backspace' });
  expect(next()).toBe("[name] in ('A')");
});
it('编辑窗口表达式并确认，回到值输入清空原表达式', () => {
  const read = mount('[amount] > 4');
  fireEvent.click(screen.getByTestId('filter-use-expression'));
  fireEvent.click(screen.getByTestId('expression-preview'));
  const stop = (event: Event) => event.stopImmediatePropagation();
  document.addEventListener('selectionchange', stop, true);
  try {
    fireEvent.click(screen.getByText('Clear', { selector: 'button' }));
    const el = screen
      .getByText('amount', { selector: '[role=dialog] span.truncate' })
      .closest('button')!;
    fireEvent.click(el);
    fireEvent.click(document.querySelector('button[aria-disabled]')!);
  } finally {
    document.removeEventListener('selectionchange', stop, true);
  }
  expect(read()).toBe('[amount] > [amount]');
  expect(screen.getByTestId('expression-preview').textContent).toBe('[amount]');
  fireEvent.click(screen.getByTestId('filter-use-value'));
  expect(val().value).toBe('');
  edit('Enter or pick a value', '8');
  expect(read()).toBe('[amount] > 8');
});
it('尾部新增、选择字段后填写并翻转整组逻辑', () => {
  const read = mount('[amount] > 4');
  fireEvent.click(screen.getByText('Add condition'));
  expect(screen.getByTestId('filter-row-1')).toBeTruthy();
  fireEvent.mouseDown(
    screen.getByTestId('filter-row-1').querySelector('button[aria-haspopup=listbox]')!
  );
  fireEvent.click(screen.getByRole('option', { name: /name/ }));
  const second = screen.getAllByPlaceholderText('Enter or pick a value')[1];
  change(second, 'West');
  fireEvent.blur(second);
  expect(read()).toMatch(/and .*name.*West/);
  fireEvent.click(screen.getByTitle('Click to toggle AND / OR'));
  expect(read()).toMatch(/or .*name.*West/);
});
it.each(['Add AND condition', 'Add OR condition', 'Duplicate condition'])(
  '行内菜单 %s 仅作用当前行',
  async (label) => {
    const read = mount('[amount] > 4');
    const trigger = screen.getByTitle('Add AND / OR condition');
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByRole('menuitem', { name: label }));
    expect(screen.getByTestId('filter-row-1')).toBeTruthy();
    if (label === 'Duplicate condition') {
      expect(read().match(/amount/g)).toHaveLength(2);
    } else {
      expect(screen.getByTitle('Click to toggle AND / OR').textContent).toBe(
        label.includes('AND') ? 'AND' : 'OR'
      );
      expect(read().match(/amount/g)).toHaveLength(1);
    }
  }
);
