// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, within, act, cleanup, waitFor } from '@testing-library/react';
import './i18n-test';
import { ConfirmDialogProvider } from '../../src/renderer/components/ConfirmDialog';
import {
  ResultTablesPanel,
  ResultTableEditor,
} from '../../src/renderer/components/data-view/result-tables';
import type { DataPipeline, DataResultTable } from '../../src/renderer/types';
const group = { id: 'g', name: 'North', scope: 'result' as const, createdAt: 1 };
const table: DataResultTable = {
  id: 'asset',
  name: 'Receipts',
  groupId: 'g',
  tableName: 'out_a',
  sourceRawTableId: null,
  rowCount: 2,
  columnCount: 1,
  relatedPipelineNames: ['Ledger'],
  relatedPipelineIds: ['flow'],
  createdAt: 1,
  updatedAt: 1,
};
const other = { ...table, id: 'second', name: 'Orders' };
const rows = (totalRows = 2) => ({
  columns: ['Amount'],
  rows: [{ Amount: 2 }, { Amount: 3 }],
  totalRows,
  limit: 100,
  offset: 0,
  fileCount: 1,
});
const btn = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
const press = (name: string) => fireEvent.click(btn(name));
const change = (e: HTMLElement, value: string) => fireEvent.change(e, { target: { value } });
const key = (e: HTMLElement, key = 'Enter') => fireEvent.keyDown(e, { key });
const dialog = () => within(screen.getByRole('dialog'));
const bridge = (previewRawTable = vi.fn(async () => rows())) => {
  vi.stubGlobal('electronAPI', {
    data: { previewRawTable },
    automation: {
      getTablePolicy: async () => ({ runOnTrigger: true, runOnChange: false }),
      list: async () => ({ automations: [], groupCounts: {} }),
    },
  });
  return previewRawTable;
};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
type List = Parameters<typeof ResultTablesPanel>[0];
async function list(overrides: Partial<List> = {}) {
  const preview = bridge();
  const p = {
    resultTables: [table],
    totalResultTables: 1,
    groups: [group],
    groupCounts: { 'g:g': 1 },
    groupPages: {},
    searchQuery: '',
    isLoading: false,
    actionId: null,
    isCreateDisabled: false,
    onCreate: vi.fn(),
    onSearchChange: vi.fn(),
    onRefresh: vi.fn(),
    onGroupPageChange: vi.fn(),
    onPreview: vi.fn(),
    onEdit: vi.fn(),
    onDelete: vi.fn(),
    onDeleteAll: vi.fn(),
    onAssignToGroup: vi.fn(),
    onRenameGroup: vi.fn(),
    onDeleteGroup: vi.fn(),
  };
  const renderAt = (props: Partial<List>) => <ResultTablesPanel {...p} {...props} />;
  const view = render(renderAt(overrides));
  await act(async () => {});
  return {
    p,
    preview,
    update: async (props: Partial<List>) => {
      view.rerender(renderAt(props));
      await act(async () => {});
    },
  };
}
it('结果列表：搜索和清空，工具与检查器对同一张表预览及编辑', async () => {
  const { p, update } = await list();
  change(screen.getByPlaceholderText('Search result tables...'), 'sku');
  expect(p.onSearchChange).toHaveBeenCalledWith('sku');
  press('Edit');
  press('Preview');
  const inspector = within(document.querySelector('aside')!);
  fireEvent.click(inspector.getByTitle('Edit'));
  fireEvent.click(inspector.getByTitle('Preview'));
  expect(p.onEdit.mock.calls).toEqual([[table], [table]]);
  expect(p.onPreview.mock.calls).toEqual([[table], [table]]);
  await update({ searchQuery: 'sku', resultTables: [] });
  press('Clear search');
  expect(p.onSearchChange.mock.calls).toEqual([['sku'], ['']]);
  expect(p.onDelete).not.toHaveBeenCalled();
});
it.each([true, false])('结果列表：新建空名禁用、取消、重开与提交，空列表=%s', async (empty) => {
  const { p } = await list(empty ? { resultTables: [], totalResultTables: 0 } : {});
  press('Add result table');
  change(dialog().getByRole('textbox'), ' ');
  const submit = () => screen.getByTestId('result-table-create-confirm') as HTMLButtonElement;
  expect(submit().disabled).toBe(true);
  press('Cancel');
  expect(p.onCreate).not.toHaveBeenCalled();
  press('Add result table');
  change(dialog().getByRole('textbox'), '  Summary  ');
  fireEvent.click(submit());
  expect(p.onCreate.mock.calls).toEqual([[{ name: 'Summary', sourceRawTableId: null }]]);
  expect(screen.queryByRole('dialog')).toBeNull();
});
it('结果列表：中文输入法确认候选不创建，列表刷新不冲掉手填名称', async () => {
  const { p, update } = await list();
  press('Add result table');
  const input = dialog().getByRole('textbox') as HTMLInputElement;
  change(input, '明细');
  fireEvent.keyDown(input, { key: 'Enter', isComposing: true, keyCode: 229 });
  expect(p.onCreate).not.toHaveBeenCalled();
  await update({ totalResultTables: 3 });
  expect(input.value).toBe('明细');
  key(input);
  expect(p.onCreate.mock.calls).toEqual([[{ name: '明细', sourceRawTableId: null }]]);
});
it('结果列表：后台总数变化不得覆盖正在录入的新表名', async () => {
  const { p, update } = await list();
  press('Add result table');
  const e = dialog().getByRole('textbox') as HTMLInputElement;
  change(e, 'Daily');
  await update({ totalResultTables: 4 });
  expect(e.value).toBe('Daily');
  expect(p.onCreate).not.toHaveBeenCalled();
});
it.each(['delete-all-result-tables', 'create-output'])(
  '结果列表：空态进行 %s 时不允许重入创建',
  async (actionId) => {
    const { p } = await list({ actionId, resultTables: [], totalResultTables: 0 });
    expect(btn('Add result table').disabled).toBe(true);
    press('Add result table');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(p.onCreate).not.toHaveBeenCalled();
  }
);
it('结果列表：移动到未分组及新建分组，空名称不提交', async () => {
  const { p } = await list();
  press('Move to group');
  fireEvent.click(dialog().getByText('Ungrouped'));
  press('Move');
  expect(p.onAssignToGroup.mock.calls).toEqual([[[table.id], { groupId: null }]]);
  press('New group');
  const e = dialog().getByRole('textbox');
  change(e, ' ');
  expect(btn('Move').disabled).toBe(true);
  change(e, ' Review ');
  key(e);
  expect(p.onAssignToGroup).toHaveBeenLastCalledWith([table.id], {
    groupId: null,
    newGroupName: 'Review',
  });
  expect(p.onAssignToGroup).toHaveBeenCalledTimes(2);
});
it.each(['New group', 'Move to group'])(
  '结果列表：%s 打开时原记录消失，不能改到回退行',
  async (action) => {
    const { p, update } = await list();
    press(action);
    if (action === 'New group') change(dialog().getByRole('textbox'), 'Q');
    else fireEvent.click(dialog().getByText('Ungrouped'));
    await update({ resultTables: [other] });
    const b = screen.queryByRole('button', { name: 'Move' });
    if (b) fireEvent.click(b);
    expect(p.onAssignToGroup).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  }
);
it('结果列表：移动期间禁重复操作，删除全部期间保持只读', async () => {
  const { p, update } = await list({ actionId: 'assign-group' });
  expect(btn('Move to group').disabled).toBe(true);
  expect(btn('New group').disabled).toBe(true);
  await update({ actionId: 'delete-all-result-tables' });
  for (const name of ['New group', 'Move to group', 'Preview', 'Edit', 'Add result table'])
    expect(btn(name).disabled).toBe(true);
  expect(p.onAssignToGroup).not.toHaveBeenCalled();
});
it('结果列表：重命名组只送出当前组，取消不删除', async () => {
  const { p } = await list();
  key(btn('Group actions'));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Rename group' }));
  const input = dialog().getByRole('textbox');
  change(input, ' West ');
  key(input);
  expect(p.onRenameGroup.mock.calls).toEqual([[group, 'West']]);
  expect(p.onDeleteGroup).not.toHaveBeenCalled();
});

const flow = { id: 'flow', name: 'Ledger', status: 'completed' } as DataPipeline;
type Edit = Parameters<typeof ResultTableEditor>[0];
async function editor(options: Partial<Edit> = {}, preview = vi.fn(async () => rows())) {
  bridge(preview);
  const p = {
    resultTable: table,
    rawTables: [],
    isRawTablesLoading: false,
    isBusy: false,
    pipelines: [flow],
    onSave: vi.fn(),
    onBack: vi.fn(),
    onRunPipeline: vi.fn(),
    onOpenPipeline: vi.fn(),
  };
  const element = (o: Partial<Edit>) => <ResultTableEditor {...p} {...o} />;
  const view = render(element(options), { wrapper: ConfirmDialogProvider });
  await act(async () => {});
  return {
    p,
    preview,
    update: async (o: Partial<Edit>) => {
      view.rerender(element(o));
      await act(async () => {});
    },
  };
}
const tab = (name: string) => fireEvent.click(screen.getByRole('tab', { name }));
const save = () => screen.getByTestId('result-editor-save') as HTMLButtonElement;
const basic = () => screen.getByTestId('result-basic-name') as HTMLInputElement;
const titleInput = () => screen.getAllByLabelText('Result table name').find((e) => e !== basic())!;
it('结果编辑：Esc 仅取消标题这次修改，不清掉基本信息中未保存的草稿', async () => {
  const { p } = await editor();
  change(basic(), 'Daily');
  press('Edit');
  const input = titleInput();
  change(input, 'Oops');
  key(input, 'Escape');
  expect(basic().value).toBe('Daily');
  expect(p.onSave).not.toHaveBeenCalled();
});
it('结果编辑：空名禁用，标题 Enter 结束输入，保存名称去首尾空格', async () => {
  const { p, preview } = await editor();
  change(basic(), ' ');
  expect(save().disabled).toBe(true);
  press('Edit');
  const e = titleInput();
  change(e, '  Settlement ');
  key(e);
  expect(screen.getAllByLabelText('Result table name')).toHaveLength(1);
  fireEvent.click(save());
  await waitFor(() => expect(preview).toHaveBeenCalledTimes(2));
  expect(p.onSave.mock.calls).toEqual([[table, 'Settlement', null]]);
});
it('结果编辑：切到复制模式未选原始表不能保存，切回加工不带旧选择', async () => {
  const { p } = await editor();
  change(basic(), 'Edited');
  key(screen.getByRole('combobox', { name: 'Source type' }));
  fireEvent.click(await screen.findByRole('option', { name: 'Copy raw table' }));
  expect(save().disabled).toBe(true);
  expect(screen.getByTestId('raw-table-tree-select-trigger')).toBeTruthy();
  key(screen.getByRole('combobox', { name: 'Source type' }));
  fireEvent.click(await screen.findByRole('option', { name: 'Data pipeline' }));
  await act(async () => {
    fireEvent.click(save());
  });
  expect(p.onSave.mock.calls).toEqual([[table, 'Edited', null]]);
});
it('结果编辑：只读预览返回配置，不离开编辑器；打开血缘加工、查看下游', async () => {
  const { p, preview } = await editor();
  await act(async () => {
    press('Preview');
  });
  expect(screen.queryByTestId('result-editor-save')).toBeNull();
  expect(preview).toHaveBeenCalledTimes(2);
  press('Back to result tables');
  expect(p.onBack).not.toHaveBeenCalled();
  press('Open pipeline');
  expect(p.onOpenPipeline.mock.calls).toEqual([[flow]]);
  await act(async () => {
    press('View automations');
  });
  expect(screen.getByRole('tab', { name: 'Automation' }).getAttribute('aria-selected')).toBe(
    'true'
  );
  expect(p.onRunPipeline).not.toHaveBeenCalled();
});
it('结果编辑：已知上游 ID 不因同名而运行另一个加工；旧记录仍支持仅名称', async () => {
  const { p, update } = await editor({ pipelines: [{ ...flow, id: 'wrong' }] });
  expect(screen.queryByRole('button', { name: 'Re-run' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Open pipeline' })).toBeNull();
  await update({ resultTable: { ...table, relatedPipelineIds: [] } });
  await act(async () => {
    press('Re-run');
  });
  expect(p.onRunPipeline.mock.calls).toEqual([[flow]]);
});
it('结果编辑：预览报错后点击重试、刷新，检查行数和页码', async () => {
  const preview = vi.fn(async () => rows()).mockRejectedValueOnce(Error('read failed'));
  await editor({}, preview);
  tab('Data');
  await act(async () => {
    press('Retry');
  });
  expect(await screen.findByText(/^2 rows/)).toBeTruthy();
  await act(async () => {
    press('Refresh');
  });
  expect(preview.mock.calls).toEqual(Array(3).fill([{ id: 'asset', limit: 100, offset: 0 }]));
});
it.each([false, true])('结果编辑：切表后过期预览不可覆盖当前页，旧请求失败=%s', async (fail) => {
  let resolve!: (v: ReturnType<typeof rows>) => void, reject!: (e: Error) => void;
  const preview = vi
    .fn(async () => rows())
    .mockImplementationOnce(
      () =>
        new Promise((r, j) => {
          resolve = r;
          reject = j;
        })
    );
  const { update } = await editor({}, preview);
  await update({ resultTable: other });
  tab('Data');
  expect(await screen.findByText(/^2 rows/)).toBeTruthy();
  await act(async () => {
    if (fail) reject(Error('old error'));
    else resolve(rows(99));
  });
  expect(screen.queryByText(/^2 rows/)).not.toBeNull();
  expect(screen.queryByText(/old error/)).toBeNull();
  expect(preview.mock.calls).toEqual(
    ['asset', 'second'].map((id) => [{ id, limit: 100, offset: 0 }])
  );
});
it('结果编辑：同表两次加载仅采用最后请求，即使首次成功较晚', async () => {
  let finish!: (v: ReturnType<typeof rows>) => void;
  const preview = vi
    .fn(async () => rows())
    .mockImplementationOnce(
      () =>
        new Promise((r) => {
          finish = r;
        })
    );
  await editor({}, preview);
  await act(async () => {
    press('Preview');
  });
  press('Back to result tables');
  tab('Data');
  await act(async () => finish(rows(88)));
  expect(screen.queryByText(/^2 rows/)).not.toBeNull();
  expect(preview).toHaveBeenCalledTimes(2);
});
it.each(['save', 'run'])(
  '结果编辑：%s 未完成禁止二次写和重跑，切表后旧完成不能再读旧表',
  async (kind) => {
    let finish!: () => void;
    const pending = new Promise<void>((r) => {
      finish = r;
    });
    const op = vi.fn(() => pending);
    const { update, preview } = await editor(
      kind === 'save' ? { onSave: op } : { onRunPipeline: op }
    );
    change(basic(), 'Pending');
    if (kind === 'save') fireEvent.click(save());
    else press('Re-run');
    expect(op).toHaveBeenCalledOnce();
    expect(save().disabled).toBe(true);
    expect(btn(kind === 'run' ? 'Running…' : 'Re-run').disabled).toBe(true);
    await update({ resultTable: other });
    await act(async () => finish());
    expect(preview).toHaveBeenCalledTimes(2);
    expect(btn('Re-run').disabled).toBe(false);
  }
);
it('结果树：按时间降序、升序、原序，按稳定标识双击打开', async () => {
  const { ResultTableTree } =
    await import('../../src/renderer/components/data-view/result-table-tree');
  const select = vi.fn(),
    open = vi.fn();
  const rows = [
    { ...table, groupId: null },
    { ...other, groupId: null, updatedAt: 9 },
  ];
  render(
    <ResultTableTree
      variant="page"
      resultTables={rows}
      groups={[]}
      onActiveIdChange={select}
      onOpenTable={open}
    />
  );
  const sort = document.querySelector('thead button[title]')!;
  const first = () => document.querySelector('tbody tr .jade-row-label')!;
  fireEvent.click(sort);
  expect(first().textContent).toContain('Orders');
  fireEvent.click(first());
  fireEvent.doubleClick(first());
  expect(select.mock.calls).toEqual([[other.id]]);
  expect(open.mock.calls).toEqual([[rows[1]]]);
  fireEvent.click(sort);
  expect(first().textContent).toContain('Receipts');
  fireEvent.click(sort);
  expect(sort.textContent).not.toMatch(/[↑↓]/);
  expect(first().textContent).toContain('Receipts');
});
it.each(['single', 'multi'] as const)(
  '结果选择器：%s 禁选行不回调，按标识选同名表',
  async (mode) => {
    const { ResultTableTree } =
      await import('../../src/renderer/components/data-view/result-table-tree');
    const select = vi.fn(),
      onIds = vi.fn();
    const rows = [
      { ...table, groupId: null },
      { ...other, name: table.name, groupId: null },
    ];
    render(
      <ResultTableTree
        variant="picker"
        resultTables={rows}
        groups={[]}
        selectionMode={mode}
        disabledIds={[table.id]}
        onSelect={select}
        onSelectedIdsChange={onIds}
      />
    );
    const [a, b] = screen.getAllByTestId('result-table-tree-row');
    fireEvent.click(a);
    expect(onIds).not.toHaveBeenCalled();
    fireEvent.click(b);
    expect(onIds.mock.calls).toEqual([[['second']]]);
    expect(select.mock.calls).toEqual([[rows[1]]]);
  }
);
it.each(['Escape', 'Close'])('结果创建：%s 关闭不提交', async (mode) => {
  const { ResultTableCreateDialog } =
    await import('../../src/renderer/components/data-view/result-tables/ResultTableCreateDialog');
  const close = vi.fn(),
    submit = vi.fn();
  render(
    <ResultTableCreateDialog open suggestedName="Ledger" onOpenChange={close} onSubmit={submit} />
  );
  if (mode === 'Escape') fireEvent.keyDown(screen.getByRole('dialog'), { key: mode });
  else press(mode);
  expect(close.mock.calls).toEqual([[false]]);
  expect(submit).not.toHaveBeenCalled();
});
