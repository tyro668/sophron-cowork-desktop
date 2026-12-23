// @vitest-environment happy-dom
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
it('N109 宽表翻页前后按字段搜索重置到第一页', async () => {
  const columns = Array.from({ length: 20 }, (_, n) => 'Field' + n);
  vi.spyOn(dataClient, 'previewRawTable').mockResolvedValue({ columns, rows: [] } as never);
  render(<FieldPreview target={{ id: 'one', updatedAt: 1 }} />);
  await s.findByText('Field0');
  f.click(s.getByLabelText('下一页'));
  expect(s.getByText('Field8')).toBeTruthy();
  f.click(s.getByText('3', { selector: 'button' }));
  expect(s.getByText('Field19')).toBeTruthy();
  f.click(s.getByLabelText('上一页'));
  expect(s.getByText('Field9')).toBeTruthy();
  f.change(s.getByRole('textbox'), { target: { value: 'field1' } });
  expect(s.getByText('Field1')).toBeTruthy();
  expect(s.queryByText('Field9')).toBeNull();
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
  f.click(await s.findByText('全选'));
  const dialog = s.getByRole('dialog');
  f.click(within(dialog).getAllByRole('button').at(-1)!);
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
