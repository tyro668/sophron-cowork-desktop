// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useState } from 'react';
import type { Automation } from '../../src/renderer/types';
import {
  EditorHeader,
  ExecutionProjectPanel,
  TriggerConditionPanel,
} from '../../src/renderer/components/settings/schedule/editorPanels';
import {
  createEmptyDraft,
  normalizeDraftTrigger,
} from '../../src/renderer/components/settings/schedule/model';
import { ActionChainSection } from '../../src/renderer/components/settings/schedule/action-config-editors';
import type {
  AutomationDraft,
  TriggerMode,
} from '../../src/renderer/components/settings/schedule/types';
import { AutomationEditor } from '../../src/renderer/features/automation/ui/AutomationEditor';
import i18n from './i18n-test';
const tr = (k: string) => String(i18n.t(k));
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
const byId = (id: string) => screen.getByTestId('automation-' + id) as HTMLButtonElement;
function header(selectedAutomation: Automation | null = task, isSaving = false, isDirty = true) {
  const p = {
    draft: createEmptyDraft('Orders'),
    selectedAutomation,
    isSaving,
    isDirty,
    cloudError: { message: 'offline', onRetry: vi.fn() },
    onDraftChange: vi.fn(),
    onEnabledChange: vi.fn(),
    onSave: vi.fn(),
    onRun: vi.fn(),
    onBack: vi.fn(),
    tr,
  };
  render(<EditorHeader {...p} />);
  return p;
}
it.each(['Enter', 'Escape', 'blur', 'blank'])(
  '自动化名称：%s 只提交非空确认值，取消后重开恢复',
  (key) => {
    const p = header();
    const edit = () => fireEvent.click(screen.getByTitle(tr('common.edit')));
    edit();
    const el = screen.getByDisplayValue('Orders');
    fireEvent.change(el, { target: { value: key === 'blank' ? '   ' : '  New  ' } });
    if (key === 'blur' || key === 'blank') fireEvent.blur(el);
    else fireEvent.keyDown(el, { key });
    if (key === 'Escape' || key === 'blank') {
      expect(p.onDraftChange).not.toHaveBeenCalled();
      edit();
      expect(screen.getByDisplayValue('Orders')).toBeTruthy();
    } else expect(p.onDraftChange.mock.calls).toEqual([[{ ...p.draft, name: 'New' }]]);
    expect(p.onSave).not.toHaveBeenCalled();
  }
);
it('自动化详情：重试同步、状态、执行、保存和返回独立分发', () => {
  const p = header();
  fireEvent.click(screen.getByTitle(tr('schedule.cloudSync.retry')));
  expect(p.cloudError.onRetry).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('switch'));
  expect(p.onEnabledChange.mock.calls).toEqual([[false]]);
  expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false');
  expect(p.onRun).not.toHaveBeenCalled();
  fireEvent.click(byId('run-now'));
  expect(p.onRun).toHaveBeenCalledOnce();
  expect(p.onSave).not.toHaveBeenCalled();
  fireEvent.click(byId('save'));
  expect(p.onSave).toHaveBeenCalledOnce();
  fireEvent.click(byId('editor-back'));
  expect(p.onBack).toHaveBeenCalledOnce();
});
it('新建没有执行入口、未改动禁用保存', () => {
  const p = header(null, false, false);
  expect(screen.queryByTestId('automation-run-now')).toBeNull();
  expect(byId('save').disabled).toBe(true);
  fireEvent.click(byId('save'));
  expect(p.onSave).not.toHaveBeenCalled();
});
it.each(['invalid graph', 'invalid metadata', 'running', 'locked', 'saving'])(
  '自动化详情：%s 不能触发执行',
  (s) => {
    const a = { ...task };
    if (s === 'invalid graph') a.actionGraph = { ...task.actionGraph, invalid: true };
    if (s === 'invalid metadata') a.invalidMetadata = ['trigger'];
    if (s === 'running') a.status = 'running';
    if (s === 'locked') a.lockedRunId = 'r2';
    const p = header(a, s === 'saving');
    expect(byId('run-now').disabled).toBe(true);
    fireEvent.click(byId('run-now'));
    expect(p.onRun).not.toHaveBeenCalled();
    if (s === 'saving') {
      expect(byId('save').disabled).toBe(true);
      expect((screen.getByRole('switch') as HTMLButtonElement).disabled).toBe(true);
      expect((screen.getByTitle(tr('common.edit')) as HTMLButtonElement).disabled).toBe(true);
    }
  }
);
async function choose(idx: number, label: string) {
  fireEvent.keyDown(screen.getAllByRole('combobox')[idx], { key: 'Enter' });
  fireEvent.click(await screen.findByRole('option', { name: label }));
}
function mount(mode: TriggerMode, section = 'trigger') {
  const draft = createEmptyDraft('load');
  draft.triggerMode = mode;
  draft.trigger = normalizeDraftTrigger(mode, { kind: 'manual', timezone: 'UTC' });
  let current = draft;
  const projects = [{ id: 'p1', name: 'Store A', cwd: '/', createdAt: 1, updatedAt: 2 }];
  function Host() {
    const [d, set] = useState(draft);
    current = d;
    const p = { draft: d, projects, tr, onDraftChange: set };
    return section === 'trigger' ? (
      <TriggerConditionPanel {...p} triggerDirty nextRunAt={1} />
    ) : (
      <ExecutionProjectPanel {...p} />
    );
  }
  render(<Host />);
  return () => current;
}
it.each(['file_change', 'daily'] as const)(
  '执行项目：%s 同步项目和文件变更触发条件并允许清空',
  async (mode) => {
    const read = mount(mode, 'project');
    const before = read();
    await choose(0, 'Store A');
    expect(read()).toEqual({
      ...before,
      projectId: 'p1',
      trigger: mode === 'daily' ? before.trigger : { ...before.trigger, projectId: 'p1' },
    });
    await choose(0, tr('schedule.projectPlaceholder'));
    expect(read()).toEqual(before);
  }
);
it('定时触发：手动转按周、按月和单次，不带旧的下一次时间', async () => {
  const read = mount('manual');
  await choose(0, tr('schedule.triggerScheduled'));
  expect(read().trigger).toMatchObject({ kind: 'daily', timezone: 'UTC' });
  expect(screen.getByText(tr('schedule.nextRunAfterSave'))).toBeTruthy();
  fireEvent.click(screen.getByText('Add time'));
  expect(read().trigger).toMatchObject({ times: ['09:00', '10:00'] });
  await choose(2, tr('schedule.modeWeekly'));
  fireEvent.click(screen.getByRole('button', { name: 'Sun' }));
  expect(read().trigger).toMatchObject({ kind: 'weekly', weekdays: expect.arrayContaining([0]) });
  fireEvent.click(screen.getByText('Add time'));
  expect(read().trigger).toMatchObject({ times: ['09:00', '10:00'] });
  await choose(2, tr('schedule.modeMonthly'));
  fireEvent.click(screen.getByText('Add time'));
  expect(read().trigger).toMatchObject({ kind: 'monthly', times: ['09:00', '10:00'] });
  await choose(1, tr('schedule.modeOnce'));
  expect(read().trigger).toMatchObject({ kind: 'once', runAt: expect.any(Number) });
  await choose(0, tr('schedule.triggerManual'));
  expect(read().trigger).toEqual({ kind: 'manual', timezone: 'UTC' });
  expect(screen.queryByText(tr('schedule.nextRunAfterSave'))).toBeNull();
});
it('间隔触发：手工改间隔与单位并设置一天后的终点', async () => {
  const read = mount('daily');
  await choose(1, tr('schedule.familyInterval'));
  const start = read().trigger;
  if (start.kind !== 'interval') throw Error('not interval');
  fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '7' } });
  await choose(2, tr('schedule.repeatUnitMinute'));
  fireEvent.click(screen.getByText(tr('schedule.setEndAt')));
  expect(read().trigger).toEqual({
    ...start,
    every: 7,
    unit: 'minute',
    endAt: start.startAt + 86400000,
  });
  expect(screen.queryByText(tr('schedule.setEndAt'))).toBeNull();
});
it.each(['-2', '0', '1.5', '2.7', ''])(
  '间隔 %j：与调度器一致，界面不保留负数、小数或空值',
  (value) => {
    const read = mount('interval');
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value } });
    const every = Math.max(1, Math.floor(Number(value)));
    expect(read().trigger).toMatchObject({ every });
    expect((screen.getByRole('spinbutton') as HTMLInputElement).value).toBe(String(every));
  }
);
function chain(mapped = false) {
  const draft = createEmptyDraft('test');
  draft.actionGraph = {
    version: 1,
    nodes: ['a', 'b', 'c'].map((id) => ({
      type: 'conversation.run',
      id,
      enabled: true,
      config: { prompt: id },
    })),
    edges: [
      {
        id: 'ab',
        sourceNodeId: 'a',
        targetNodeId: 'b',
        ...(mapped ? { inputKey: 'previous' } : {}),
      },
      { id: 'bc', sourceNodeId: 'b', targetNodeId: 'c' },
    ],
  };
  let current = draft;
  function Host() {
    const [state, set] = useState<AutomationDraft>(draft);
    current = state;
    return (
      <ActionChainSection
        draft={state}
        actionDefinitions={[]}
        dataPipelines={[]}
        rawTables={[]}
        resultTables={[]}
        appConfig={null}
        onDraftChange={set}
        onGeneratedPipelineSuccess={vi.fn()}
        tr={tr}
      />
    );
  }
  render(<Host />);
  return () => current.actionGraph;
}
it('动作链：下移与删除重建线性依赖，不篡改输入', () => {
  const read = chain();
  const step = (idx: number) => within(screen.getAllByTestId('automation-action-step')[idx]);
  fireEvent.click(step(0).getByTitle(tr('schedule.moveDown')));
  expect(read().nodes.map((n) => n.id)).toEqual(['b', 'a', 'c']);
  expect(read().edges.map((e) => [e.sourceNodeId, e.targetNodeId])).toEqual([
    ['b', 'a'],
    ['a', 'c'],
  ]);
  fireEvent.click(step(1).getByTitle(tr('common.delete')));
  expect(read().nodes.map((n) => n.config.prompt)).toEqual(['b', 'c']);
  expect(read().edges.map((e) => [e.sourceNodeId, e.targetNodeId])).toEqual([['b', 'c']]);
});
it('非线性动作图：有输入映射时不暴露增删与移动，不扁平化旧边', () => {
  const read = chain(true);
  const initial = read();
  expect(screen.queryByTestId('automation-add-action')).toBeNull();
  expect(screen.queryByTitle(tr('schedule.moveUp'))).toBeNull();
  for (const b of screen.queryAllByTitle(tr('common.delete'))) {
    expect((b as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(b);
  }
  expect(read()).toEqual(initial);
});
function editor(a: Automation = task, saving = false, running = false) {
  const props = {
    selectedAutomation: a,
    draft: createEmptyDraft('Edit flow'),
    projects: [],
    actionDefinitions: [],
    dataPipelines: [],
    rawTables: [],
    resultTables: [],
    appConfig: null,
    isDraftDirty: true,
    isRunning: running,
    isSaving: saving,
    picking: false,
    setPicking: vi.fn(),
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
  };
  render(<AutomationEditor {...props} />);
  return props;
}
it.each(['running', 'locked', 'invalid graph', 'invalid metadata', 'submitting', 'saving'])(
  '主编辑器：%s 不执行',
  (s) => {
    const a = { ...task };
    if (s === 'invalid graph') a.actionGraph = { ...task.actionGraph, invalid: true };
    if (s === 'invalid metadata') a.invalidMetadata = ['trigger'];
    if (s === 'running') a.status = 'running';
    if (s === 'locked') a.lockedRunId = 'r2';
    const p = editor(a, s === 'saving', s === 'submitting');
    expect(byId('run-now').disabled).toBe(true);
    fireEvent.click(byId('run-now'));
    expect(p.onRun).not.toHaveBeenCalled();
  }
);
it('主编辑器：输入法确认不提前提交，失焦只提交一次，执行、保存、放弃与返回各自分发', () => {
  const p = editor();
  fireEvent.click(screen.getByTitle(tr('common.edit')));
  const name = screen.getByDisplayValue('Edit flow');
  name.focus();
  fireEvent.change(name, { target: { value: ' 新名称 ' } });
  fireEvent.keyDown(name, { key: 'Enter', isComposing: true });
  expect(p.onDraftChange).not.toHaveBeenCalled();
  fireEvent.keyDown(name, { key: 'Enter' });
  expect(p.onDraftChange.mock.calls).toEqual([[{ ...p.draft, name: '新名称' }]]);
  fireEvent.click(byId('run-now'));
  expect(p.onRun).toHaveBeenCalledOnce();
  expect(p.onSave).not.toHaveBeenCalled();
  fireEvent.click(byId('save'));
  expect(p.onSave).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByTitle(tr('schedule.discardChanges')));
  expect(p.onDiscardChanges).toHaveBeenCalledOnce();
  fireEvent.click(byId('editor-back'));
  expect(p.onBack).toHaveBeenCalledOnce();
});
it('按天：多次添加时间不会悄悄合并，跳过已选整点并跨过午夜', () => {
  const read = mount('daily');
  for (let i = 0; i < 15; i++) fireEvent.click(screen.getByText('Add time'));
  const trigger = read().trigger;
  if (trigger.kind !== 'daily') throw Error('not daily');
  expect(trigger.times).toEqual(
    Array.from({ length: 16 }, (_, i) => String((9 + i) % 24).padStart(2, '0') + ':00')
  );
});
