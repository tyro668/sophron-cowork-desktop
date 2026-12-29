// @vitest-environment happy-dom
import fs from 'node:fs';
import path from 'node:path';
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  cleanup,
  render,
  act,
  fireEvent as f,
  screen as s,
  within,
  waitFor,
} from '@testing-library/react';
import i18n from './i18n-test';
import { TableRefPickerDialog } from '../../src/renderer/components/data-view/table-ref-picker-dialog';
import { FieldPreview } from '../../src/renderer/components/data-view/field-preview';
import { SourcePath } from '../../src/renderer/components/data-view/source-path';
import { PaginationFooter } from '../../src/renderer/components/data-view/data-pagination';
import { ColumnTypeOverridesEditor } from '../../src/renderer/components/data-view/ColumnTypeOverridesEditor';
import { dataClient } from '../../src/renderer/features/data/api/data-client';
beforeEach(async () => {
  await i18n.changeLanguage('zh');
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const get = (key: string) => s.getByTestId('cloud-datasource-' + key);
const pick = (id: string) => f.click(get('picker-list').querySelector(`[data-table-id="${id}"]`)!);
const save = () => get('save-table') as HTMLButtonElement;
const search = (value: string) => f.change(get('picker-search'), { target: { value } });
function dialog(empty = false) {
  const table = { id: 'x', name: '商店', groupId: 'g', sourceKind: 'csv' };
  vi.spyOn(dataClient, 'has').mockReturnValue(false);
  vi.spyOn(dataClient, 'getDashboard').mockResolvedValue({
    groups: [{ id: 'g', name: '明细', scope: 'raw' }],
    rawTables: empty ? [] : [table, { ...table, id: 'y', name: '订单' }],
    resultTables: [{ id: 'x', name: '合计' }],
  } as never);
  const onSave = vi.fn().mockResolvedValue(true),
    onOpenChange = vi.fn(),
    onCreateRawTable = vi.fn();
  const props = {
    onSave,
    onOpenChange,
    onCreateRawTable,
    open: true,
    busy: false,
    group: { id: 'a', tables: [] } as never,
  };
  const view = render(<TableRefPickerDialog {...props} />);
  return {
    ...props,
    change: (override: object) => view.rerender(<TableRefPickerDialog {...props} {...override} />),
  };
}
const ready = () => s.findByTestId('cloud-datasource-picker-list');
it('N101 两树同 ID 不混，折叠不删除，搜索空态与移除后按类型提交', async () => {
  const d = dialog();
  const list = await ready();
  const arrow = list.querySelector('[aria-expanded] > span')!;
  f.click(arrow);
  expect(list.textContent).not.toContain('商店');
  f.click(arrow);
  pick('x');
  pick('y');
  search('月底');
  expect(get('picker-empty')).toBeTruthy();
  expect(s.queryByTestId('cloud-datasource-create-raw-table-empty')).toBeNull();
  search('');
  f.click(s.getByTestId('table-ref-picker-tab-result'));
  pick('x');
  f.click(within(get('picker-selected').parentElement!).getByTitle('商店'));
  f.click(save());
  await waitFor(() => expect(d.onOpenChange).toHaveBeenCalledWith(false));
  expect(d.onSave).toHaveBeenCalledWith([
    { kind: 'raw', tableId: 'y', displayName: '订单' },
    { kind: 'result', tableId: 'x', displayName: '合计' },
  ]);
});
it('N102 切换待引用分组不沿用原目标勾选', async () => {
  const d = dialog();
  await ready();
  pick('x');
  d.change({ group: { id: 'b', tables: [] } });
  await ready();
  expect(save().disabled).toBe(true);
});
it('N103 已被另处引用的勾选不能再提交', async () => {
  const d = dialog();
  await ready();
  pick('x');
  d.change({ group: { id: 'a', tables: [{ kind: 'raw', tableId: 'x' }] } });
  await act(async () => {
    f.click(save());
  });
  expect(d.onSave).not.toHaveBeenCalled();
  expect(save().disabled).toBe(true);
});
it('N104 提交失败留选可重试，成功才关闭', async () => {
  const d = dialog();
  await ready();
  pick('x');
  d.onSave.mockResolvedValueOnce(false);
  await act(async () => {
    f.click(save());
  });
  expect(d.onOpenChange).not.toHaveBeenCalled();
  expect(save().disabled).toBe(false);
  await act(async () => {
    f.click(save());
  });
  expect(d.onSave.mock.calls[1]).toEqual(d.onSave.mock.calls[0]);
  expect(d.onOpenChange).toHaveBeenCalledTimes(1);
});
it('N105 保存进行中阻止取消及另开建表', async () => {
  const d = dialog();
  await ready();
  pick('x');
  let finish!: (v: boolean) => void;
  d.onSave.mockImplementation(
    () =>
      new Promise((r) => {
        finish = r;
      })
  );
  f.click(save());
  f.click(s.getByText('取消'));
  f.click(get('create-raw-table'));
  f.click(get('picker-close'));
  expect.soft(d.onOpenChange).not.toHaveBeenCalled();
  expect.soft(d.onCreateRawTable).not.toHaveBeenCalled();
  await act(async () => finish(true));
  expect(d.onOpenChange).toHaveBeenCalledTimes(1);
});
it('N106 旧分组迟到成功不关闭新的选择', async () => {
  const d = dialog();
  await ready();
  pick('x');
  let finish!: (v: boolean) => void;
  d.onSave.mockImplementation(
    () =>
      new Promise((r) => {
        finish = r;
      })
  );
  f.click(save());
  d.change({ group: { id: 'b', tables: [] } });
  await ready();
  await act(async () => finish(true));
  expect(d.onOpenChange).not.toHaveBeenCalled();
});
it('N107 空态可建表，取消不写入', async () => {
  const d = dialog(true);
  f.click(await s.findByTestId('cloud-datasource-create-raw-table-empty'));
  expect(d.onCreateRawTable).toHaveBeenCalledOnce();
  f.click(s.getByText('取消'));
  expect(d.onOpenChange).toHaveBeenCalledWith(false);
  expect(d.onSave).not.toHaveBeenCalled();
});
it('N108 空态忙碌不进新建', async () => {
  const d = dialog(true);
  d.change({ busy: true });
  f.click(await s.findByTestId('cloud-datasource-create-raw-table-empty'));
  expect(d.onCreateRawTable).not.toHaveBeenCalled();
});
it('N109 宽表统一滚动展示全部字段并支持实时搜索与提示常驻', async () => {
  const columns = Array.from({ length: 20 }, (_, n) => 'Field' + n);
  vi.spyOn(dataClient, 'previewRawTable').mockResolvedValue({ columns, rows: [] } as never);
  render(<FieldPreview target={{ id: 'one', updatedAt: 1 }} />);
  await s.findByText('Field0');
  expect(s.getByText('Field19')).toBeTruthy();
  expect(s.queryByLabelText('下一页')).toBeNull();
  expect(s.getByText('前两条记录作为样本')).toBeTruthy();
  f.change(s.getByRole('textbox'), { target: { value: 'field1' } });
  expect(s.getByText('Field1')).toBeTruthy();
  expect(s.queryByText('Field9')).toBeNull();
  expect(s.getByTestId('field-inference-match-count').textContent).toBe('11 / 20');
});
it('N110 换源不继续显示上一文件复制成功', async () => {
  const copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
  const folder = vi.spyOn(dataClient, 'showItemInFolder').mockResolvedValue(false);
  const v = render(<SourcePath path="/tmp/甲.csv" />);
  await act(async () => {
    f.click(s.getAllByRole('button')[0]);
  });
  expect(copy).toHaveBeenCalledWith('/tmp/甲.csv');
  expect(v.container.querySelector('.lucide-check')).toBeTruthy();
  v.rerender(<SourcePath path="/tmp/乙.csv" />);
  expect.soft(v.container.querySelector('.lucide-check')).toBeNull();
  await act(async () => {
    f.click(s.getAllByRole('button')[1]);
  });
  expect(folder).toHaveBeenCalledWith('/tmp/乙.csv');
  expect(v.container.querySelector('.text-error')).toBeTruthy();
});
it('N111 固定页大小不是可下拉按钮', () => {
  const change = vi.fn();
  render(<PaginationFooter count={35} currentPage={2} onPageChange={change} />);
  expect(s.getByText(/10/).closest('button')).toBeNull();
  f.click(s.getByText('3'));
  expect(change).toHaveBeenCalledWith(3);
});
it('N112 选列跳过已设定，追加字段沿用推断类型', async () => {
  const onChange = vi.fn();
  const original = { name: 'sku', type: 'text' as const };
  render(
    <ColumnTypeOverridesEditor
      overrides={[original]}
      onChange={onChange}
      loadColumns={async () => [original, { name: 'amount', type: 'integer' }] as never}
    />
  );
  f.click(s.getByText(i18n.t('data.rawTables.editor.pickColumnsFromFile')));
  const dialog = within(await s.findByRole('dialog'));
  // The select-all label also renders before the asynchronous scan finishes.
  const amount = (await dialog.findByText('amount')).closest('label')!.querySelector('input')!;
  expect(amount.disabled).toBe(false);
  expect(dialog.getByText('sku').closest('label')!.querySelector('input')!.disabled).toBe(true);
  f.click(dialog.getByText('全选'));
  expect(amount.checked).toBe(true);
  f.click(
    dialog.getByRole('button', {
      name: i18n.t('data.rawTables.editor.confirmAddColumns', { count: 1 }),
    })
  );
  expect(onChange).toHaveBeenCalledWith([original, { name: 'amount', type: 'integer' }]);
});
it('N113 写入抛错明示并保留重试路径', async () => {
  const d = dialog();
  await ready();
  pick('x');
  d.onSave.mockRejectedValueOnce(new Error('input locked'));
  await act(async () => {
    f.click(save());
  });
  expect(s.getByRole('alert').textContent).toContain('input locked');
  expect(d.onOpenChange).not.toHaveBeenCalled();
  await act(async () => {
    f.click(save());
  });
  expect(d.onOpenChange).toHaveBeenCalledWith(false);
  expect(s.queryByRole('alert')).toBeNull();
});
import {
  InfoTip,
  ConfigTabBar,
} from '../../src/renderer/components/data-view/raw-source-wizard/shared';
it('N114 宽表只取两条，统一滚动展示并保留底栏提示，搜索清空不改字段', async () => {
  const preview = vi.spyOn(dataClient, 'previewRawTable').mockResolvedValue({
    columns: Array.from({ length: 19 }, (_, i) => 'Amount_' + (i + 1)),
    rows: [],
  } as never);
  const change = vi.fn();
  render(<FieldPreview target={{ id: 'orders', updatedAt: 45 }} onChange={change} />);
  await s.findByText('Amount_1');
  expect(preview).toHaveBeenCalledWith({ id: 'orders', limit: 2, offset: 0 });
  expect(s.getByText('Amount_19')).toBeTruthy();
  expect(s.queryByLabelText(i18n.t('data.groups.nextPage'))).toBeNull();
  expect(s.getByText('调整类型只影响导入结果，不会修改源文件。')).toBeTruthy();
  const input = s.getByTestId('field-inference').querySelector('input')!;
  f.change(input, { target: { value: ' AMOUNT_10 ' } });
  expect(s.queryByText('Amount_19')).toBeNull();
  expect(s.getByText('Amount_10')).toBeTruthy();
  expect(s.getByTestId('field-inference-match-count').textContent).toBe('1 / 19');
  f.change(input, { target: { value: '' } });
  expect(s.getByText('Amount_1')).toBeTruthy();
  expect(s.getByText('Amount_19')).toBeTruthy();
  expect(s.queryByTestId('field-inference-match-count')).toBeNull();
  expect(change).not.toHaveBeenCalled();
  expect(preview).toHaveBeenCalledOnce();
});
it('N115 有层级的多成员源展开折叠不丢选择，确认只提交子表', async () => {
  const d = dialog();
  await ready();
  vi.mocked(dataClient.has).mockReturnValue(true);
  vi.spyOn(dataClient, 'listRawSources').mockResolvedValue([
    { id: 'm', name: '双月', memberIds: ['a', 'b'], buildMode: 'excel_per_sheet' },
  ] as never);
  vi.mocked(dataClient.getDashboard).mockResolvedValue({
    rawTables: ['a', 'b'].map((id) => ({
      id,
      name: id,
      sourceKind: 'excel',
      sourceId: 'm',
      sheetName: id,
    })),
    groups: [],
  } as never);
  d.change({ group: { id: 'b', tables: [] } });
  const group = await s.findByTestId('raw-source-group-row');
  if (group.getAttribute('aria-expanded') !== 'true') f.click(group);
  pick('a');
  f.click(group);
  expect(s.queryByTestId('raw-table-tree-row')).toBeNull();
  await act(async () => {
    f.click(save());
  });
  expect(d.onSave).toHaveBeenCalledWith([{ kind: 'raw', tableId: 'a', displayName: 'a' }]);
});
it('N116 合并限制聚焦展示失焦即关，创建前配置栏是静态指示器', () => {
  render(
    <>
      <InfoTip label="先修正表头" />
      <ConfigTabBar tr={(k) => k} />
    </>
  );
  const tip = s.getByLabelText('先修正表头');
  f.focus(tip);
  expect(s.getByText('先修正表头')).toBeTruthy();
  f.blur(tip);
  expect(s.queryByText('先修正表头')).toBeNull();
  expect(
    s
      .getAllByRole('tab')
      .map((x) => [x.getAttribute('aria-selected'), (x as HTMLButtonElement).disabled])
  ).toEqual([
    ['true', false],
    ['false', true],
    ['false', true],
  ]);
});
it('N117 保存时点叉和 Esc 不得关闭，失败后可 Esc 退出', async () => {
  const d = dialog();
  let finish!: (ok: boolean) => void;
  d.onSave.mockImplementationOnce(
    () =>
      new Promise((r) => {
        finish = r;
      })
  );
  await ready();
  pick('x');
  f.click(save());
  const close = get('picker-close');
  f.click(close);
  f.keyDown(close, { key: 'Escape', code: 'Escape' });
  expect.soft(d.onOpenChange).not.toHaveBeenCalled();
  await act(async () => finish(false));
  f.keyDown(close, { key: 'Escape', code: 'Escape' });
  await waitFor(() => expect(d.onOpenChange.mock.calls).toEqual([[false]]));
  expect(d.onSave).toHaveBeenCalledOnce();
});
it('N118 少量字段时字段推断表不拉伸整表高度，且固定单行高度', async () => {
  vi.spyOn(dataClient, 'previewRawTable').mockResolvedValue({
    columns: ['sku', 'qty'],
    columnTypes: [
      { name: 'sku', type: 'text' },
      { name: 'qty', type: 'integer' },
    ],
    rows: [
      { sku: 'A01', qty: 7 },
      { sku: 'A02', qty: 3 },
    ],
  } as never);
  render(<FieldPreview target={{ id: 'two-cols', updatedAt: 1 }} onChange={vi.fn()} />);
  await s.findByText('sku');
  const table = s.getByTestId('field-inference').querySelector('table')!;
  expect(table.className).not.toContain('h-full');
  const css = fs.readFileSync(
    path.resolve(process.cwd(), 'src/renderer/components/data-view/workspace.css'),
    'utf8'
  );
  expect(css).toContain('.dw-fields table {\n  height: auto;');
  expect(css).toContain('.dw-fields th,\n.dw-fields td {\n  height: 48px;');
  expect(css).not.toContain('.dw-fields:has(input) table');
});
it('N119 列类型操作按钮单行不换行，并在极窄容器切换为图标模式', () => {
  render(
    <ColumnTypeOverridesEditor overrides={[]} onChange={vi.fn()} loadColumns={async () => []} />
  );
  const bar = s.getByTestId('column-type-actions-bar');
  const pickBtn = s.getByRole('button', {
    name: i18n.t('data.rawTables.editor.pickColumnsFromFile'),
  });
  const addBtn = s.getByRole('button', {
    name: i18n.t('data.rawTables.editor.addColumnType'),
  });
  expect(bar.className).toContain('dw-col-type-bar');
  expect(pickBtn.getAttribute('title')).toBe(i18n.t('data.rawTables.editor.pickColumnsFromFile'));
  expect(addBtn.getAttribute('title')).toBe(i18n.t('data.rawTables.editor.addColumnType'));
  const css = fs.readFileSync(
    path.resolve(process.cwd(), 'src/renderer/components/data-view/workspace.css'),
    'utf8'
  );
  expect(css).toContain(
    '.dw-col-type-bar {\n  container-type: inline-size;\n  display: flex;\n  flex-wrap: nowrap;'
  );
  expect(css).toContain(".dw-col-type-bar[data-icon-only='true'] .dw-col-type-btn-label");
});
