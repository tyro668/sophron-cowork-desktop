// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useState } from 'react';
import type { AutomationRun } from '../../src/shared/automation/types';
import { AutomationLogs } from '../../src/renderer/features/automation/ui/AutomationLogs';
import {
  WeekdayPicker,
  MonthlyDayPicker,
  TimesEditor,
} from '../../src/renderer/components/settings/schedule/schedule-time-pickers';
import { useAppStore } from '../../src/renderer/store';
import i18n from './i18n-test';
const tr = (key: string) => String(i18n.t(key));
const listArtifacts = vi.fn();
const navigate = vi.fn();
const original = useAppStore.getState().navigateToDataElement;
afterEach(() => {
  cleanup();
  useAppStore.setState({ navigateToDataElement: original });
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});
const btn = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
const click = (name: string | RegExp) => fireEvent.click(btn(name));
function props() {
  const now = Date.now();
  const r: AutomationRun = {
    id: 'a',
    automationId: 'A',
    status: 'failed',
    triggerReason: 'manual',
    queuedAt: null,
    startedAt: now,
    finishedAt: now,
    durationMs: 0,
    error: 'offline',
    artifactCount: 0,
    deliveryStatus: null,
    createdSessionId: null,
    createdAt: now,
  };
  return {
    entries: [
      { automation: { id: 'A', name: 'North' }, run: r },
      {
        automation: { id: 'B', name: 'West' },
        run: {
          ...r,
          id: 'b',
          automationId: 'B',
          error: null,
          status: 'succeeded' as const,
          startedAt: now - 2 * 86400000,
          artifactCount: 1,
        },
      },
      {
        automation: { id: 'C', name: 'East' },
        run: {
          ...r,
          id: 'c',
          automationId: 'C',
          error: null,
          status: 'queued' as const,
          startedAt: null,
          queuedAt: now,
        },
      },
    ],
    tr,
    automations: [],
    isLoading: false,
    onRefresh: vi.fn(),
  };
}
function open() {
  vi.stubGlobal('electronAPI', { automation: { listArtifacts } });
  useAppStore.setState({ navigateToDataElement: navigate });
  const p = props();
  return { ...render(<AutomationLogs {...p} />), p };
}
async function choose(name: string, label: string) {
  fireEvent.keyDown(screen.getByRole('combobox', { name }), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('option', { name: label }));
}
it('自动化日志：选中、刷新、禁用和支路切换，零产物禁用查看', async () => {
  listArtifacts.mockResolvedValue([]);
  const { p, rerender } = open();
  expect(btn('View artifacts').disabled).toBe(true);
  click('View artifacts');
  expect(screen.queryByRole('dialog')).toBeNull();
  click(/West/);
  expect(btn(/West/).getAttribute('aria-pressed')).toBe('true');
  expect(listArtifacts).toHaveBeenCalledWith('b');
  click('Refresh');
  expect(p.onRefresh).toHaveBeenCalledOnce();
  rerender(<AutomationLogs {...p} isLoading />);
  expect(btn('Refresh').disabled).toBe(true);
  click('Refresh');
  expect(p.onRefresh).toHaveBeenCalledOnce();
  click(/East/);
  expect(btn('View artifacts').disabled).toBe(true);
  expect(navigate).not.toHaveBeenCalled();
});
it('自动化日志：大小写搜索、无结果、清空、时间交集、排队归入运行中', async () => {
  listArtifacts.mockResolvedValue([]);
  open();
  const input = screen.getByPlaceholderText('Search runs');
  fireEvent.change(input, { target: { value: ' WeST ' } });
  expect(btn(/West/).getAttribute('aria-pressed')).toBe('true');
  expect(screen.queryByText('North')).toBeNull();
  await choose('All time', 'Last 24 hours');
  expect(screen.getByText('No execution records yet')).toBeTruthy();
  fireEvent.change(input, { target: { value: '' } });
  await choose('All statuses', 'Running');
  expect(btn(/East/).getAttribute('aria-pressed')).toBe('true');
  expect(screen.queryByText('North')).toBeNull();
  await choose('All statuses', 'Failed');
  expect(btn(/North/).getAttribute('aria-pressed')).toBe('true');
  expect(screen.queryByText('East')).toBeNull();
});
it('自动化日志：关闭产物面板不跳转，重开后定位准确的结果表', async () => {
  listArtifacts.mockResolvedValue([
    {
      id: 'item',
      title: 'Orders',
      runId: 'b',
      kind: 'data_output',
      dataRef: { kind: 'result_table', id: 'T123' },
      createdAt: 1,
    },
  ]);
  open();
  click(/West/);
  click('View artifacts');
  const dialog = screen.getByRole('dialog');
  await within(dialog).findByRole('button', { name: /Orders/ });
  fireEvent.click(within(dialog).getByTitle('Close'));
  expect(navigate).not.toHaveBeenCalled();
  click('View artifacts');
  click(/Orders ↗/);
  expect(navigate.mock.calls).toEqual([[{ kind: 'result_table', id: 'T123' }]]);
  expect(screen.queryByRole('dialog')).toBeNull();
});
it('自动化日志：产物失败后关闭再开可重试，不换记录、不重复跳转', async () => {
  listArtifacts
    .mockRejectedValueOnce(new Error('disk offline'))
    .mockResolvedValueOnce([
      { id: 'x', title: 'Recovered', runId: 'b', kind: 'file', createdAt: 1 },
    ]);
  open();
  click(/West/);
  click('View artifacts');
  await screen.findByText(/disk offline/);
  fireEvent.click(screen.getByTitle('Close'));
  click('View artifacts');
  await waitFor(() => expect(listArtifacts.mock.calls).toEqual([['b'], ['b']]));
  expect(await screen.findByText('Recovered')).toBeTruthy();
  expect(screen.queryByText(/disk offline/)).toBeNull();
  expect(navigate).not.toHaveBeenCalled();
});
it('自动化日志：产物清单已返回空数组，不能无限停留在加载中', async () => {
  listArtifacts.mockResolvedValue([]);
  open();
  click(/West/);
  click('View artifacts');
  expect(await screen.findByText(tr('context.noArtifactsYet'))).toBeTruthy();
  expect(screen.queryByText(tr('common.loading'))).toBeNull();
});
it.each([true, false])('星期选择：最后一天不能清空，周日按周一到周日排序 flush=%s', (flush) => {
  const onChange = vi.fn();
  const el = render(<WeekdayPicker value={[0]} tr={tr} onChange={onChange} flush={flush} />);
  click('Sun');
  expect(onChange).not.toHaveBeenCalled();
  click('Thu');
  expect(onChange).toHaveBeenCalledWith([4, 0]);
  el.rerender(<WeekdayPicker value={[4, 0]} tr={tr} onChange={onChange} flush={flush} />);
  click('Thu');
  expect(onChange).toHaveBeenLastCalledWith([0]);
});
it.each([true, false])('执行时刻：修改分钟、增加和删除，至少保留一行 flush=%s', async (flush) => {
  let times: string[] = [];
  function Host() {
    const [values, set] = useState(['08:20']);
    times = values;
    return <TimesEditor times={values} onChange={set} flush={flush} tr={tr} />;
  }
  render(<Host />);
  expect(screen.queryByTitle('Remove')).toBeNull();
  fireEvent.keyDown(btn('08:20'), { key: 'Enter' });
  fireEvent.click(await screen.findByText('45'));
  expect(times).toEqual(['08:45']);
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  click('Add time');
  expect(times).toEqual(['08:45', '09:00']);
  fireEvent.click(screen.getAllByTitle('Remove')[0]);
  expect(times).toEqual(['09:00']);
  expect(screen.queryByTitle('Remove')).toBeNull();
});
it.each(['Enter', ' ', 'click'])('月日：标签 %s 移除并阻止菜单被触发', (key) => {
  const onChange = vi.fn();
  render(<MonthlyDayPicker daysOfMonth={[10, 15]} includeLastDay onChange={onChange} tr={tr} />);
  const target = screen.getAllByLabelText('Remove day')[1];
  fireEvent.pointerDown(target);
  if (key === 'click') fireEvent.click(target);
  else fireEvent.keyDown(target, { key });
  expect(onChange.mock.calls).toEqual([[{ daysOfMonth: [10], includeLastDay: true }]]);
  expect(screen.queryByRole('menu')).toBeNull();
});
it('月日：可按排序追加日期、选月末并单独取消', async () => {
  const onChange = vi.fn();
  const el = render(
    <MonthlyDayPicker daysOfMonth={[20]} includeLastDay={false} onChange={onChange} tr={tr} />
  );
  fireEvent.keyDown(screen.getByText('20').closest('button')!, { key: 'Enter' });
  const menu = within(await screen.findByRole('menu'));
  fireEvent.click(menu.getByText('15'));
  expect(onChange).toHaveBeenCalledWith({ daysOfMonth: [15, 20], includeLastDay: false });
  fireEvent.click(menu.getByText('Last day of month'));
  expect(onChange).toHaveBeenLastCalledWith({ daysOfMonth: [20], includeLastDay: true });
  el.rerender(<MonthlyDayPicker daysOfMonth={[20]} includeLastDay onChange={onChange} tr={tr} />);
  fireEvent.click(menu.getByText('Last day of month'));
  expect(onChange).toHaveBeenLastCalledWith({ daysOfMonth: [20], includeLastDay: false });
});
it('自动化日志：刷新后产物清零，不展示上次的旧记录', async () => {
  listArtifacts.mockResolvedValue([
    { id: 'old', title: 'Old output', kind: 'data_output', runId: 'b', createdAt: 1 },
  ]);
  const { p, rerender } = open();
  click(/West/);
  await screen.findByText('Old output');
  click('View artifacts');
  expect(screen.getByRole('dialog')).toBeTruthy();
  const entries = p.entries.map((x) => ({ ...x, run: { ...x.run, artifactCount: 0 } }));
  rerender(<AutomationLogs {...p} entries={entries} />);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByText('Old output')).toBeNull();
  expect(btn('View artifacts').disabled).toBe(true);
});
