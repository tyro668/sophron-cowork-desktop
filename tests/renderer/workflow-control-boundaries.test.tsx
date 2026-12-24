// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { GlassOptionMultiSelect } from '../../src/renderer/components/workflow-forms/shared/GlassOptionMultiSelect';
import { GlassOverflowTagList } from '../../src/renderer/components/workflow-forms/shared/GlassOverflowTagList';
import { normalizePivotAxes } from '../../src/shared/operator-config/pivot';
import { PipelinesPanel } from '../../src/renderer/components/data-view/data-pipelines/PipelinesPanel';
import { AutomationListPanel } from '../../src/renderer/components/settings/schedule/listPanels';
import type { DataPipeline } from '../../src/renderer/types';
import type { Automation } from '../../src/shared/automation/types';
import i18n from './i18n-test';
const tr = (k: string) => String(i18n.t(k));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it('S01：U1300 未配置、空轴、非法轴时始终返回占位轴，不虚构点击', () => {
  for (const value of [undefined, null, [], [42], [null, 3]])
    expect(normalizePivotAxes(value)).toEqual([{ field: '', values: [], customValues: [] }]);
  expect(normalizePivotAxes([{ field: 'channel', values: [], customValues: [] }])[0].field).toBe(
    'channel'
  );
});
it('S02：U1452 仅用于量宽且不可用，测量副本与真实标签分开', () => {
  const f = vi.fn();
  const { container } = render(<GlassOverflowTagList values={['region']} onRemove={f} />);
  const hidden = container.querySelector<HTMLButtonElement>(
    '[aria-hidden="true"] button[aria-label="region"]'
  )!;
  expect(hidden.disabled).toBe(true);
  expect(hidden.parentElement?.textContent).toBe('region');
  expect(f).not.toHaveBeenCalled();
});
it('S03：U1447 焦点在多选门户内按 Esc，关浮层不清空已选列', () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    measureText: (s: string) => ({ width: s.length * 7 }),
  } as never);
  const f = vi.fn();
  const { container } = render(
    <GlassOptionMultiSelect options={['region', 'sales']} selected={['region']} onChange={f} />
  );
  fireEvent.click(screen.getByLabelText('Select field'));
  const search = screen.getByRole('textbox');
  expect(container.contains(search)).toBe(false);
  search.focus();
  expect(document.activeElement).toBe(search);
  const key = fireEvent.keyDown(search, { key: 'Escape' });
  expect(key).toBe(false);
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(f).not.toHaveBeenCalled();
  expect(container.textContent).toContain('region');
});
const flow = (id: string) =>
  ({
    id,
    name: `Flow ${id}`,
    status: 'draft',
    groupId: 'g',
    createdAt: 1,
    updatedAt: 1,
    nodeCount: 2,
    lastRunAt: null,
  }) as DataPipeline;
const group = { id: 'g', name: 'Ops', scope: 'pipeline' as const, createdAt: 1 };
const props = () => ({
  groups: [group],
  groupCounts: { 'g:g': 2 },
  groupPages: {},
  searchQuery: '',
  actionId: null,
  isLoading: false,
  isCreateDisabled: false,
  onCreate: vi.fn(),
  onSearchChange: vi.fn(),
  onRefresh: vi.fn(),
  onGroupPageChange: vi.fn(),
  onRun: vi.fn(),
  onEdit: vi.fn(),
  onDelete: vi.fn(),
  onDeleteAll: vi.fn(),
  onAssignToGroup: vi.fn(),
  onRenameGroup: vi.fn(),
  onDeleteGroup: vi.fn(),
  onSelect: vi.fn(),
  tr,
});
it('S04：U0371、U0372 选项选中态和业务过滤一致，不将父级 change 冒充选项点击', async () => {
  vi.stubGlobal('electronAPI', {
    data: {
      listPipelineRuns: async (id: string) => [
        { id, pipelineId: id, status: id === 'A' ? 'completed' : 'failed' },
      ],
    },
  });
  const p = props();
  render(<PipelinesPanel {...p} pipelines={[flow('A'), flow('B')]} totalPipelines={2} />);
  const select = screen.getByRole('combobox') as HTMLSelectElement;
  expect([...select.options].map((x) => x.value)).toEqual(['', 'completed', 'failed', 'running']);
  for (const [value, id] of [
    ['failed', 'B'],
    ['completed', 'A'],
    ['', 'A'],
  ]) {
    fireEvent.change(select, { target: { value } });
    await waitFor(() =>
      expect(screen.queryByText('Flow ' + id, { selector: 'td span' })).toBeTruthy()
    );
    expect([...select.options].filter((x) => x.selected).map((x) => x.value)).toEqual([value]);
    if (value)
      expect(
        screen.queryByText('Flow ' + (id === 'B' ? 'A' : 'B'), { selector: 'td span' })
      ).toBeNull();
    else expect(screen.getByText('Flow B', { selector: 'td span' })).toBeTruthy();
  }
  expect(p.onRun).not.toHaveBeenCalled();
});
it.each(['加工 U0383', '兼容自动化 U1141'])(
  'S05：%s 分组重命名取消后重开恢复原名',
  async (area) => {
    const p = props();
    const task: Automation = {
      description: null,
      projectId: null,
      delivery: null,
      id: 'a',
      name: 'Job',
      groupId: 'g',
      trigger: { kind: 'manual', timezone: 'UTC' },
      createdAt: 1,
      updatedAt: 1,
      actionGraph: { version: 1, nodes: [], edges: [] },
      enabled: true,
      status: 'enabled',
      lastError: null,
      lastRunAt: null,
      lastRunStatus: null,
      nextRunAt: null,
      lockedRunId: null,
      concurrencyPolicy: { overlapPolicy: 'skip' },
      failurePolicy: {
        disableOnFailure: false,
        notifyOnFailure: false,
        retry: { enabled: false, maxAttempts: 0, backoffMs: 60000 },
      },
    };
    render(
      area.includes('加工') ? (
        <PipelinesPanel {...p} pipelines={[flow('A'), flow('B')]} totalPipelines={2} />
      ) : (
        <AutomationListPanel
          {...p}
          automations={[task]}
          selectedAutomation={task}
          selectedId={task.id}
        />
      )
    );
    for (let i = 0; i < 2; i++) {
      fireEvent.keyDown(screen.getByRole('button', { name: 'Group actions' }), { key: 'Enter' });
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Rename group' }));
      const e = screen.getByDisplayValue('Ops');
      fireEvent.change(e, { target: { value: 'other' } });
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(screen.queryByRole('dialog')).toBeNull();
    }
    expect(p.onRenameGroup).not.toHaveBeenCalled();
    expect(p.onDeleteGroup).not.toHaveBeenCalled();
  }
);
