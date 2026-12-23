// @vitest-environment happy-dom
import {
  MiniIcon,
  SegmentedControl,
  AutomationPromptPermissionFields,
} from '../../src/renderer/components/settings/schedule/editor-controls';
import { RawTableAutomations } from '../../src/renderer/components/data-view/table-automations';
import { act, waitFor } from '@testing-library/react';
import { useAppStore } from '../../src/renderer/store';
import { ConfirmDialogProvider } from '../../src/renderer/components/ConfirmDialog';
import { dataClient } from '../../src/renderer/features/data/api/data-client';
import { writeFileSync, appendFileSync, unlinkSync } from 'node:fs';
import { AutomationService } from '../../src/main/automation/automation-service';
import { AutomationRunner } from '../../src/main/automation/automation-runner';
import { createDefaultAutomationActionRegistry } from '../../src/main/automation/default-actions';
import { createDataPipelineStore } from '../../src/main/data/data-pipeline-store';
import { jflowTestWorkflow } from '../helpers/jflow-test-workflow';
import Database from 'better-sqlite3';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { migrateMainSchema } from '../../src/main/db/database';
import { createAutomationStore } from '../../src/main/automation/automation-store';
import {
  draftToPayload,
  automationToDraft,
} from '../../src/renderer/components/settings/schedule/model';
import type { AutomationCreateInput } from '../../src/shared/automation/types';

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

// Offline editor to disk: real action components, payload conversion and SQLite.
function diskRoundTrip(draft: AutomationDraft) {
  const root = mkdtempSync(join(tmpdir(), 'action-editor-'));
  const dbPath = join(root, 'jobs.db');
  let raw = new Database(dbPath);
  try {
    migrateMainSchema(raw);
    const created = createAutomationStore({ raw } as never).create(
      draftToPayload(draft, null) as AutomationCreateInput
    );
    raw.close();
    raw = new Database(dbPath);
    const loaded = createAutomationStore({ raw } as never).get(created.id)!;
    expect(loaded.name).toBe(draft.name);
    return automationToDraft(loaded);
  } finally {
    if (raw.open) raw.close();
    rmSync(root, { recursive: true, force: true });
  }
}
function interactive(types: string[] = [], saving = false, initial?: AutomationDraft, bravo = 'b') {
  const base = initial ?? createEmptyDraft('Local job');
  if (!initial)
    base.actionGraph = {
      version: 1,
      nodes: types.map((type, i) => ({
        id: String(i),
        type,
        enabled: true,
        config: type === 'data.pipeline.run' ? { pipelineId: 'a', outputMode: 'persisted' } : {},
      })),
      edges: types
        .slice(1)
        .map((_, i) => ({ id: `e${i}`, sourceNodeId: String(i), targetNodeId: String(i + 1) })),
    };
  let current = base;
  const run = vi.fn();
  const discard = vi.fn();
  const save = vi.fn(() => diskRoundTrip(current));
  function Host() {
    const [draft, set] = useState(base);
    const [picking, setPicking] = useState(false);
    current = draft;
    return (
      <AutomationEditor
        selectedAutomation={task}
        draft={draft}
        projects={[]}
        actionDefinitions={[{ type: 'data.pipeline.run' }] as never}
        dataPipelines={
          [
            { id: 'a', name: 'Alpha' },
            { id: bravo, name: 'Bravo' },
          ] as never
        }
        rawTables={[{ id: 'src', name: 'Raw orders', groupId: null }] as never}
        resultTables={[{ id: 'out', name: 'Totals', groupId: null }] as never}
        appConfig={null}
        isDraftDirty
        isRunning={false}
        isSaving={saving}
        picking={picking}
        setPicking={setPicking}
        unsavedParts={[]}
        onDraftChange={set}
        onActionDraftChange={set}
        onEnabledChange={(enabled) => set({ ...draft, enabled })}
        onDiscardChanges={discard}
        onSave={save}
        onRun={run}
        onBindingsChange={vi.fn()}
        onBack={vi.fn()}
        onGeneratedPipelineSuccess={vi.fn()}
        tr={tr}
      />
    );
  }
  render(<Host />);
  return { run, discard, save, read: () => current, graph: () => current.actionGraph };
}
const press = (element: Element) => fireEvent.click(element);
async function selectAction(from: string, to: string) {
  const btn = screen
    .getAllByRole('combobox')
    .find((e) => e.textContent === tr('schedule.' + from) || e.textContent === from)!;
  fireEvent.keyDown(btn, { key: 'Enter' });
  const label = tr('schedule.' + to);
  press(await screen.findByRole('option', { name: label.startsWith('schedule.') ? to : label }));
}
async function menuItem(trigger: HTMLElement, key: string) {
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
  press(await screen.findByRole('menuitem', { name: tr(key) }));
}
const pipeline = 'data.pipeline.run';
it('主编辑器：空态取消不改图，正式追加只允许已注册动作，关闭不删除已有项', async () => {
  const p = interactive();
  press(screen.getAllByText(tr('schedule.addAction')).at(-1)!);
  const dialog = await screen.findByRole('dialog');
  press(within(dialog).getByTitle(tr('common.close')));
  expect(p.graph().nodes).toHaveLength(0);
  press(byId('add-action'));
  press(await screen.findByText(tr('schedule.dataProcessActionTitle')));
  expect(p.graph().nodes.map((n) => n.type)).toEqual([pipeline]);
  press(byId('add-action'));
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(p.graph().nodes).toHaveLength(1);
});
it('主编辑器：手动与计划切换，状态开关保存到磁盘重开，执行仅分发一次', () => {
  const p = interactive([pipeline]);
  press(screen.getByText(tr('schedule.triggerManual')));
  expect(p.read().trigger.kind).toBe('manual');
  press(screen.getByText(tr('schedule.triggerScheduled')));
  expect(p.read().trigger.kind).toBe('daily');
  press(screen.getByLabelText(tr('schedule.taskStatus')));
  expect(p.read().enabled).toBe(false);
  press(byId('save'));
  expect(p.save.mock.results[0].value).toMatchObject({ enabled: false, triggerMode: 'daily' });
  press(byId('run-now'));
  expect(p.run).toHaveBeenCalledOnce();
  expect(p.save).toHaveBeenCalledOnce();
});
it('主编辑器：切换加工、使用已导入、临时执行、失败继续，磁盘重开后恢复选值', async () => {
  const p = interactive([pipeline]);
  await selectAction('Alpha', 'Bravo');
  await selectAction('inputLatest', 'inputImported');
  await selectAction('executionFormal', 'executionTemporary');
  await selectAction('onFailureStop', 'onFailureContinue');
  press(byId('save'));
  const loaded = p.save.mock.results[0].value;
  expect(loaded.actionGraph.nodes[0]).toMatchObject({
    config: {
      pipelineId: 'b',
      pipelineName: 'Bravo',
      inputVersion: 'imported',
      outputMode: 'temporary',
    },
    failurePolicy: { onFailure: 'continue' },
  });
  cleanup();
  interactive([], false, loaded);
  for (const label of ['inputImported', 'executionTemporary', 'onFailureContinue'])
    expect(screen.getByText(tr('schedule.' + label))).toBeTruthy();
  expect(screen.getByText('Bravo')).toBeTruthy();
});
it.each([
  ['raw', 'Raw orders', 'rawTableId', 'src'],
  ['result', 'Totals', 'resultTableId', 'out'],
])(
  '主编辑器：%s 预览动作选本地表、保存、SQLite 重开验证表 ID 和数量',
  async (mode, name, key, id) => {
    const p = interactive([`data.${mode}.preview`]);
    press(screen.getByTestId(`${mode}-table-tree-select-trigger`));
    press(await screen.findByText(name));
    press(byId('save'));
    expect(p.save.mock.results[0].value.actionGraph.nodes[0].config).toEqual({
      [key]: id,
      limit: 20,
    });
    expect(p.run).not.toHaveBeenCalled();
  }
);
it('主编辑器：移动、移回、删除后按节点重新连线', async () => {
  const p = interactive([pipeline, pipeline, pipeline]);
  const move = (i: number, key: string) =>
    menuItem(screen.getAllByTitle(tr('data.actions.more'))[i], key);
  await move(0, 'schedule.moveDown');
  expect(p.graph().nodes.map((n) => n.id)).toEqual(['1', '0', '2']);
  await move(1, 'schedule.moveUp');
  expect(p.graph().nodes.map((n) => n.id)).toEqual(['0', '1', '2']);
  await move(1, 'common.delete');
  expect(p.graph().edges).toMatchObject([{ sourceNodeId: '0', targetNodeId: '2' }]);
  expect(p.graph().nodes.map((n) => n.id)).toEqual(['0', '2']);
});
it.each(['save', 'run-now', 'add-action', 'discard', 'manual', 'more', 'failure'])(
  '主编辑器正在保存：%s 不接受冲突操作',
  (key) => {
    const p = interactive([pipeline], true);
    const target =
      key === 'manual'
        ? screen.getByText(tr('schedule.triggerManual'))
        : key === 'more'
          ? screen.getByTitle(tr('data.actions.more'))
          : key === 'discard'
            ? screen.getByTitle(tr('schedule.discardChanges'))
            : key === 'failure'
              ? screen.getByLabelText(tr('schedule.onFailureLabel'))
              : byId(key);
    expect((target as HTMLButtonElement).disabled || !!target.closest('fieldset:disabled')).toBe(
      true
    );
    expect(p.run).not.toHaveBeenCalled();
    expect(p.discard).not.toHaveBeenCalled();
    expect(p.save).not.toHaveBeenCalled();
  }
);
it('动作链：上移后切换依赖并还原，仅前驱的失败策略变化', async () => {
  const read = chain();
  const step = within(screen.getAllByTestId('automation-action-step')[1]);
  press(step.getByTitle(tr('schedule.moveUp')));
  expect(read().nodes.map((n) => n.id)).toEqual(['b', 'a', 'c']);
  const choose = (key: string) =>
    menuItem(
      within(screen.getAllByTestId('automation-action-connector')[0]).getByRole('button'),
      key
    );
  await choose('schedule.dependencyAlways');
  expect(read().nodes[0].failurePolicy?.onFailure).toBe('continue');
  expect(read().nodes[1].failurePolicy).toBeUndefined();
  await choose('schedule.dependencyOnSuccess');
  expect(read().nodes[0].failurePolicy?.onFailure ?? 'stop').toBe('stop');
});
// The host wires the two button callbacks to the production service locally;
// no desktop IPC, scheduler, cloud or model is involved.
it.each(['imported', 'latest', 'temporary', 'missing'])(
  '执行闭环 %s：界面选择后存盘，重开执行并检查产物及结果表',
  async (mode) => {
    const root = mkdtempSync(join(tmpdir(), 'run-action-'));
    const catalog = join(root, 'jobs.sqlite');
    const file = join(root, 'orders.csv');
    const dbPath = join(root, 'pipeline.db');
    let raw = new Database(catalog);
    migrateMainSchema(raw);
    let data = createDataPipelineStore(dbPath);
    const csv = 'id,status\nA,ok\nB,other\n';
    writeFileSync(file, csv);
    function backend() {
      const store = createAutomationStore({ raw } as never);
      const registry = createDefaultAutomationActionRegistry({
        automationStore: store,
        dataPipelineStore: data,
        sessionManager: {} as never,
        dataCommandService: {} as never,
      });
      const service = new AutomationService({
        store,
        registry,
        runner: new AutomationRunner({ store, registry }),
      });
      return { store, service };
    }
    try {
      const table = (await data.createRawSource({ sourcePath: file, buildMode: 'single' }))
        .tables[0];
      const flow = await data.createPipeline({ name: 'Bravo' });
      const dest = await data.createResultTable({ name: 'local_result' });
      const graph = jflowTestWorkflow(
        `source x = @id('local:raw/${table.id}')\nx | where [status] = 'ok' | select [id] | write @new('local_result')`
      );
      await data.savePipelineWorkflow(flow.id, {
        nodes: graph.nodes.map((n) =>
          n.type === 'output'
            ? { ...n, config: { outputResultTableId: dest.id, mode: 'replace' } }
            : n
        ),
        edges: graph.edges,
      });
      const ui = interactive([pipeline], false, undefined, flow.id);
      press(screen.getByText(tr('schedule.triggerManual')));
      await selectAction('Alpha', 'Bravo');
      if (mode === 'temporary') await selectAction('executionFormal', 'executionTemporary');
      if (mode === 'imported') await selectAction('inputLatest', 'inputImported');
      const initial = backend();
      let id = '';
      ui.save.mockImplementation(() => {
        const saved = initial.service.create(
          draftToPayload(ui.read(), null) as AutomationCreateInput
        );
        id = saved.id;
        return automationToDraft(saved);
      });
      press(byId('save'));
      expect(id).toBeTruthy();
      cleanup();
      raw.close();
      raw = new Database(catalog);
      if (mode === 'missing') unlinkSync(file);
      else appendFileSync(file, 'C,ok\n');
      const reopened = backend();
      const stored = reopened.store.get(id)!;
      expect(stored.actionGraph.nodes[0].config.pipelineId).toBe(flow.id);
      const p = interactive([], false, automationToDraft(stored), flow.id);
      expect(screen.getByText('Bravo')).toBeTruthy();
      p.run.mockImplementation(() => reopened.service.runNow(id));
      const execute = async () => {
        press(byId('run-now'));
        return (await p.run.mock.results.at(-1)!.value)!;
      };
      const run = await execute();
      expect(p.run).toHaveBeenCalledOnce();
      expect(run.status).toBe(mode === 'missing' ? 'failed' : 'succeeded');
      if (mode === 'missing') {
        expect(reopened.store.listArtifacts(run.id)).toHaveLength(0);
        writeFileSync(file, csv);
        expect((await execute()).status).toBe('succeeded');
        expect(p.run).toHaveBeenCalledTimes(2);
      } else {
        const [artifact] = reopened.store.listArtifacts(run.id);
        if (mode === 'temporary') {
          expect(artifact.summary).toMatch(/2 rows, 1 column/);
          expect(artifact.dataRef).not.toEqual({ kind: 'result_table', id: dest.id });
        } else expect(artifact.dataRef).toEqual({ kind: 'result_table', id: dest.id });
      }
      await data.close();
      data = createDataPipelineStore(dbPath);
      if (mode === 'temporary') {
        expect((await data.getResultTableRecord(dest.id))?.rowCount).toBe(0);
      } else {
        const result = await data.previewBoundTable('result', dest.id);
        expect(result.rows.map((r) => r.id).sort()).toEqual(mode === 'latest' ? ['A', 'C'] : ['A']);
      }
    } finally {
      await data.close();
      raw.close();
      rmSync(root, { recursive: true, force: true });
    }
  }
);
it('主编辑器：对话动作编辑提示词，保存并重开，不启动会话', () => {
  const p = interactive(['conversation.run']);
  const input = screen.getByPlaceholderText(tr('schedule.promptPlaceholder'));
  fireEvent.change(input, { target: { value: 'Summarize locally' } });
  fireEvent.blur(input);
  press(byId('save'));
  expect(p.save.mock.results[0].value.actionGraph.nodes[0].config.prompt).toBe('Summarize locally');
  expect(p.run).not.toHaveBeenCalled();
});

// The association dialog talks to a local adapter, never a channel.
it.each(['raw', 'result'] as const)(
  '主编辑器关联 %s：从选择器进入，关闭后只刷新一次',
  async (kind) => {
    const linked = vi.fn();
    const policy = vi.fn(async () => ({ runOnTrigger: false, runOnChange: true }));
    const list = vi.fn().mockResolvedValue({ automations: [task] });
    vi.stubGlobal('electronAPI', { automation: { list, getTablePolicy: policy } });
    try {
      const props = editor();
      cleanup();
      render(
        <AutomationEditor
          {...props}
          selectedAutomation={task}
          draft={automationToDraft(task)}
          isDraftDirty={false}
          rawTables={[{ id: 'in', name: 'Receipts', groupId: null }] as never}
          resultTables={[{ id: 'out', name: 'Total', groupId: null }] as never}
          onBindingsChange={linked}
        />,
        { wrapper: ConfirmDialogProvider }
      );
      press(screen.getByTestId('both-table-tree-select-trigger'));
      if (kind === 'result') press(await screen.findByText(tr('data.tabs.resultTables')));
      const name = kind === 'result' ? 'Total' : 'Receipts';
      press(await screen.findByText(name));
      const modal = await screen.findByRole('dialog');
      expect(policy).toHaveBeenCalledWith({ kind, tableId: kind === 'raw' ? 'in' : 'out' });
      expect(list).toHaveBeenCalledOnce();
      if (kind === 'result') fireEvent.keyDown(modal, { key: 'Escape' });
      else press(within(modal).getByText(tr('common.close')));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(linked).toHaveBeenCalledOnce();
      expect(props.onSave).not.toHaveBeenCalled();
      expect(props.onRun).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  }
);
it('主编辑器云资源：模拟首次读取错误，重试消除提示，不执行动作', async () => {
  const prior = useAppStore.getState().desktopAuthStatus;
  useAppStore.setState({
    desktopAuthStatus: { ...prior, authenticated: true, apiOrigin: 'https://offline.invalid' },
  });
  const spaces = vi
    .spyOn(dataClient, 'listCloudSpaces')
    .mockRejectedValueOnce(Error('offline'))
    .mockResolvedValue({ spaces: [] } as never);
  try {
    const job = createEmptyDraft('offline');
    job.actionGraph = {
      version: 1,
      nodes: [
        {
          id: 'c',
          enabled: true,
          type: 'cloud.sync',
          config: { direction: 'input', type: 'cloud_table' },
        },
      ],
      edges: [],
    };
    const p = interactive([], false, job);
    const error = await screen.findByTestId('automation-cloud-error-pill');
    expect(error.textContent?.trim()).toBeTruthy();
    press(screen.getByTestId('cloud-retry'));
    await waitFor(() => expect(spaces).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId('automation-cloud-error-pill')).toBeNull();
    expect(p.run).not.toHaveBeenCalled();
    expect(p.save).not.toHaveBeenCalled();
  } finally {
    cleanup();
    useAppStore.setState({ desktopAuthStatus: prior });
    spaces.mockRestore();
  }
});
it('动作链菜单：只显示注册动作，Enter 打开后追加并连接两项', async () => {
  const base = createEmptyDraft('New');
  base.actionGraph = { version: 1, nodes: [], edges: [] };
  let current = base;
  function Host() {
    const [draft, set] = useState(base);
    current = draft;
    return (
      <ActionChainSection
        draft={draft}
        actionDefinitions={[{ type: pipeline }] as never}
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
  for (let n = 1; n <= 2; n++) {
    fireEvent.keyDown(byId('add-action'), { key: 'Enter' });
    const item = await screen.findByRole('menuitem');
    expect(item.textContent).toContain(tr('schedule.dataProcessActionTitle'));
    press(item);
    expect(current.actionGraph.nodes).toHaveLength(n);
  }
  const { edges, nodes } = current.actionGraph;
  expect(nodes.map((n) => n.type)).toEqual([pipeline, pipeline]);
  expect(edges).toMatchObject([{ sourceNodeId: nodes[0].id, targetNodeId: nodes[1].id }]);
  const dep = within(screen.getByTestId('automation-action-connector')).getByRole('button');
  await menuItem(dep, 'schedule.dependencyAlways');
  expect(nodes[0].failurePolicy).toBeUndefined();
  expect(current.actionGraph.nodes[0].failurePolicy?.onFailure).toBe('continue');
});
it('动作链菜单：无注册类型时不可打开空白菜单', () => {
  chain();
  expect(byId('add-action').disabled).toBe(true);
});
it.each(['stop', 'continue'])(
  '动作链独立策略 %s：落盘重开，不改变依赖边及其它节点',
  async (mode) => {
    const read = chain();
    const before = read();
    const select = async (key: string) => {
      const target = within(screen.getAllByTestId('automation-action-step')[1]).getByLabelText(
        tr('schedule.onFailureLabel')
      );
      fireEvent.keyDown(target, { key: 'Enter' });
      press(await screen.findByRole('option', { name: tr('schedule.' + key) }));
    };
    await select('onFailureContinue');
    if (mode === 'stop') await select('onFailureStop');
    const loaded = diskRoundTrip({ ...createEmptyDraft('Chain'), actionGraph: read() });
    expect(loaded.actionGraph.nodes[1].failurePolicy?.onFailure ?? 'stop').toBe(mode);
    expect(loaded.actionGraph.edges).toEqual(before.edges);
    expect(loaded.actionGraph.nodes[0].failurePolicy).toBeUndefined();
  }
);
it('脚本动作：切换输出原始表，保存重开不调用脚本', async () => {
  const list = vi.fn(async () => [{ id: 'pack', name: 'Offline', runtime: 'python' }]);
  vi.stubGlobal('electronAPI', { automation: { scripts: { list } } });
  try {
    const draft = createEmptyDraft('Script');
    draft.actionGraph = {
      version: 1,
      nodes: [{ id: 'n', enabled: true, type: 'script.run', config: { packageId: 'pack' } }],
      edges: [],
    };
    const p = interactive([], false, draft);
    press(screen.getByTestId('raw-table-tree-select-trigger'));
    press(await screen.findByText('Raw orders'));
    press(byId('save'));
    expect(p.save.mock.results[0].value.actionGraph.nodes[0].config).toMatchObject({
      packageId: 'pack',
      rawTableId: 'src',
      rawTableName: 'Raw orders',
    });
    expect(list).toHaveBeenCalled();
    expect(p.run).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});
it('旧云加工：显式迁移为本地结果表，重开不带错误的云端目标', () => {
  const draft = createEmptyDraft('Old');
  draft.actionGraph = {
    version: 1,
    nodes: [
      {
        id: 'n',
        enabled: true,
        type: 'cloud.table.process',
        config: {
          pipelineId: 'a',
          output: {
            location: 'cloud',
            targetTableId: 'remote',
            localResultTableId: 'out',
            writeMode: 'append',
          },
        },
      },
    ],
    edges: [],
  };
  const p = interactive([], false, draft);
  press(screen.getByRole('button', { name: tr('schedule.cloudSync.useLocalOutput') }));
  press(byId('save'));
  expect(p.save.mock.results[0].value.actionGraph.nodes[0].config.output).toMatchObject({
    location: 'local',
    targetTableId: 'out',
    writeMode: 'replace',
  });
  expect(p.run).not.toHaveBeenCalled();
});
it('动作配置：切换加工后丢弃迟到的旧 DSL，读取失败可以收起重试', async () => {
  const graph = jflowTestWorkflow(
    "source x = @id('local:raw/sku')\nx | select [id] | write @new('Local')"
  );
  const has = vi
    .spyOn(dataClient, 'has')
    .mockImplementation((name) => name === 'getPipelineWorkflow');
  let reject!: (e: Error) => void;
  const load = vi
    .spyOn(dataClient, 'getPipelineWorkflow')
    .mockImplementationOnce(
      () =>
        new Promise((_, r) => {
          reject = r;
        })
    )
    .mockRejectedValueOnce(Error('offline'))
    .mockResolvedValue(graph as never);
  try {
    const p = interactive([pipeline]);
    const toggle = () => press(screen.getByText(tr('schedule.currentWorkflowDslPreview')));
    toggle();
    expect(screen.getByRole('status')).toBeTruthy();
    await selectAction('Alpha', 'Bravo');
    await act(async () => reject(Error('stale')));
    expect(screen.queryByText(tr('schedule.workflowDslLoadFailed'))).toBeNull();
    toggle();
    expect(await screen.findByText(tr('schedule.workflowDslLoadFailed'))).toBeTruthy();
    toggle();
    toggle();
    await screen.findByText(/local:raw\/sku/);
    expect(load.mock.calls).toEqual([['a'], ['b'], ['b']]);
    expect(p.run).not.toHaveBeenCalled();
  } finally {
    has.mockRestore();
    load.mockRestore();
  }
});

it('动作配置：切换云同步方向只改当前草稿，不连接云服务', async () => {
  const job = createEmptyDraft('Draft');
  job.actionGraph = {
    version: 1,
    nodes: [
      {
        id: 'a',
        enabled: true,
        type: 'cloud.sync',
        config: { direction: 'input', rawTableId: 'old' },
      },
    ],
    edges: [],
  };
  const p = interactive([], false, job);
  const pick = await screen.findByRole('combobox', { name: tr('schedule.cloudSync.direction') });
  fireEvent.keyDown(pick, { key: 'Enter' });
  press(await screen.findByRole('option', { name: tr('schedule.cloudSync.title') }));
  const config = p.read().actionGraph.nodes[0].config;
  expect(config.direction).toBe('output');
  expect(config.rawTableId).toBeUndefined();
  expect(p.run).not.toHaveBeenCalled();
  expect(p.save).not.toHaveBeenCalled();
});
// Entire local business loop: UI bridges call real service methods; manual trigger only.
it.each(['replace', 'recover', 'unbind'])(
  '订单组合 %s：原始表关联→实际加工执行→结果表与运行账本双库重开',
  async (mode) => {
    const home = mkdtempSync(join(tmpdir(), 'bound-job-'));
    const file = join(home, 'sales.csv');
    const warehouse = join(home, 'sales.db');
    const jobs = join(home, 'jobs.sqlite');
    let db = new Database(jobs);
    migrateMainSchema(db);
    let data = createDataPipelineStore(warehouse);
    function local() {
      const store = createAutomationStore({ raw: db } as never);
      const registry = createDefaultAutomationActionRegistry({
        automationStore: store,
        dataPipelineStore: data,
        sessionManager: {} as never,
        dataCommandService: {} as never,
      });
      const service = new AutomationService({
        store,
        registry,
        runner: new AutomationRunner({ store, registry }),
      });
      return { store, service };
    }
    let backend = local();
    const reopen = async () => {
      cleanup();
      await data.close();
      db.close();
      db = new Database(jobs);
      data = createDataPipelineStore(warehouse);
      backend = local();
    };
    const runNow = vi.fn((id: string) => backend.service.runNow(id));
    vi.stubGlobal('electronAPI', {
      automation: {
        list: async () => backend.service.list(),
        get: async (id: string) => backend.service.get(id),
        update: async (...args: Parameters<AutomationService['update']>) =>
          backend.service.update(...args),
        getTablePolicy: async (...args: Parameters<AutomationService['getTablePolicy']>) =>
          backend.service.getTablePolicy(...args),
        setTablePolicy: async (...args: Parameters<AutomationService['setTablePolicy']>) =>
          backend.service.setTablePolicy(...args),
        runNow,
      },
    });
    try {
      const header = 'ticket,stage,amount\n';
      writeFileSync(file, header + 'X,paid,125\nY,refund,800\nZ,paid,35\n');
      const [table] = (await data.createRawSource({ sourcePath: file, buildMode: 'single' }))
        .tables;
      const flow = await data.createPipeline({ name: 'Bravo' });
      const dest = await data.createResultTable({ name: 'paid_orders' });
      const graph = jflowTestWorkflow(
        `source orders = @id('local:raw/${table.id}')\norders | where [stage] = 'paid' | select [ticket], [amount] | write @new('paid_orders')`
      );
      await data.savePipelineWorkflow(flow.id, {
        nodes: graph.nodes.map((n) =>
          n.type === 'output'
            ? { ...n, config: { outputResultTableId: dest.id, mode: 'replace' } }
            : n
        ),
        edges: graph.edges,
      });
      const ui = interactive([pipeline], false, undefined, flow.id);
      press(screen.getByText(tr('schedule.triggerManual')));
      await selectAction('Alpha', 'Bravo');
      ui.save.mockImplementation(() =>
        automationToDraft(
          backend.service.create(draftToPayload(ui.read(), null) as AutomationCreateInput)
        )
      );
      press(byId('save'));
      expect(ui.save).toHaveBeenCalledOnce();
      cleanup();
      const [task] = backend.service.list().automations;
      const ref = { kind: 'raw' as const, tableId: table.id };
      const open = async () => {
        render(<RawTableAutomations grid rawTable={table} />, { wrapper: ConfirmDialogProvider });
        await act(async () => {});
      };
      const row = () => screen.findByRole('listitem', { name: task.name });
      await open();
      const flag = screen.getByRole('checkbox', {
        name: 'Run with the automation',
      }) as HTMLInputElement;
      const next = !flag.checked;
      press(flag);
      await waitFor(() => expect(flag.disabled).toBe(false));
      expect(backend.service.getTablePolicy(ref).runOnTrigger).toBe(next);
      if (!next) {
        press(flag);
        await waitFor(() => expect(flag.disabled).toBe(false));
      }
      fireEvent.keyDown(screen.getByRole('button', { name: 'Add link' }), { key: 'Enter' });
      press(await screen.findByRole('menuitem', { name: task.name }));
      await row();
      expect(runNow).not.toHaveBeenCalled();
      await reopen();
      const taskFromDb = backend.store.get(task.id)!;
      expect(taskFromDb.tableBindings).toMatchObject([{ ...ref, runOnTrigger: true }]);
      expect(taskFromDb.actionGraph.nodes[0].config.pipelineId).toBe(flow.id);
      expect(backend.service.getTablePolicy(ref).runOnTrigger).toBe(true);
      expect(backend.store.listRuns(task.id)).toHaveLength(0);
      await open();
      if (mode === 'unbind') {
        press(within(await row()).getByRole('button', { name: 'Unlink' }));
        await waitFor(() => expect(screen.queryByRole('listitem', { name: task.name })).toBeNull());
        await reopen();
        expect(backend.store.get(task.id)?.tableBindings).toEqual([]);
        expect(backend.store.get(task.id)?.actionGraph).toEqual(taskFromDb.actionGraph);
        expect(backend.store.listRuns(task.id)).toHaveLength(0);
        expect(runNow).not.toHaveBeenCalled();
        expect((await data.getResultTableRecord(dest.id))?.rowCount).toBe(0);
        return;
      }
      async function run(status: string) {
        const b = within(await row()).getByRole('button', {
          name: tr('data.resultTables.automation.run'),
        }) as HTMLButtonElement;
        await waitFor(() => expect(b.disabled).toBe(false));
        const count = runNow.mock.calls.length;
        press(b);
        expect(runNow).toHaveBeenCalledTimes(count + 1);
        expect(runNow).toHaveBeenLastCalledWith(task.id);
        let id = '';
        await act(async () => {
          const log = await runNow.mock.results[count].value;
          expect(log.status).toBe(status);
          id = log.id;
        });
        await waitFor(() => expect(b.disabled).toBe(false));
        return id;
      }
      const verify = async (expected: string[]) => {
        const result = await data.previewBoundTable('result', dest.id);
        expect(result.rows.map((r) => `${r.ticket}:${r.amount}`).sort()).toEqual(expected);
        expect(result.rows[0]).not.toHaveProperty('stage');
      };
      const first = await run('succeeded');
      const prior = ['X:125', 'Z:35'];
      await verify(prior);
      expect(backend.store.listArtifacts(first)[0].dataRef).toEqual({
        kind: 'result_table',
        id: dest.id,
      });
      let failed = '';
      if (mode === 'recover') {
        unlinkSync(file);
        failed = await run('failed');
        expect((await screen.findByRole('alert')).textContent?.trim()).toBeTruthy();
        await reopen();
        expect(backend.store.listArtifacts(failed)).toHaveLength(0);
        expect(backend.store.get(task.id)?.lockedRunId).toBeNull();
        await verify(prior);
        await open();
      }
      writeFileSync(file, header + 'N,paid,68\nM,refund,22\n');
      const last = await run('succeeded');
      expect(screen.queryByRole('alert')).toBeNull();
      await reopen();
      await verify(['N:68']);
      const history = backend.store.listRuns(task.id);
      expect(history.map((log) => log.status)).toEqual(
        mode === 'recover' ? ['succeeded', 'failed', 'succeeded'] : ['succeeded', 'succeeded']
      );
      expect(history.map((log) => log.id)).toEqual(failed ? [last, failed, first] : [last, first]);
      expect(backend.store.listArtifacts(last)[0].dataRef).toEqual({
        kind: 'result_table',
        id: dest.id,
      });
      expect(backend.store.get(task.id)?.lockedRunId).toBeNull();
    } finally {
      cleanup();
      vi.unstubAllGlobals();
      if (db.open) db.close();
      await data.close();
      rmSync(home, { recursive: true, force: true });
    }
  },
  30000
);

it.each([false, true])('动作配置：编辑节点 B 的提示词、重开并保留边，带映射=%s', (mapped) => {
  const read = chain(mapped);
  const before = structuredClone(read());
  const input = within(screen.getAllByTestId('automation-action-step')[1]).getByPlaceholderText(
    tr('schedule.promptPlaceholder')
  );
  fireEvent.change(input, { target: { value: 'Local review' } });
  fireEvent.blur(input);
  expect(read().nodes.map((n) => n.config.prompt)).toEqual(['a', 'Local review', 'c']);
  expect(read().edges).toEqual(before.edges);
  const loaded = diskRoundTrip({ ...createEmptyDraft('Steps'), actionGraph: read() });
  expect(loaded.actionGraph.nodes.map((n) => n.config.prompt)).toEqual(['a', 'Local review', 'c']);
  expect(loaded.actionGraph.edges).toEqual(before.edges);
});
it.each(['once', 'interval'] as const)(
  'R04 %s 日期面板今天，起止时间约束且确定后不串改',
  async (mode) => {
    const read = mount(mode);
    if (mode === 'interval') fireEvent.click(screen.getByText(tr('schedule.setEndAt')));
    async function now(i: number) {
      const btn = document.querySelectorAll('.lucide-calendar-clock')[i].closest('button')!;
      fireEvent.keyDown(btn, { key: 'Enter' });
      const n = await screen.findByRole('button', { name: tr('datePicker.today') });
      const start = Date.now();
      fireEvent.click(n);
      fireEvent.click(screen.getByRole('button', { name: tr('common.confirm') }));
      return start;
    }
    const start = await now(0);
    const first = read().trigger;
    if (first.kind === 'once') {
      expect(first.runAt).toBeGreaterThanOrEqual(start);
      expect(first.runAt).toBeLessThanOrEqual(Date.now());
      return;
    }
    if (first.kind !== 'interval') throw Error('interval');
    expect(first.startAt).toBeGreaterThanOrEqual(start);
    const end = await now(1);
    const result = read().trigger;
    if (result.kind !== 'interval') throw Error('interval');
    expect(result.startAt).toBe(first.startAt);
    expect(result.endAt).toBeGreaterThan(first.startAt);
    expect(result.endAt).toBeGreaterThanOrEqual(end);
    expect(result.endAt).toBeLessThanOrEqual(Date.now() + 1);
  }
);
it('R05 按月增减最后一天，不改变原来所选日', async () => {
  const read = mount('monthly');
  const before = read().trigger;
  const trigger = screen.getAllByLabelText(tr('schedule.removeMonthDay'))[0].closest('button')!;
  fireEvent.keyDown(trigger, { key: 'Enter' });
  const last = await screen.findByRole('button', { name: tr('schedule.monthLastDay') });
  fireEvent.click(last);
  expect(read().trigger).toEqual({ ...before, includeLastDay: true });
  fireEvent.click(last);
  expect(read().trigger).toEqual(before);
});
it('R06 未接主入口的两个导出组件：切换回传值、禁用不触发', () => {
  const change = vi.fn(),
    click = vi.fn();
  render(
    <>
      <SegmentedControl
        value="one"
        options={[
          { value: 'one', label: 'First' },
          { value: 'two', label: 'Next' },
        ]}
        onChange={change}
      />
      <MiniIcon title="More" onClick={click}>
        +
      </MiniIcon>
      <MiniIcon title="Off" onClick={click} disabled>
        -
      </MiniIcon>
    </>
  );
  fireEvent.click(screen.getByLabelText('Next'));
  expect(change.mock.calls).toEqual([['two']]);
  fireEvent.click(screen.getByLabelText('Off'));
  expect(click).not.toHaveBeenCalled();
  fireEvent.click(screen.getByLabelText('More'));
  expect(click).toHaveBeenCalledTimes(1);
});
it('R07 本地选择模型，不发起模型请求', async () => {
  const cb = vi.fn();
  const conf = {
    activeConfigSetId: 'm1',
    configSets: ['m1', 'm2'].map((id) => ({
      id,
      name: id,
      provider: 'custom',
      activeProfileKey: 'x',
      profiles: { x: { model: 'local-' + id } },
    })),
  };
  render(
    <AutomationPromptPermissionFields
      appConfig={conf as never}
      selectedSkillNames={[]}
      onSelectedSkillNamesChange={vi.fn()}
      onSkillSelectionCommit={vi.fn()}
      value="inspect"
      onChange={vi.fn()}
      placeholder="Enter"
      tr={tr}
      onModelSelect={cb}
    />
  );
  const btn = document.querySelector('button.ui-flush-control[title]')!;
  fireEvent.keyDown(btn, { key: 'Enter' });
  const second = await screen.findByText('m2');
  fireEvent.click(second);
  expect(cb.mock.calls).toEqual([[{ configSetId: 'm2', model: 'local-m2' }]]);
});
