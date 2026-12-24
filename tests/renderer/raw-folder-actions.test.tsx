// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useState } from 'react';
import type { DataRawSource } from '../../src/renderer/types';
import {
  FolderSourceOptionsSection,
  folderOptionsFromSource,
  buildUpdateRawSourceConfigInput,
  isFolderOptionsDirty,
} from '../../src/renderer/components/data-view/raw-source-folder-options';
import {
  NormalizerProjectTree,
  RawTableVersionHistoryPanel,
  type HistoryVersionLike,
} from '../../src/renderer/components/data-view/raw-table-version-history';
import i18n from './i18n-test';
afterEach(cleanup);
const source: DataRawSource = {
  id: 's',
  name: 'Orders',
  sourcePath: '/fixtures',
  sourceKind: 'folder',
  buildMode: 'folder_merge',
  config: { autoInclude: true },
  memberIds: ['a'],
  createdAt: 1,
  updatedAt: 1,
};
function mount(merge = true, disabled = false) {
  let draft = folderOptionsFromSource(source);
  const changed = vi.fn();
  function Host() {
    const [state, set] = useState(draft);
    draft = state;
    return (
      <FolderSourceOptionsSection
        draft={state}
        isMerge={merge}
        disabled={disabled}
        onChange={(next) => {
          set(next);
          changed(next);
        }}
        error={disabled ? 'Unavailable' : null}
      />
    );
  }
  const v = render(<Host />);
  return {
    changed,
    ...v,
    dirty: () => isFolderOptionsDirty(draft, source),
    read: () => buildUpdateRawSourceConfigInput(source.id, draft, merge),
    draft: () => draft,
  };
}
const f = (id: string) => screen.getByTestId('raw-source-folder-' + id) as HTMLInputElement;
const input = (id: string, value: string) => fireEvent.change(f(id), { target: { value } });
const btn = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
async function choose(name: string, label: string) {
  fireEvent.keyDown(screen.getByRole('combobox', { name }), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('option', { name: label }));
}
it('原始表目录：递归、表头、排序、列对齐与系统列，构造保存载荷并反解，全文本不丢失', async () => {
  const v = mount();
  expect(v.dirty()).toBe(false);
  fireEvent.click(f('recursive'));
  expect(v.dirty()).toBe(true);
  await choose('File types', '*.xlsx, *.xls');
  await choose('File order', 'File name (natural order)');
  await choose('Column alignment', 'By column order');
  await choose('Header row', 'Use row number');
  input('header-row', '0');
  expect(v.read().headerRow).toBe(1);
  input('header-row', '3');
  await choose('System columns', 'None');
  fireEvent.click(f('all-text'));
  expect(v.read()).toMatchObject({
    sourceId: 's',
    fileRange: 'excel',
    sheetSelector: { by: 'index', index: 1 },
    schemaStrategy: 'align_by_index',
    sortBy: 'natural',
    recursive: false,
    headerMode: 'manual',
    headerRow: 3,
    systemFields: 'none',
    fieldStrategy: 'all_text',
  });
  const restored = { ...source, config: { ...source.config, ...v.read() } };
  expect(folderOptionsFromSource(restored)).toEqual(v.draft());
  expect(isFolderOptionsDirty(v.draft(), restored)).toBe(false);
});
it('原始表目录：工作表加减保护、按名去空白、合并全部后禁用定位，恢复已填名称', async () => {
  const v = mount();
  expect(btn('-').disabled).toBe(true);
  fireEvent.click(btn('+'));
  expect(f('sheet-index').value).toBe('2');
  fireEvent.click(btn('-'));
  expect(f('sheet-index').value).toBe('1');
  input('sheet-index', '5');
  expect(v.read().sheetSelector).toEqual({ by: 'index', index: 5 });
  await choose('Sheet', 'By sheet name');
  input('sheet-name', '  Detail  ');
  expect(v.read().sheetSelector).toEqual({ by: 'name', name: 'Detail' });
  fireEvent.click(f('sheet-all'));
  expect(f('sheet-name').disabled).toBe(true);
  expect(v.read().sheetStrategy).toBe('all');
  fireEvent.click(f('sheet-all'));
  expect(f('sheet-name').value.trim()).toBe('Detail');
  expect(v.read().sheetStrategy).toBe('selector');
});
it.each(['-2', '1.2', '3abc4', '1e3', '9007199254740992'])(
  '原始表目录：拒绝把非法序号 %s 偷换成另一个有效工作表',
  (value) => {
    const v = mount();
    input('sheet-index', '7');
    input('sheet-index', value);
    expect(f('sheet-index').value).toBe('7');
    expect(v.read().sheetSelector).toEqual({ by: 'index', index: 7 });
  }
);
it('原始表目录：逐文件模式不夹带合并策略；清空临时密码后载荷不再带该字段', () => {
  const v = mount(false);
  expect(screen.queryByTestId('raw-source-folder-sheet-all')).toBeNull();
  expect(v.read()).not.toHaveProperty('sortBy');
  expect(v.read()).not.toHaveProperty('sheetStrategy');
  expect(v.read()).not.toHaveProperty('schemaStrategy');
  input('password', 'fixture only');
  expect(v.dirty()).toBe(true);
  expect(v.read().password).toBe('fixture only');
  input('password', '');
  expect(v.dirty()).toBe(false);
  expect(v.read()).not.toHaveProperty('password');
});
it('原始表目录：忙态禁用控件，错误可见，操作不提交', () => {
  const v = mount(true, true);
  expect(screen.getByRole('alert').textContent).toBe('Unavailable');
  for (const c of [
    ...screen.getAllByRole('combobox'),
    btn('+'),
    btn('-'),
    ...['all-text', 'recursive', 'sheet-all', 'sheet-index', 'password'].map(f),
  ]) {
    expect((c as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(c);
  }
  expect(v.changed).not.toHaveBeenCalled();
});
const t = (k: string) => String(i18n.t(k));
const versions: HistoryVersionLike[] = [
  { id: 'old', version: 1, status: 'published', updatedAt: 1 },
  { id: 'next', version: 2, status: 'draft', updatedAt: 2 },
  { id: 'third', version: 3, status: 'draft', updatedAt: 3 },
];
function history() {
  return {
    versions,
    currentVersion: versions[0],
    currentVersionId: 'old',
    loading: false,
    t,
    onRefresh: vi.fn(),
    onOpen: vi.fn(),
    onDelete: vi.fn(),
    onPublish: vi.fn(),
    deletingVersionId: null,
    publishingVersionId: null,
    diffOf: () => null,
  };
}
const del = () =>
  screen.getAllByLabelText(t('data.rawTables.editor.deleteVersionAction')) as HTMLButtonElement[];
const apply = () => screen.getAllByTestId('normalizer-version-publish') as HTMLButtonElement[];
it('原始表版本：刷新、打开、应用和删除只指向目标草稿；已发布不可删除，拒绝版本不可应用', () => {
  const p = history();
  render(<RawTableVersionHistoryPanel {...p} blockedVersionId="third" />);
  fireEvent.click(btn('Refresh'));
  expect(p.onRefresh).toHaveBeenCalledOnce();
  fireEvent.click(screen.getAllByTestId('version-open')[2]);
  expect(p.onOpen).toHaveBeenCalledWith(versions[2]);
  expect(del()[0].disabled).toBe(true);
  expect(apply()[1].disabled).toBe(true);
  for (const b of [...apply(), ...del().slice(0, 2)]) fireEvent.click(b);
  expect(p.onDelete.mock.calls).toEqual([[versions[1]]]);
  expect(p.onPublish.mock.calls).toEqual([[versions[1]]]);
});
it.each(['publishingVersionId', 'deletingVersionId', 'loading'])(
  '原始表版本：%s 期间全列表互斥，完成后可操作',
  (key) => {
    const p = history();
    const el = render(
      <RawTableVersionHistoryPanel {...p} {...{ [key]: key === 'loading' ? true : 'next' }} />
    );
    for (const b of [...apply(), ...del(), btn('Refresh')]) {
      expect(b.disabled).toBe(true);
      fireEvent.click(b);
    }
    expect(p.onPublish).not.toHaveBeenCalled();
    expect(p.onDelete).not.toHaveBeenCalled();
    expect(p.onRefresh).not.toHaveBeenCalled();
    el.rerender(<RawTableVersionHistoryPanel {...p} />);
    expect(apply()[1].disabled).toBe(false);
    expect(del()[1].disabled).toBe(false);
  }
);
it('脚本项目文件：目录不可选，同名文件保留完整相对路径', () => {
  const select = vi.fn();
  render(
    <NormalizerProjectTree
      files={['a/main.py', 'b/main.py'].map((path) => ({ path, content: '' }))}
      selectedPath="a/main.py"
      t={t}
      onSelect={select}
    />
  );
  expect(btn('b').disabled).toBe(true);
  fireEvent.click(btn('b'));
  const files = screen.getAllByText('main.py');
  expect(files[0].closest('button')?.getAttribute('aria-current')).toBe('true');
  fireEvent.click(files[1]);
  expect(select.mock.calls).toEqual([['b/main.py']]);
});
it('原始表目录：序号到达安全整数上限，不能再增加或越界写回', () => {
  const v = mount();
  input('sheet-index', String(Number.MAX_SAFE_INTEGER));
  expect(btn('+').disabled).toBe(true);
  fireEvent.click(btn('+'));
  expect(v.read().sheetSelector).toEqual({ by: 'index', index: Number.MAX_SAFE_INTEGER });
});
