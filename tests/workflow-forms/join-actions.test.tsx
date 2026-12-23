// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { JOIN_CONFLICT_DEFAULTS, type JoinAsofUi } from '../../src/shared/operator-config';
import {
  JoinFieldSettingsDialog,
  type JoinFieldSettingsDialogProps,
} from '../../src/renderer/components/workflow-forms/join/JoinFieldSettingsDialog';
import { JoinAsofSection } from '../../src/renderer/components/workflow-forms/join/JoinAsofSection';
import i18n from '../renderer/i18n-test';
beforeEach(async () => {
  await i18n.changeLanguage('zh');
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    measureText: (s: string) => ({ width: s.length * 10 }),
  } as unknown as CanvasRenderingContext2D);
});
afterEach(cleanup);
const sources = {
  leftFields: ['id', 'time'],
  rightFields: ['key', 'date'],
  leftAlias: 'L',
  rightAlias: 'R',
};
function open(keepItems: JoinFieldSettingsDialogProps['keepItems'] = []) {
  const onConfirm = vi.fn(),
    onCancel = vi.fn();
  const view = render(
    <JoinFieldSettingsDialog
      {...sources}
      leftTitle="Orders"
      rightTitle="Sales"
      keepItems={keepItems}
      conflict={JOIN_CONFLICT_DEFAULTS}
      onCancel={onCancel}
      onConfirm={onConfirm}
    />
  );
  return { ...view, onConfirm, onCancel };
}
const change = (ph: string, value: string) =>
  fireEvent.change(screen.getByPlaceholderText(ph), { target: { value } });
const confirm = () => screen.getByRole('button', { name: '确定' }) as HTMLButtonElement;
it('联接：两侧均取消时不能把空选择保存为默认全选；恢复单列并重开', () => {
  const view = open();
  const all = screen.getAllByLabelText('全部');
  fireEvent.click(all[0]);
  fireEvent.click(all[1]);
  expect(confirm().disabled).toBe(true);
  fireEvent.click(confirm());
  expect(view.onConfirm).not.toHaveBeenCalled();
  fireEvent.click(screen.getByLabelText('key'));
  expect(confirm().disabled).toBe(false);
  change('key', 'key2');
  fireEvent.click(confirm());
  const keep = [{ source: '[R].[key]', alias: 'key2', side: 'right' }];
  expect(view.onConfirm).toHaveBeenCalledWith(keep, {
    strategy: 'suffix',
    leftSuffix: '_left',
    rightSuffix: '_right',
  });
  view.unmount();
  open(keep);
  expect((screen.getByLabelText('id') as HTMLInputElement).checked).toBe(false);
  expect(screen.getByDisplayValue('key2')).toBeTruthy();
});
it('联接：单列、重命名、折叠和后缀修改只在确定时提交', () => {
  const { onConfirm } = open();
  fireEvent.click(screen.getByLabelText('time'));
  change('id', 'oid');
  const heading = screen.getByRole('button', { name: /Orders/ });
  fireEvent.click(heading);
  expect(screen.queryByPlaceholderText('id')).toBeNull();
  fireEvent.click(heading);
  expect(screen.getByDisplayValue('oid')).toBeTruthy();
  change('_left', ' _A ');
  change('_right', '  ');
  expect(onConfirm).not.toHaveBeenCalled();
  fireEvent.click(confirm());
  expect(onConfirm.mock.calls).toEqual([
    [
      [
        { source: '[L].[id]', side: 'left', alias: 'oid' },
        { side: 'right', wildcard: true },
      ],
      { strategy: 'suffix', leftSuffix: '_A', rightSuffix: '_right' },
    ],
  ]);
});
it('联接：切换到前缀模式无需保留旧后缀', async () => {
  const { onConfirm } = open();
  change('_right', '_old');
  fireEvent.click(screen.getByText('按表名加后缀'));
  fireEvent.mouseDown(await screen.findByRole('option', { name: /右表字段加前缀/ }));
  change('right_', 'temp_');
  fireEvent.click(confirm());
  expect(onConfirm.mock.calls[0][1]).toEqual({ strategy: 'right_prefix', rightPrefix: 'temp_' });
});
it.each(['取消', 'Escape'])('联接：%s 只关闭一次，不提交任何更改', (mode) => {
  const { onCancel, onConfirm } = open();
  change('_right', '_B');
  if (mode === 'Escape')
    fireEvent.keyDown(screen.getByPlaceholderText('_right'), { key: 'Escape' });
  else fireEvent.click(screen.getByText('取消'));
  expect(onCancel).toHaveBeenCalledTimes(1);
  expect(onConfirm).not.toHaveBeenCalled();
});
function asof() {
  let current: JoinAsofUi;
  function Host() {
    const [v, set] = useState<JoinAsofUi>({
      operator: '>=',
      leftTime: '',
      rightTime: '',
      tolerance: '',
      by: [],
    });
    current = v;
    return (
      <JoinAsofSection
        {...sources}
        leftColumnTypes={{ time: 'datetime', id: 'integer' }}
        rightColumnTypes={{ date: 'date', key: 'text' }}
        asof={v}
        onAsofChange={(patch) =>
          set((old) => ({
            ...old,
            ...patch,
            by: patch.by ?? old.by,
            tolerance: ('tolerance' in patch ? patch.tolerance : old.tolerance) ?? '',
          }))
        }
      />
    );
  }
  render(<Host />);
  return () => current;
}
it('近邻：左右时间只提供日期类字段，等值键允许普通列，保存限定名', async () => {
  const out = asof();
  for (const [label, name] of [
    ['左表时间', 'time'],
    ['右表时间', 'date'],
    ['[左表字段]', 'id'],
    ['[右表字段]', 'key'],
  ]) {
    fireEvent.mouseDown(screen.getByLabelText(label));
    const items = await screen.findAllByRole('option');
    expect(items).toHaveLength(label.endsWith('时间') ? 1 : 2);
    fireEvent.click(screen.getByRole('option', { name: new RegExp(name) }));
  }
  expect(out()).toMatchObject({
    leftTime: '[L].[time]',
    rightTime: '[R].[date]',
    by: [{ left: '[L].[id]', right: '[R].[key]' }],
  });
  fireEvent.click(screen.getByText('之前最近'));
  fireEvent.mouseDown(await screen.findByRole('option', { name: /最接近/ }));
  expect(out().operator).toBe('nearest');
});
it('近邻：同时编辑秒和毫秒，清空时保留其他分量', () => {
  const out = asof();
  const inputs = screen.getAllByRole('spinbutton');
  for (const [i, v, expected] of [
    [3, '2', '2s'],
    [4, '5', '2005ms'],
    [3, '', '5ms'],
    [4, '0', ''],
  ] as const) {
    fireEvent.change(inputs[i], { target: { value: v } });
    expect(out().tolerance).toBe(expected);
  }
});
it.each([365, 23, 59, 59, 999].map((max, i) => ({ i, max })))(
  '近邻：时间差第 $i 格不超过标明的上限 $max，不进位到相邻格',
  ({ i, max }) => {
    asof();
    const inputs = screen.getAllByRole('spinbutton') as HTMLInputElement[];
    expect(inputs[i].max).toBe(String(max));
    fireEvent.change(inputs[i], { target: { value: String(max + 1) } });
    expect(inputs.map((e) => Number(e.value))).toEqual(inputs.map((_, n) => (i === n ? max : 0)));
  }
);
