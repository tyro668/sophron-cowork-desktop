// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useState, type ComponentProps } from 'react';
import { GlassOptionMultiSelect } from '../../src/renderer/components/workflow-forms/shared/GlassOptionMultiSelect';
import { CalculationFunctionWizard } from '../../src/renderer/components/workflow-forms/calculate-field/CalculationFunctionWizard';
import '../renderer/i18n-test';
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    measureText: (text: string) => ({ width: text.length * 9 }),
  } as unknown as CanvasRenderingContext2D);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const options = ['date', 'amount', 'region'];
it.each(['scroll', 'collapse'] as const)(
  '多选 %s：禁用时清空、移除、箭头都不可用；解锁后再清空',
  (overflow) => {
    const p = {
      options,
      selected: ['amount'],
      overflow,
      onChange: vi.fn(),
      onClear: vi.fn(),
      onRemove: vi.fn(),
    };
    const v = render(<GlassOptionMultiSelect {...p} disabled />);
    const trigger = v.container.querySelector('[aria-expanded]')!;
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    const buttons = Array.from(trigger.querySelectorAll('button'));
    expect(buttons.length).toBeGreaterThanOrEqual(2);
    for (const b of buttons) fireEvent.click(b);
    expect(p.onClear).not.toHaveBeenCalled();
    expect(p.onRemove).not.toHaveBeenCalled();
    expect(p.onChange).not.toHaveBeenCalled();
    expect(buttons.every((b) => b.disabled)).toBe(true);
    v.rerender(<GlassOptionMultiSelect {...p} />);
    fireEvent.click(buttons.at(-2)!);
    expect(p.onClear).toHaveBeenCalledOnce();
    expect(p.onRemove).not.toHaveBeenCalled();
  }
);
it('多选：受控面板禁用后不可继续通过列表编辑；解锁后恢复受控展开', () => {
  const p = {
    options,
    selected: ['region'],
    open: true,
    onChange: vi.fn(),
    onToggle: vi.fn(),
    dropdown: 'inline' as const,
  };
  const v = render(<GlassOptionMultiSelect {...p} />);
  const trigger = v.container.querySelector('[aria-expanded]')!;
  expect(screen.getByRole('textbox')).toBeTruthy();
  v.rerender(<GlassOptionMultiSelect {...p} disabled />);
  expect(trigger.getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(p.onToggle).not.toHaveBeenCalled();
  v.rerender(<GlassOptionMultiSelect {...p} />);
  fireEvent.mouseDown(trigger);
  expect(p.onToggle).toHaveBeenCalledOnce();
  expect(p.onChange).not.toHaveBeenCalled();
});
it.each(['inline', 'portal'] as const)(
  '多选 %s：去掉失效列、搜索后部分全选反选、单项移除和关闭',
  (dropdown) => {
    let result: string[] = [];
    function Host() {
      const [items, set] = useState(['removed', 'date']);
      result = items;
      return (
        <GlassOptionMultiSelect
          options={options}
          selected={items}
          overflow="scroll"
          dropdown={dropdown}
          onChange={set}
        />
      );
    }
    const v = render(<Host />);
    const trigger = v.container.querySelector('[aria-expanded]')!;
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    const search = screen.getByRole('textbox');
    const checks = () => screen.getAllByRole('checkbox');
    const select = (el: Element) => {
      fireEvent.mouseDown(el.closest('label')!);
      fireEvent.click(el);
    };
    select(checks()[1]);
    expect(result).toEqual(['date']);
    fireEvent.change(search, { target: { value: ' O ' } });
    expect(checks()).toHaveLength(3);
    select(checks()[0]);
    expect(result).toEqual(['date', 'amount', 'region']);
    select(checks()[0]);
    expect(result).toEqual(['date']);
    select(checks()[1]);
    expect(result).toEqual(['date', 'amount']);
    const remove = trigger.querySelector('button')!;
    fireEvent.mouseDown(remove);
    fireEvent.click(remove);
    expect(result).toEqual(['amount']);
    const arrow = trigger.querySelectorAll('button')[1];
    fireEvent.mouseDown(arrow);
    fireEvent.click(arrow);
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  }
);
function wizard(initialInput: ComponentProps<typeof CalculationFunctionWizard>['initialInput']) {
  const insert = vi.fn(),
    replace = vi.fn();
  render(
    <CalculationFunctionWizard
      tr={(key) => key}
      fieldCompletions={options}
      initialInput={initialInput}
      currentExpression="[amount]*2"
      onInsertAtCursor={insert}
      onReplace={replace}
    />
  );
  return {
    insert,
    replace,
    add: screen.getByText('calcFieldInsertAtCursor') as HTMLButtonElement,
    swap: screen.getByText('calcFieldReplaceFormula') as HTMLButtonElement,
    preview: screen.getByTestId('calc-wizard-generated-preview'),
  };
}
it('公式向导：生成额按区汇总，插入与替换只使用预览表达式', () => {
  const w = wizard({ functionId: 'sum', value: 'amount', partitionBy: ['region'] });
  const formula = 'group(sum([amount])) over(partition by [region])';
  expect(w.preview.textContent).toContain(formula);
  fireEvent.click(w.add);
  expect(w.insert.mock.calls).toEqual([[formula]]);
  expect(w.replace).not.toHaveBeenCalled();
  fireEvent.click(w.swap);
  expect(w.replace.mock.calls).toEqual([[formula]]);
  expect(w.insert).toHaveBeenCalledOnce();
});
it('公式向导：无度量禁止插入或替换，直接切换场景或函数也不会提交', () => {
  const w = wizard({ functionId: 'sum', value: '' });
  for (const b of [w.add, w.swap]) {
    expect(b.disabled).toBe(true);
    fireEvent.click(b);
  }
  const scenarios = within(screen.getAllByRole('listbox')[0]);
  fireEvent.click(scenarios.getByText('calcFieldScenarioRanking'));
  const list = () => within(screen.getAllByRole('listbox')[1]).getAllByRole('option');
  fireEvent.click(list()[1]);
  expect(list()[1].getAttribute('aria-selected')).toBe('true');
  fireEvent.click(screen.getByTestId('calc-scenario-window-compare'));
  fireEvent.click(list()[2]);
  expect(list()[2].getAttribute('aria-selected')).toBe('true');
  expect(w.insert).not.toHaveBeenCalled();
  expect(w.replace).not.toHaveBeenCalled();
});
it('公式向导：分桶数必须是正整数，改回后只提交最新值', () => {
  const w = wizard({
    functionId: 'ntile',
    extraParameter: '4',
    orderBy: [{ field: 'amount', direction: 'desc' }],
  });
  const input = screen.getByDisplayValue('4');
  fireEvent.change(input, { target: { value: '0' } });
  expect(w.swap.disabled).toBe(true);
  fireEvent.change(input, { target: { value: '8' } });
  expect(w.swap.disabled).toBe(false);
  fireEvent.click(w.swap);
  expect(w.replace.mock.calls).toEqual([['ranking(ntile(8)) over(order by [amount] desc)']]);
});
