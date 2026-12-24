// @vitest-environment happy-dom
import { cleanup, fireEvent, render, within, screen, act, waitFor } from '@testing-library/react';
import { it, expect, vi, afterEach } from 'vitest';
import type { Automation } from '../../src/shared/automation/types';
import { AutomationList } from '../../src/renderer/features/automation/ui/AutomationList';
import { AutomationDetailView } from '../../src/renderer/components/settings/schedule/AutomationDetailView';
import { ConfirmDialogProvider } from '../../src/renderer/components/ConfirmDialog';
import { automationToDraft } from '../../src/renderer/components/settings/schedule/model';
import i18n from './i18n-test';
const tr = (k: string) => String(i18n.t(k));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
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
const click = (e: Element) => fireEvent.click(e);
const enter = (e: Element) => fireEvent.keyDown(e, { key: 'Enter' });
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
const group = { name: 'East', id: 'g', createdAt: 1 };
const other = { ...task, name: 'Load West', id: 'second', groupId: group.id, updatedAt: 2 };
const list = () => ({
  automations: [task, other],
  groups: [group],
  selectedId: task.id,
  searchQuery: '',
  isLoading: false,
  onSelect: vi.fn(),
  onCreate: vi.fn(),
  onSearchChange: vi.fn(),
  onRefresh: vi.fn(),
  onRun: vi.fn(),
  onEdit: vi.fn(),
  onDelete: vi.fn(),
  onNewGroup: vi.fn(async (_: string) => true),
  onToggleEnabled: vi.fn(),
  onAssignToGroup: vi.fn(),
  onRenameGroup: vi.fn(),
  onDeleteGroup: vi.fn(),
  tr,
});
async function menu(e: Element, name: string) {
  enter(e);
  const item = await screen.findByRole('menuitem', { name });
  click(item);
}
const toolbar = (name: string) =>
  within(document.querySelector<HTMLElement>('.au-list-heading')!).getByRole('button', {
    name,
  }) as HTMLButtonElement;
const more = () => document.querySelector('.au-list-heading .au-icon')!;
it('自动化新版列表：组内翻页不移动其它组，隐藏选中项不能执行', () => {
  const p = list();
  const tasks = Array.from({ length: 20 }, (_, i) => ({
    ...task,
    id: 'id' + i,
    name: 'extra' + i,
    updatedAt: -i,
  }));
  render(<AutomationList {...p} automations={[task, other, ...tasks]} />);
  expect(screen.queryByText('extra19')).toBeNull();
  click(button('Next page'));
  expect(screen.getByText('extra19')).toBeTruthy();
  expect(screen.getByText(other.name)).toBeTruthy();
  const run = () => toolbar(tr('schedule.runNow'));
  expect(run().disabled).toBe(true);
  click(run());
  expect(p.onRun).not.toHaveBeenCalled();
  click(button('Previous page'));
  click(run());
  expect(p.onRun.mock.calls).toEqual([[task]]);
});
it('自动化新版列表：切组后仅显示目标，隐藏任务不能编辑，排序与折叠不执行', async () => {
  const p = list();
  render(<AutomationList {...p} />);
  enter(screen.getByRole('combobox'));
  click(await screen.findByRole('option', { name: group.name }));
  expect(screen.queryByText(task.name)).toBeNull();
  expect(screen.getByText(other.name)).toBeTruthy();
  expect(toolbar(tr('schedule.configure')).disabled).toBe(true);
  click(screen.getByText(tr('schedule.columns.updatedAt')));
  click(screen.getByText(tr('automationUI.collapse')));
  expect(screen.queryByText(other.name)).toBeNull();
  expect(p.onEdit).not.toHaveBeenCalled();
  expect(p.onRun).not.toHaveBeenCalled();
});
it('自动化新版列表：刷新与删除当前任务分别分发', async () => {
  const p = list();
  render(<AutomationList {...p} />);
  await menu(more(), tr('schedule.refresh'));
  expect(p.onRefresh).toHaveBeenCalledOnce();
  expect(p.onDelete).not.toHaveBeenCalled();
  await menu(more(), tr('common.delete'));
  expect(p.onDelete.mock.calls).toEqual([[task]]);
  expect(p.onDeleteGroup).not.toHaveBeenCalled();
});
it('自动化新版列表：组菜单取消重命名、解散不删任务', async () => {
  const p = list();
  render(<AutomationList {...p} />);
  await menu(screen.getByTitle('Group actions'), 'Rename group');
  expect(screen.getByDisplayValue('East')).toBeTruthy();
  click(button('Cancel'));
  expect(p.onRenameGroup).not.toHaveBeenCalled();
  await menu(screen.getByTitle('Group actions'), 'Dissolve group');
  expect(p.onDeleteGroup.mock.calls).toEqual([[group]]);
  expect(p.onDelete).not.toHaveBeenCalled();
});
it('自动化新版列表：新建失败保留组名，显式重试成功', async () => {
  const p = list();
  p.onNewGroup.mockResolvedValueOnce(false);
  render(<AutomationList {...p} />);
  click(button('New group'));
  const input = screen.getByRole('dialog').querySelector('input')!;
  fireEvent.change(input, { target: { value: '  QA  ' } });
  const submit = () =>
    act(async () => {
      fireEvent.submit(input.closest('form')!);
    });
  await submit();
  expect(input.value).toBe('  QA  ');
  expect(screen.getByRole('dialog')).toBeTruthy();
  await submit();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(p.onNewGroup.mock.calls).toEqual([['QA'], ['QA']]);
});
it.each([false, true])(
  '自动化新版列表：移动弹层打开后选择变化或移除记录，不能误改其它任务，移除=%s',
  (missing) => {
    const p = list();
    const { rerender } = render(<AutomationList {...p} />);
    click(button('Move to group'));
    click(within(screen.getByRole('dialog')).getByText('East'));
    rerender(
      <AutomationList
        {...p}
        selectedId={missing ? task.id : other.id}
        automations={missing ? [other] : p.automations}
      />
    );
    const b = screen.queryByRole('button', { name: 'Move' });
    if (b) click(b);
    expect(p.onAssignToGroup).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  }
);
const props = () => ({
  selectedAutomation: task,
  draft: automationToDraft(task),
  projects: [],
  actionDefinitions: [],
  dataPipelines: [],
  rawTables: [{ id: 'in', name: 'Receipts', groupId: null }] as never,
  resultTables: [{ id: 'out', name: 'Total', groupId: null }] as never,
  appConfig: null,
  isDraftDirty: false,
  isSaving: false,
  unsavedParts: [],
  onDraftChange: vi.fn(),
  onActionDraftChange: vi.fn(),
  onEnabledChange: vi.fn(),
  onDiscardChanges: vi.fn(),
  onSave: vi.fn(),
  onRun: vi.fn(),
  onBindingsChange: vi.fn(),
  onBack: vi.fn(),
  onGeneratedPipelineSuccess: vi.fn(),
  tr,
});
it.each(['raw', 'result'])('兼容内嵌详情：关联 %s 策略，关闭仅刷新一次不执行', async (kind) => {
  const p = props();
  const policy = vi.fn(async () => ({ runOnTrigger: true, runOnChange: false }));
  const query = vi.fn(async () => ({ automations: [], groupCounts: {} }));
  vi.stubGlobal('electronAPI', { data: {}, automation: { list: query, getTablePolicy: policy } });
  render(<AutomationDetailView {...p} />, { wrapper: ConfirmDialogProvider });
  click(screen.getByTestId('both-table-tree-select-trigger'));
  if (kind === 'result') click(await screen.findByText('Result tables'));
  click(await screen.findByText(kind === 'raw' ? 'Receipts' : 'Total'));
  const d = await screen.findByRole('dialog');
  expect(policy).toHaveBeenCalledWith({ kind, tableId: kind === 'raw' ? 'in' : 'out' });
  expect(query).toHaveBeenCalledOnce();
  if (kind === 'raw') click(within(d).getByText('Close'));
  else fireEvent.keyDown(d, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(p.onBindingsChange).toHaveBeenCalledOnce();
  expect(p.onSave).not.toHaveBeenCalled();
  expect(p.onRun).not.toHaveBeenCalled();
});
it.each([true, false])('兼容内嵌详情：脏草稿禁止选表，保存中不分发放弃，保存中=%s', (saving) => {
  const p = props();
  render(<AutomationDetailView {...p} isDraftDirty isSaving={saving} />);
  expect(screen.queryByTestId('both-table-tree-select-trigger')).toBeNull();
  const discard = button('Discard changes');
  click(discard);
  expect(p.onDiscardChanges).toHaveBeenCalledTimes(saving ? 0 : 1);
  expect(discard.disabled).toBe(saving);
  expect(p.onRun).not.toHaveBeenCalled();
});
it('当前设置入口：明确传入 picking=false，走新版编辑器而非兼容分支', () => {
  const p = props();
  render(<AutomationDetailView {...p} isRunning={false} picking={false} setPicking={vi.fn()} />);
  expect(screen.getByTestId('automation-basic-header').tagName).toBe('H3');
  click(screen.getByTestId('automation-run-now'));
  expect(p.onRun).toHaveBeenCalledOnce();
  expect(p.onSave).not.toHaveBeenCalled();
});
it('自动化新版列表：目标稳定时移动确认只分发一次', () => {
  const p = list();
  render(<AutomationList {...p} />);
  click(button('Move to group'));
  click(within(screen.getByRole('dialog')).getByText('East'));
  click(button('Move'));
  expect(p.onAssignToGroup.mock.calls).toEqual([[{ groupId: 'g' }]]);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(p.onRun).not.toHaveBeenCalled();
});
it('兼容内嵌详情：保存回传草稿、未改禁保存和运行分流', () => {
  const p = props();
  const { rerender } = render(<AutomationDetailView {...p} isDraftDirty />);
  click(screen.getByTestId('automation-save'));
  expect(p.onSave).toHaveBeenCalledOnce();
  expect(p.onRun).not.toHaveBeenCalled();
  rerender(<AutomationDetailView {...p} />);
  expect((screen.getByTestId('automation-save') as HTMLButtonElement).disabled).toBe(true);
  click(screen.getByTestId('automation-run-now'));
  expect(p.onRun).toHaveBeenCalledOnce();
  expect(p.onSave).toHaveBeenCalledOnce();
});
it('自动化新版列表：Esc 关闭新分组不保存，重新打开输入框为空', () => {
  const p = list();
  render(<AutomationList {...p} />);
  click(button('New group'));
  const e = screen.getByRole('dialog').querySelector('input')!;
  fireEvent.change(e, { target: { value: 'reject' } });
  fireEvent.keyDown(e, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
  click(button('New group'));
  expect(screen.getByRole('dialog').querySelector('input')!.value).toBe('');
  expect(p.onNewGroup).not.toHaveBeenCalled();
});
it.each(['.au-tools', '.au-status'])(
  '自动化新版列表：%s 的双击不能穿透到整行编辑；行双击仍可用',
  (selector) => {
    const p = list();
    render(<AutomationList {...p} />);
    const row = screen.getByText(other.name).closest('.au-task')!;
    fireEvent.doubleClick(row.querySelector(selector + ' button')!);
    expect(p.onEdit).not.toHaveBeenCalled();
    expect(p.onRun).not.toHaveBeenCalled();
    fireEvent.doubleClick(row);
    expect(p.onEdit.mock.calls).toEqual([[other]]);
  }
);
it('自动化新版列表：未选中行菜单明确选中该任务，移动时不能调用旧行', async () => {
  const p = list();
  const { rerender } = render(<AutomationList {...p} />);
  const row = screen.getByText(other.name).closest('.au-task')!;
  const trigger = row.querySelector('button[aria-haspopup="menu"]')!;
  fireEvent.pointerDown(trigger, { button: 0, pointerType: 'mouse', ctrlKey: false });
  expect(p.onSelect).toHaveBeenCalledWith(other);
  rerender(<AutomationList {...p} selectedId={other.id} />);
  click(await screen.findByRole('menuitem', { name: 'Move to group' }));
  click(within(screen.getByRole('dialog')).getByText('Ungrouped'));
  click(button('Move'));
  expect(p.onAssignToGroup.mock.calls).toEqual([[{ groupId: null }]]);
  expect(p.onDelete).not.toHaveBeenCalled();
});
