// @vitest-environment happy-dom
import { ConfirmDialogProvider } from '../../src/renderer/components/ConfirmDialog';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { DataRawTable, DataPipeline } from '../../src/renderer/types';
import { PipelinesPanel } from '../../src/renderer/components/data-view/data-pipelines/PipelinesPanel';
import { RawTablesPanel } from '../../src/renderer/components/data-view/raw-tables';
import i18n from './i18n-test';
afterEach(cleanup);
const tr = (k: string) => String(i18n.t(k));
const pipe = (id: string): DataPipeline => ({
  id,
  name: 'Flow ' + id,
  status: 'draft',
  groupId: null,
  nodeCount: 2,
  sourcePath: null,
  sourceRawTableId: null,
  resultTable: null,
  rowCount: null,
  columnCount: null,
  error: null,
  scheduledFor: null,
  lastRunAt: null,
  createdAt: 1,
  updatedAt: 1,
});
const raw = (id: string) =>
  ({
    id,
    name: 'Orders ' + id,
    sourceKind: 'excel',
    sourcePath: '/tmp/orders.xlsx',
    fileCount: 1,
    tableName: 'orders_' + id,
    rowCount: 5,
    columnCount: 4,
    relatedPipelineNames: [],
    inputConfig: {
      sourceKind: 'excel',
      sheetName: 'Sheet1',
      sheetNames: ['Sheet1'],
      headerMode: 'auto',
      headerRow: 1,
    },
    createdAt: 1,
    updatedAt: 1,
    groupId: null,
  }) as DataRawTable;
const props = () => ({
  groups: [],
  groupCounts: { ungrouped: 2 },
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
  onDeleteDraft: vi.fn(),
  onPreviewRawTable: vi.fn(),
  onEditDraft: vi.fn(),
  onEditRawTable: vi.fn(),
  onCreatePipelineFromTable: vi.fn(),
});
function show(
  rawTable: boolean,
  empty = false,
  actionId: string | null = null,
  searchQuery = '',
  isCreateDisabled = false
) {
  const p = { ...props(), actionId, searchQuery, isCreateDisabled };
  const rows = empty ? [] : ['A', 'B'];
  const view = render(
    rawTable ? (
      <RawTablesPanel {...p} rawTables={rows.map(raw)} totalRawTables={rows.length} drafts={[]} />
    ) : (
      <PipelinesPanel {...p} pipelines={rows.map(pipe)} totalPipelines={rows.length} />
    )
  );
  return { ...p, ...view };
}
const btns = (key: string) =>
  screen.getAllByRole('button', { name: tr(key) }) as HTMLButtonElement[];
const click = (key: string) => fireEvent.click(btns(key)[0]);
for (const isRaw of [false, true]) {
  const name = isRaw ? '原始表' : '加工';
  const add = isRaw ? 'data.rawTables.add' : 'data.newPipeline';
  const lock = isRaw ? 'delete-all-raw-tables' : 'delete-all-pipelines';
  it(name + '：搜索空态可清空，不触发新建', () => {
    const p = show(isRaw, true, null, 'abc');
    click('workspaceEmpty.clearSearch');
    expect(p.onSearchChange.mock.calls).toEqual([['']]);
    expect(p.onCreate).not.toHaveBeenCalled();
  });
  it(name + '：空态与非空工具栏分别新建', () => {
    const p = show(isRaw, true);
    const buttons = btns(add);
    expect(buttons).toHaveLength(isRaw ? 2 : 1);
    for (const b of buttons) fireEvent.click(b);
    expect(p.onCreate).toHaveBeenCalledTimes(isRaw ? 2 : 1);
    p.unmount();
    const q = show(isRaw, false);
    click(add);
    expect(q.onCreate).toHaveBeenCalledOnce();
  });
  it.each(['busy', 'disabled'])(name + '：%s 所有新建入口禁止触发', (status) => {
    const p = show(isRaw, true, status === 'busy' ? lock : null, '', status === 'disabled');
    const buttons = screen.queryAllByRole('button', { name: tr(add) }) as HTMLButtonElement[];
    expect(buttons).toHaveLength(status === 'busy' ? (isRaw ? 2 : 1) : isRaw ? 1 : 0);
    for (const b of buttons) fireEvent.click(b);
    expect(p.onCreate).not.toHaveBeenCalled();
    expect(buttons.every((b) => b.disabled)).toBe(true);
  });
  it(name + '：批量删除忙时禁预览/执行、编辑与移动', () => {
    const p = show(isRaw, false, lock);
    for (const key of [
      ...(isRaw
        ? ['data.rawTables.actions.edit', 'data.rawTables.actions.preview']
        : ['data.actions.run', 'data.actions.edit']),
      'data.groups.moveToGroup',
    ])
      for (const b of btns(key)) {
        expect(b.disabled).toBe(true);
        fireEvent.click(b);
      }
    for (const fn of [p.onRun, p.onEdit, p.onEditRawTable, p.onPreviewRawTable, p.onAssignToGroup])
      expect(fn).not.toHaveBeenCalled();
  });
  it(name + '：移动到组弹窗取消不写入', () => {
    const p = show(isRaw);
    click('data.groups.moveToGroup');
    expect(screen.getByRole('dialog')).toBeTruthy();
    click('common.cancel');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(p.onAssignToGroup).not.toHaveBeenCalled();
  });
}
it('加工：选第二行后执行、编辑和删除都以选中行为准', () => {
  const p = show(false);
  fireEvent.click(screen.getByText('Flow B'));
  for (const b of btns('data.actions.run')) fireEvent.click(b);
  expect(p.onRun.mock.calls).toEqual([[pipe('B')], [pipe('B')]]);
  click('data.actions.edit');
  click('data.actions.delete');
  expect(p.onEdit.mock.calls).toEqual([[pipe('B')]]);
  expect(p.onDelete.mock.calls).toEqual([[pipe('B')]]);
  expect(p.onDeleteAll).not.toHaveBeenCalled();
});
it('加工：状态筛选排空后不能操作隐藏的最后选中行，清除后恢复原选中项', () => {
  const p = show(false);
  fireEvent.click(screen.getByText('Flow B'));
  const status = screen.getByRole('combobox');
  fireEvent.change(status, { target: { value: 'failed' } });
  expect(screen.queryByText('Flow B')).toBeNull();
  expect(btns('data.actions.run')[0].disabled).toBe(true);
  click('data.actions.run');
  expect(p.onRun).not.toHaveBeenCalled();
  fireEvent.change(status, { target: { value: '' } });
  click('data.actions.run');
  expect(p.onRun.mock.calls).toEqual([[pipe('B')]]);
});
it('加工：当前任务忙时工具栏与详情均不能重复执行', () => {
  const p = show(false, false, 'A');
  for (const b of btns('data.actions.run')) {
    expect(b.disabled).toBe(true);
    fireEvent.click(b);
  }
  expect(p.onRun).not.toHaveBeenCalled();
});
it('原始表：从待处理空态回到全部再预览与编辑，不误操作其他表', () => {
  const p = show(true);
  const tabs = p.container.querySelectorAll('button[aria-pressed]');
  fireEvent.click(tabs[1]);
  expect(screen.queryByRole('button', { name: tr('data.rawTables.actions.preview') })).toBeNull();
  expect(p.onPreviewRawTable).not.toHaveBeenCalled();
  fireEvent.click(tabs[0]);
  click('data.rawTables.actions.preview');
  click('data.rawTables.actions.edit');
  expect(p.onPreviewRawTable.mock.calls).toEqual([[raw('A')]]);
  expect(p.onEditRawTable.mock.calls).toEqual([['A']]);
  expect(p.onDelete).not.toHaveBeenCalled();
});
it.each(['消失', '忙碌', '加载'])('加工：移动目标%s不允许错移当前首行', async (reason) => {
  const p = {
    ...props(),
    groups: [{ id: 'g', name: 'Sales', scope: 'pipeline' as const, createdAt: 1 }],
    pipelines: [pipe('A'), pipe('B')],
    totalPipelines: 2,
  };
  const view = render(<PipelinesPanel {...p} />);
  click('data.groups.moveToGroup');
  fireEvent.click(screen.getAllByText('Sales').at(-1)!);
  view.rerender(
    <PipelinesPanel
      {...p}
      pipelines={reason === '消失' ? [pipe('B')] : p.pipelines}
      actionId={reason === '忙碌' ? 'A' : null}
      isLoading={reason === '加载'}
    />
  );
  const move = screen.queryByRole('button', { name: 'Move' });
  if (move) fireEvent.click(move);
  expect(p.onAssignToGroup).not.toHaveBeenCalled();
  expect(screen.queryByRole('dialog')).toBeNull();
});
it('加工：收展分组后选中第二条从详情编辑，搜索变更只发一次', () => {
  const p = {
    ...props(),
    groups: [{ id: 'g', name: 'Sales', scope: 'pipeline' as const, createdAt: 1 }],
    pipelines: [pipe('A'), pipe('B')].map((a) => ({ ...a, groupId: 'g' })),
    totalPipelines: 2,
  };
  render(<PipelinesPanel {...p} />);
  fireEvent.click(screen.getByText('Sales'));
  expect(screen.queryByText('Flow B')).toBeNull();
  fireEvent.click(screen.getByText('Sales'));
  fireEvent.click(screen.getByText('Flow B'));
  click('jade.edit');
  expect(p.onEdit.mock.calls).toEqual([[p.pipelines[1]]]);
  fireEvent.change(screen.getByPlaceholderText(tr('data.searchPlaceholder')), {
    target: { value: 'flow' },
  });
  expect(p.onSearchChange.mock.calls).toEqual([['flow']]);
  expect(p.onRun).not.toHaveBeenCalled();
});
it('加工：最近运行状态过滤，不用草稿状态代替', async () => {
  try {
    vi.stubGlobal('electronAPI', {
      data: {
        listPipelineRuns: async (id: string) => [
          { id, pipelineId: id, status: id === 'A' ? 'completed' : 'failed' },
        ],
      },
    });
    const p = show(false);
    const combo = screen.getByRole('combobox');
    fireEvent.change(combo, { target: { value: 'failed' } });
    await screen.findByTitle('Flow B');
    expect(screen.queryByTitle('Flow A')).toBeNull();
    click('jade.edit');
    expect(p.onEdit).toHaveBeenCalledWith(pipe('B'));
    fireEvent.change(combo, { target: { value: '' } });
    expect(screen.getByTitle('Flow A')).toBeTruthy();
  } finally {
    vi.unstubAllGlobals();
  }
});
it('输入：按树选表保留别名并重置旧文件与水位', async () => {
  const { WorkflowInputSourceConfig } =
    await import('../../src/renderer/components/data-view/data-pipelines/workflow/WorkflowInputSourceConfig');
  const initial = {
    id: 'i',
    type: 'input',
    config: { alias: 'orders', filePath: 'stale', incrementalBy: 'stamp' },
  } as never;
  const f = vi.fn();
  render(
    <WorkflowInputSourceConfig
      node={initial}
      rawTables={[raw('C')]}
      isLoading={false}
      onNodeChange={f}
    />
  );
  fireEvent.click(screen.getByLabelText(tr('data.workflow.rawTable')));
  fireEvent.click(await screen.findByText('Orders C'));
  expect(f).toHaveBeenCalledOnce();
  expect(f.mock.calls[0][0](initial).config).toEqual({
    source: 'rawTable',
    rawTableId: 'C',
    name: 'Orders C',
    rawTableName: 'Orders C',
    alias: 'orders',
  });
});
import { act, waitFor } from '@testing-library/react';
import { RawTableTree } from '../../src/renderer/components/data-view/raw-table-tree';
const openR10 = (btn: Element) => fireEvent.keyDown(btn, { key: 'Enter' });
const r10esc = () => fireEvent.keyDown(document, { key: 'Escape' });
it('R10 原始表搜索输入、无待处理返回全部、新组与改名取消均无写入', async () => {
  const p = props();
  const group = { id: 'g', scope: 'raw' as const, name: 'Ops', createdAt: 1 };
  const rows = ['A', 'B'].map((id, i) => ({ ...raw(id), groupId: 'g', updatedAt: i + 1 }));
  render(
    <RawTablesPanel
      {...p}
      groups={[group] as never}
      groupCounts={{ 'g:g': 2 }}
      rawTables={rows}
      totalRawTables={2}
      drafts={[]}
    />
  );
  fireEvent.change(screen.getByLabelText(tr('data.rawTables.searchPlaceholder')), {
    target: { value: '订单' },
  });
  expect(p.onSearchChange.mock.calls).toEqual([['订单']]);
  const names = () => screen.getAllByText(/^Orders [AB]$/).map((el) => el.textContent);
  const sort = document.querySelector('th button')!;
  fireEvent.click(sort);
  expect(names()).toEqual(['Orders B', 'Orders A']);
  fireEvent.click(sort);
  expect(names()).toEqual(['Orders A', 'Orders B']);
  fireEvent.click(document.querySelectorAll('.dw-filter button')[1]);
  expect(screen.queryByText('Orders B')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /^(All|全部)$/ }));
  fireEvent.click(screen.getByText('Orders B'));
  click('data.groups.newGroup');
  expect(screen.getByRole('dialog')).toBeTruthy();
  click('common.cancel');
  openR10(screen.getByRole('button', { name: 'Group actions' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Rename group' }));
  expect(screen.getByDisplayValue('Ops')).toBeTruthy();
  click('common.cancel');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(p.onAssignToGroup).not.toHaveBeenCalled();
  expect(p.onRenameGroup).not.toHaveBeenCalled();
});
it('R11 选择器工作簿折叠与选行不串动，禁选行不触发，列表刷新只发源ID而不折叠', () => {
  const s = { id: 's', name: 'book.xls', buildMode: 'excel_per_sheet', memberIds: ['A', 'B'] };
  const common = {
    sources: [s] as never,
    groups: [],
    rawTables: ['A', 'B'].map((id) => ({ ...raw(id), sourceId: 's' })),
  };
  const select = vi.fn(),
    refresh = vi.fn();
  const { unmount } = render(
    <RawTableTree
      {...common}
      variant="picker"
      disabledIds={['B']}
      selectionMode="multi"
      onSelectedIdsChange={select}
    />
  );
  const header = () => screen.getByTestId('raw-source-group-row');
  const exp = () => header().getAttribute('aria-expanded');
  if (exp() === 'true') fireEvent.click(header());
  expect(screen.queryByText('Orders A')).toBeNull();
  fireEvent.click(header());
  expect(select).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Orders B'));
  expect(select).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Orders A'));
  expect(select.mock.calls).toEqual([[['A']]]);
  unmount();
  render(<RawTableTree {...common} onRefreshSource={refresh} />);
  const before = exp();
  fireEvent.click(screen.getByTestId('raw-source-group-refresh'));
  expect(exp()).toBe(before);
  expect(refresh.mock.calls).toEqual([[s]]);
});
it('R12 原始表更多菜单：查看关联、关闭/退出，不改策略；脚本占用保护与删除后刷新', async () => {
  const remove = vi.fn(),
    list = vi
      .fn()
      .mockResolvedValueOnce(
        ['Used', 'Free'].map((name, i) => ({
          artifact: { name, id: name, updatedAt: 5 },
          usedBy: i ? [] : [{ name: 'Orders A' }],
        }))
      )
      .mockResolvedValue([]);
  const policy = vi.fn().mockResolvedValue({ runOnChange: false, runOnTrigger: true });
  const before = (window as { electronAPI?: unknown }).electronAPI;
  vi.stubGlobal('electronAPI', {
    data: { listRawTableNormalizers: list, deleteRawTableNormalizer: remove },
    automation: {
      list: async () => ({ automations: [], groupCounts: {} }),
      getTablePolicy: policy,
    },
  });
  try {
    render(<RawTablesPanel {...props()} rawTables={[raw('A')]} totalRawTables={1} drafts={[]} />, {
      wrapper: ConfirmDialogProvider,
    });
    async function open(key: string) {
      openR10(btns('data.actions.more')[0]);
      const item = await screen.findByRole('menuitem', { name: tr(key) });
      await act(async () => {
        fireEvent.click(item);
      });
    }
    for (const esc of [true, false]) {
      await open('data.resultTables.automation.title');
      expect(screen.getByRole('dialog')).toBeTruthy();
      if (esc) r10esc();
      else click('common.close');
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    }
    expect(policy).toHaveBeenCalledTimes(2);
    await open('data.rawTables.normalizers.menu');
    const [used, free] = screen.getAllByTestId('normalizer-delete') as HTMLButtonElement[];
    expect(used.disabled).toBe(true);
    fireEvent.click(used);
    expect(remove).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(free);
    });
    expect(remove).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(btns('common.delete').at(-1)!);
    });
    expect(remove.mock.calls).toEqual([['Free']]);
    expect(list).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByLabelText('Close'));
    expect(screen.queryByTestId('normalizer-manager')).toBeNull();
    await open('data.rawTables.normalizers.menu');
    r10esc();
    await waitFor(() => expect(screen.queryByTestId('normalizer-manager')).toBeNull());
  } finally {
    cleanup();
    vi.unstubAllGlobals();
    expect((window as { electronAPI?: unknown }).electronAPI).toBe(before);
  }
});
