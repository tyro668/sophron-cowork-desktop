// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import type { Automation, AutomationRun } from '../../src/shared/automation/types';
import {
  AutomationListPanel,
  AutomationRunLogPanel,
} from '../../src/renderer/components/settings/schedule/listPanels';
import { PaginationFooter } from '../../src/renderer/components/data-view/data-pagination';
import i18n from './i18n-test';
afterEach(cleanup);
const task: Automation = {
  id: 'first',
  name: 'Load East',
  description: null,
  projectId: null,
  groupId: null,
  createdAt: 1,
  delivery: null,
  lastError: null,
  lastRunAt: null,
  lastRunStatus: null,
  nextRunAt: null,
  lockedRunId: null,
  concurrencyPolicy: { overlapPolicy: 'skip' },
  failurePolicy: {
    disableOnFailure: false,
    notifyOnFailure: true,
    retry: { enabled: false, maxAttempts: 0, backoffMs: 60000 },
  },
  enabled: true,
  status: 'enabled',
  updatedAt: 1,
  trigger: { kind: 'manual', timezone: 'UTC' },
  actionGraph: { version: 1, nodes: [], edges: [] },
};
const other = { ...task, name: 'Load West', id: 'second', updatedAt: 2 };
const tr = (key: string) => key;
const list = (selected: Automation = task) => ({
  automations: [selected, other],
  groups: [],
  selectedId: selected.id,
  searchQuery: '',
  isLoading: false,
  onCreate: vi.fn(),
  onSearchChange: vi.fn(),
  onRefresh: vi.fn(),
  onRun: vi.fn(),
  onEdit: vi.fn(),
  onDelete: vi.fn(),
  onToggleEnabled: vi.fn(),
  onAssignToGroup: vi.fn(),
  onRenameGroup: vi.fn(),
  onDeleteGroup: vi.fn(),
  onSelect: vi.fn(),
  tr,
});
const paged = (selected: Automation = task) => ({
  ...list(selected),
  selectedAutomation: selected,
  groupCounts: { ungrouped: 2 },
  groupPages: {},
  onGroupPageChange: vi.fn(),
});
const text = (key: string) => screen.getByText(key);
const click = (key: string) => fireEvent.click(text(key));
const button = (key: string) => text(key).closest('button') as HTMLButtonElement;
it.each([
  { invalidMetadata: ['trigger'] },
  { actionGraph: { ...task.actionGraph, invalid: true } },
  { lockedRunId: 'in-flight' },
  { status: 'running' as const },
])('paged toolbar rejects unsafe Run for %j without blocking repair', (patch) => {
  const p = paged({ ...task, ...patch } as Automation);
  render(<AutomationListPanel {...p} />);
  expect(button('schedule.runNow').disabled).toBe(true);
  click('schedule.runNow');
  expect(p.onRun).not.toHaveBeenCalled();
  click('schedule.configure');
  expect(p.onEdit).toHaveBeenCalledTimes(1);
});
it('paged list separates row selection, editing, toggle and toolbar requests', () => {
  const p = paged();
  render(<AutomationListPanel {...p} />);
  click(other.name);
  expect(p.onSelect).toHaveBeenCalledWith(other);
  fireEvent.doubleClick(text(task.name));
  expect(p.onEdit).toHaveBeenCalledTimes(1);
  fireEvent.click(within(text(task.name).closest('tr')!).getByRole('switch'));
  expect(p.onToggleEnabled).toHaveBeenCalledWith(task, false);
  expect(p.onSelect).toHaveBeenCalledTimes(1);
  click('schedule.runNow');
  expect(p.onRun).toHaveBeenCalledTimes(1);
  click('schedule.configure');
  expect(p.onEdit).toHaveBeenCalledTimes(2);
  click('schedule.newAutomation');
  expect(p.onCreate).toHaveBeenCalledTimes(1);
  expect(p.onDelete).not.toHaveBeenCalled();
});
it('paged list clears a query with no matches; empty landing can create but not run', () => {
  const p = { ...paged(), automations: [], selectedAutomation: null, selectedId: null };
  const view = render(<AutomationListPanel {...p} searchQuery="east" />);
  click('workspaceEmpty.clearSearch');
  expect(p.onSearchChange).toHaveBeenCalledWith('');
  view.rerender(<AutomationListPanel {...p} />);
  click('schedule.newAutomation');
  expect(p.onCreate).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('schedule.runNow')).toBeNull();
});
it('main list sorts by modification, collapses and restores sections, routes row and toolbar actions to different tasks', () => {
  const p = { ...list(), onNewGroup: vi.fn() };
  const v = render(<AutomationListPanel {...p} />);
  const rows = () =>
    Array.from(v.container.querySelectorAll('.au-task')).map((r) => r.textContent?.slice(0, 9));
  expect(rows()).toEqual([other.name, task.name]);
  click('schedule.columns.updatedAt');
  expect(rows()).toEqual([task.name, other.name]);
  click('automationUI.collapse');
  expect(rows()).toEqual([]);
  click('automationUI.expand');
  expect(rows()).toHaveLength(2);
  const group = v.container.querySelector('.au-section header button')!;
  fireEvent.click(group);
  expect(rows()).toEqual([]);
  fireEvent.click(group);
  click(other.name);
  expect(p.onEdit).toHaveBeenCalledWith(other);
  expect(p.onSelect).not.toHaveBeenCalled();
  const row = text(other.name).closest('.au-task')!;
  fireEvent.click(row);
  expect(p.onSelect).toHaveBeenCalledWith(other);
  const tools = row.querySelectorAll('.au-tools button');
  fireEvent.click(tools[0]);
  expect(p.onRun).toHaveBeenCalledWith(other);
  fireEvent.click(tools[1]);
  expect(p.onEdit).toHaveBeenCalledTimes(2);
  click('schedule.runNow');
  expect(p.onRun).toHaveBeenLastCalledWith(task);
  click('schedule.configure');
  expect(p.onEdit).toHaveBeenLastCalledWith(task);
  click('schedule.newAutomation');
  expect(p.onCreate).toHaveBeenCalledTimes(1);
  click('data.groups.newGroup');
  expect(screen.getByRole('dialog')).toBeTruthy();
  expect(p.onNewGroup).not.toHaveBeenCalled();
});
it('log filters by task name, expands only the chosen record, refreshes and locks refresh while loading', async () => {
  const run: AutomationRun = {
    id: 'r1',
    automationId: task.id,
    status: 'failed',
    triggerReason: 'manual',
    queuedAt: null,
    startedAt: 1,
    finishedAt: 10,
    durationMs: 9,
    error: 'offline failure',
    artifactCount: 0,
    deliveryStatus: null,
    createdSessionId: null,
    createdAt: 1,
  };
  const p = {
    tr,
    onRefresh: vi.fn(),
    isLoading: false,
    automations: [task, other],
    entries: [
      { automation: task, run },
      {
        automation: other,
        run: {
          ...run,
          id: 'r2',
          automationId: other.id,
          status: 'succeeded' as const,
          error: null,
        },
      },
    ],
  };
  const v = render(<AutomationRunLogPanel {...p} />);
  const input = screen.getByPlaceholderText('schedule.runSearch');
  fireEvent.change(input, { target: { value: '  eAsT ' } });
  expect(screen.queryByText(other.name)).toBeNull();
  const count = () => v.container.querySelectorAll('tbody tr').length;
  const n = count();
  click(task.name);
  expect(count()).toBeGreaterThan(n);
  click(task.name);
  expect(count()).toBe(n);
  fireEvent.change(input, { target: { value: '' } });
  expect(text(other.name)).toBeTruthy();
  await chooseMenu(button('schedule.runFilterAllStatus'), 'schedule.runFilterFailed');
  expect(screen.queryByText(other.name)).toBeNull();
  expect(text(task.name)).toBeTruthy();
  await chooseMenu(button('schedule.runFilterAllTime'), 'schedule.runFilter1d');
  expect(screen.queryByText(task.name)).toBeNull();
  await chooseMenu(button('schedule.runFilter1d'), 'schedule.runFilterAllTime');
  expect(text(task.name)).toBeTruthy();
  expect(screen.queryByText(other.name)).toBeNull();
  click('schedule.refresh');
  expect(p.onRefresh).toHaveBeenCalledTimes(1);
  v.rerender(<AutomationRunLogPanel {...p} isLoading />);
  expect(button('schedule.refresh').disabled).toBe(true);
});
it('data footer clamps out-of-range pages, navigates previous, next and numbered pages, then shrinks to one page', () => {
  const onPageChange = vi.fn();
  const footer = (currentPage: number, count = 23) => (
    <PaginationFooter count={count} currentPage={currentPage} onPageChange={onPageChange} />
  );
  const v = render(footer(-1));
  const arrow = (dir: string) =>
    v.container.querySelector(`.lucide-chevron-${dir}`)!.closest('button')!;
  expect(arrow('left').disabled).toBe(true);
  expect(button('1').getAttribute('aria-current')).toBe('page');
  fireEvent.click(arrow('right'));
  expect(onPageChange).toHaveBeenCalledWith(2);
  v.rerender(footer(2));
  click('3');
  expect(onPageChange).toHaveBeenLastCalledWith(3);
  v.rerender(footer(100));
  expect(arrow('right').disabled).toBe(true);
  fireEvent.click(arrow('left'));
  expect(onPageChange.mock.calls).toEqual([[2], [3], [2]]);
  v.rerender(footer(3, 1));
  expect(button('1').getAttribute('aria-current')).toBe('page');
  expect(screen.queryByText('2')).toBeNull();
});
async function chooseMenu(trigger: Element, label: string) {
  fireEvent.keyDown(trigger, { key: 'Enter' });
  const menu = await screen.findByRole('menu');
  fireEvent.click(within(menu).getByText(label));
  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
}
const g = { id: 'g1', name: 'Nightly' };
const grouped = () => ({
  ...list(),
  groups: [g],
  automations: [task, { ...other, groupId: g.id }],
  onNewGroup: vi.fn(),
});
it('row menu sends refresh and delete to the correct handlers, and moves only the chosen row', async () => {
  const p = grouped();
  render(<AutomationListPanel {...p} />);
  const menu = (name: string) =>
    within(text(name).closest('.au-task') as HTMLElement).getByTitle('data.actions.more');
  await chooseMenu(menu(other.name), 'common.refresh');
  expect(p.onRefresh).toHaveBeenCalledTimes(1);
  expect(p.onDelete).not.toHaveBeenCalled();
  await chooseMenu(menu(other.name), 'common.delete');
  expect(p.onDelete.mock.calls).toEqual([[p.automations[1]]]);
  await chooseMenu(menu(task.name), 'data.groups.moveToGroup');
  expect(p.onSelect).toHaveBeenLastCalledWith(task);
  await moveToExisting();
  expect(p.onAssignToGroup.mock.calls).toEqual([[{ groupId: g.id }]]);
  expect(p.onRun).not.toHaveBeenCalled();
});
async function moveToExisting() {
  const dialog = within(await screen.findByRole('dialog'));
  fireEvent.click(dialog.getByRole('radio', { name: g.name }));
  fireEvent.click(dialog.getByText(i18n.t('data.groups.move')));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
}
it('paged toolbar search and move use independent callbacks', async () => {
  const p = { ...paged(), groups: [g] };
  render(<AutomationListPanel {...p} />);
  fireEvent.change(screen.getByPlaceholderText('schedule.searchPlaceholder'), {
    target: { value: 'Load' },
  });
  expect(p.onSearchChange).toHaveBeenCalledWith('Load');
  click('data.groups.moveToGroup');
  await moveToExisting();
  expect(p.onAssignToGroup.mock.calls).toEqual([[{ groupId: g.id }]]);
  expect(p.onEdit).not.toHaveBeenCalled();
});
it('group actions rename a specific group and request its removal without deleting a task', async () => {
  const p = grouped();
  render(<AutomationListPanel {...p} />);
  await chooseMenu(screen.getByTitle('data.groups.actions'), 'data.groups.rename');
  const dialog = within(await screen.findByRole('dialog'));
  const input = dialog.getByRole('textbox');
  expect((input as HTMLInputElement).value).toBe(g.name);
  fireEvent.change(input, { target: { value: '  Daily  ' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(p.onRenameGroup).toHaveBeenCalledWith(g, 'Daily');
  await chooseMenu(screen.getByTitle('data.groups.actions'), 'data.groups.delete');
  expect(p.onDeleteGroup).toHaveBeenCalledWith(g);
  expect(p.onDelete).not.toHaveBeenCalled();
});
it('filters out the active task, disables run and clears search only after group creation succeeds', async () => {
  const p = grouped();
  p.onNewGroup.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  render(<AutomationListPanel {...p} />);
  fireEvent.change(screen.getByPlaceholderText('automationUI.search'), {
    target: { value: 'Load' },
  });
  expect(p.onSearchChange.mock.calls).toEqual([['Load']]);
  fireEvent.keyDown(screen.getByLabelText('automationUI.groups'), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('option', { name: g.name }));
  expect(screen.queryByText(task.name)).toBeNull();
  expect(button('schedule.runNow').disabled).toBe(true);
  click('data.groups.newGroup');
  fireEvent.change(screen.getByLabelText('data.groups.nameLabel'), {
    target: { value: '  Day  ' },
  });
  click('common.confirm');
  await waitFor(() => expect(button('common.confirm').disabled).toBe(false));
  expect(p.onNewGroup.mock.calls).toEqual([['Day']]);
  expect(p.onSearchChange).toHaveBeenCalledTimes(1);
  click('common.confirm');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(p.onNewGroup.mock.calls).toEqual([['Day'], ['Day']]);
  expect(p.onSearchChange).toHaveBeenLastCalledWith('');
  expect(text(task.name)).toBeTruthy();
  expect(button('schedule.runNow').disabled).toBe(false);
});
