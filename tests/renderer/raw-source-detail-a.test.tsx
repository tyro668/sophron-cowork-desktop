// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import i18n from './i18n-test';

const client = vi.hoisted(() => ({
  setRawSourceAutoInclude: vi.fn(),
  updateRawSourceConfig: vi.fn(),
  previewRawTable: vi.fn(),
  refreshRawSource: vi.fn(),
  changeRawSourcePath: vi.fn(),
  scanRawSource: vi.fn(),
  rebuildRawSource: vi.fn(),
  getRawSourceRebuildImpact: vi.fn(),
  pickRawTableSourcePath: vi.fn(),
  showItemInFolder: vi.fn(),
}));
vi.mock('../../src/renderer/features/data/api/data-client', () => ({ dataClient: client }));

const toast = vi.hoisted(() => ({ showToast: vi.fn() }));
vi.mock('../../src/renderer/utils/toast', () => toast);

import {
  RawSourceDetail,
  memberShortName,
} from '../../src/renderer/components/data-view/raw-source-detail';
import { ParsingDetailSection } from '../../src/renderer/components/data-view/raw-table-editor/ParsingDetailSection';
import {
  getDefaultExcelRawTableConfig,
  getDefaultFolderRawTableConfig,
} from '../../src/renderer/components/data-view/raw-table-normalizer-utils';

const source = (patch: Record<string, unknown> = {}) =>
  ({
    id: 's1',
    name: '01_客户主数据.xlsx',
    sourcePath: '/d/01_客户主数据.xlsx',
    sourceKind: 'excel',
    buildMode: 'excel_per_sheet',
    config: { autoInclude: true, knownMembers: ['客户主数据', '关联说明'], lastScannedAt: 1 },
    memberIds: ['t1', 't2'],
    createdAt: 1,
    updatedAt: 1,
    ...patch,
  }) as never;
const table = (id: string, patch: Record<string, unknown> = {}) =>
  ({
    id,
    name: `01_客户主数据 / ${id}`,
    memberKey: id,
    memberStatus: 'ok',
    sourcePath: '/d/01_客户主数据.xlsx',
    sourceKind: 'excel',
    inputConfig: {},
    relatedPipelineNames: [],
    rowCount: 30,
    columnCount: 10,
    updatedAt: 1,
    ...patch,
  }) as never;

function renderDetail(
  src = source(),
  tables = [table('客户主数据'), table('关联说明')],
  extra: Record<string, unknown> = {}
) {
  const fixed = {
    ...(src as object),
    memberIds: (tables as Array<{ id: string }>).map((t) => t.id),
  };
  const handlers = {
    onBack: vi.fn(),
    onOpenTable: vi.fn(),
    onRebuilt: vi.fn(),
    onChanged: vi.fn(),
  };
  render(<RawSourceDetail source={fixed as never} rawTables={tables} {...handlers} {...extra} />);
  return handlers;
}

beforeEach(async () => {
  await i18n.changeLanguage('zh');
  vi.clearAllMocks();
  client.setRawSourceAutoInclude.mockResolvedValue({});
  client.previewRawTable.mockResolvedValue({ columns: [], rows: [], total: 0 });
});

describe('RawSourceDetail (方案 A)', () => {
  it('shows the source group and short member names with size and status', () => {
    renderDetail();
    expect(screen.getByText('数据来源')).toBeTruthy();
    expect(screen.getByTestId('raw-source-change-file').textContent).toContain('更换文件');
    expect(screen.getByText('修改将重建原始表')).toBeTruthy();
    expect(screen.getByTestId('raw-source-last-scan').textContent).toContain('2 个 Sheet，无变化');
    const rows = screen.getAllByTestId('raw-source-member-row');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getAllByText('客户主数据').length).toBeGreaterThan(0);
    expect(rows[0].textContent).not.toContain('01_客户主数据 /');
    expect(rows[0].textContent).toContain('30 × 10');
    expect(rows[0].textContent).toContain('正常');
  });

  it('persists the auto-include toggle and rolls back on failure', async () => {
    const h = renderDetail();
    const toggle = screen.getByTestId('raw-source-auto-include');
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(toggle);
    await waitFor(() => expect(client.setRawSourceAutoInclude).toHaveBeenCalledWith('s1', false));
    await waitFor(() => expect(h.onChanged).toHaveBeenCalled());
    client.setRawSourceAutoInclude.mockRejectedValueOnce(new Error('boom'));
    fireEvent.click(toggle);
    await waitFor(() => expect(screen.getByText(/保存失败/)).toBeTruthy());
    expect(toggle.getAttribute('aria-checked')).toBe('false');
  });

  it('row actions preview / open', async () => {
    const h = renderDetail();
    fireEvent.click(screen.getAllByTestId('raw-source-member-open')[1]);
    expect(h.onOpenTable).toHaveBeenCalledWith(expect.objectContaining({ id: '关联说明' }));
    fireEvent.click(screen.getAllByTestId('raw-source-member-preview')[1]);
    expect(screen.getByTestId('raw-source-detail-data')).toBeTruthy();
    await waitFor(() =>
      expect(client.previewRawTable).toHaveBeenCalledWith(
        expect.objectContaining({ id: '关联说明' })
      )
    );
  });

  it('folder merge lists included files; single-table modes disable auto-include', () => {
    renderDetail(
      source({
        sourceKind: 'folder',
        buildMode: 'folder_merge',
        name: '月报',
        sourcePath: '/d/月报',
      }),
      [
        table('m1', {
          name: '月报',
          inputConfig: { mergeReport: { includedFiles: ['1月.csv', '2月.csv'] } },
        }),
      ]
    );
    expect(screen.getByText('文件夹')).toBeTruthy();
    expect(screen.getByText('合并自')).toBeTruthy();
    expect(screen.getAllByTestId('raw-source-merged-part').map((r) => r.textContent)).toEqual([
      '1月.csv',
      '2月.csv',
    ]);
    const toggle = screen.getByTestId('raw-source-auto-include') as HTMLButtonElement;
    expect(toggle.disabled).toBe(true);
    expect(screen.getByText('以后新增的文件自动导入')).toBeTruthy();
  });

  it('memberShortName strips the stem of the name or the path', () => {
    const s = source({ name: 'U_PS', sourcePath: '/x/per_sheet.xlsx' });
    expect(memberShortName(table('a', { name: 'per_sheet / 客户' }), s)).toBe('客户');
    expect(memberShortName(table('a', { name: 'U_PS / 客户' }), s)).toBe('客户');
    expect(memberShortName(table('a', { name: '其他' }), s)).toBe('其他');
  });

  describe('inline 组织方式 change', () => {
    const sheet = (name: string, rows: number) => ({
      name,
      rowCount: rows,
      columnCount: 2,
      columns: ['日期', '金额'],
      empty: false,
    });
    beforeEach(() => {
      client.scanRawSource.mockResolvedValue({
        sourcePath: '/d/01_客户主数据.xlsx',
        kind: 'excel',
        name: '01_客户主数据.xlsx',
        sizeBytes: 1,
        sheets: [sheet('客户主数据', 30), sheet('关联说明', 3)],
        files: [],
        merge: null,
      });
      client.getRawSourceRebuildImpact.mockResolvedValue({
        sourceId: 's1',
        tables: [{ id: '客户主数据', name: '客户主数据', rowCount: 30, pipelineNames: [] }],
      });
    });

    async function pickBuildMode(optionName: RegExp | string, settle = false) {
      const trigger = screen.getByTestId('raw-source-build-mode');
      expect(trigger.getAttribute('role')).toBe('combobox');
      fireEvent.keyDown(trigger, { key: 'Enter' });
      const option = await screen.findByRole('option', { name: optionName });
      if (settle)
        await act(async () => {
          fireEvent.click(option);
        });
      else fireEvent.click(option);
    }

    it('stays on the page, shows the new options with 保存 / 取消, and 取消 restores', async () => {
      const h = renderDetail();
      await pickBuildMode(/选择一个 Sheet，单张表|One sheet, single table/i);
      expect(screen.getByTestId('raw-source-detail')).toBeTruthy();
      expect(screen.getByTestId('raw-source-mode-change-hint').textContent).toContain('改为');
      expect(screen.queryByTestId('raw-source-detail-tables')).toBeNull();
      expect(screen.queryByTestId('raw-source-refresh')).toBeNull();
      await waitFor(() =>
        expect(screen.getByTestId('raw-source-mode-editor').textContent).toContain('关联说明')
      );
      fireEvent.click(screen.getByTestId('raw-source-mode-cancel'));
      expect(screen.queryByTestId('raw-source-mode-change')).toBeNull();
      expect(screen.getByTestId('raw-source-detail-tables')).toBeTruthy();
      expect(screen.getByTestId('raw-source-build-mode').textContent).toMatch(
        /每个 Sheet 一张表|One table per sheet/i
      );
      expect(client.rebuildRawSource).not.toHaveBeenCalled();
      expect(h.onRebuilt).not.toHaveBeenCalled();
    });

    it('picking the original mode again also cancels', async () => {
      renderDetail();
      await pickBuildMode(/选择一个 Sheet，单张表|One sheet, single table/i);
      expect(screen.getByTestId('raw-source-mode-change')).toBeTruthy();
      await pickBuildMode(/每个 Sheet 一张表|One table per sheet/i);
      expect(screen.queryByTestId('raw-source-mode-change')).toBeNull();
    });

    it('N401 影响确认中关闭与取消不删表，重新打开需要重新勾选', async () => {
      renderDetail();
      await pickBuildMode(/选择一个 Sheet，单张表|One sheet, single table/i, true);
      const save = screen.getByTestId('raw-source-mode-save') as HTMLButtonElement;
      await waitFor(() => expect(save.disabled).toBe(false));
      for (const how of ['close', 'escape']) {
        fireEvent.click(save);
        const confirm = (await screen.findByTestId(
          'raw-source-rebuild-confirm'
        )) as HTMLButtonElement;
        expect(confirm.disabled).toBe(true);
        fireEvent.click(screen.getByTestId('raw-source-rebuild-ack'));
        expect(confirm.disabled).toBe(false);
        if (how === 'close') fireEvent.click(screen.getByLabelText('close'));
        else fireEvent.keyDown(confirm, { key: 'Escape', code: 'Escape' });
        await waitFor(() => expect(screen.queryByTestId('raw-source-rebuild-dialog')).toBeNull());
      }
      expect(client.rebuildRawSource).not.toHaveBeenCalled();
    });
    it('N402 删除请求未结束，不能提前关闭或双提交', async () => {
      let resolve!: (v: unknown) => void;
      client.rebuildRawSource.mockImplementationOnce(
        () =>
          new Promise((r) => {
            resolve = r;
          })
      );
      const h = renderDetail();
      await pickBuildMode(/选择一个 Sheet，单张表|One sheet, single table/i, true);
      const save = screen.getByTestId('raw-source-mode-save') as HTMLButtonElement;
      await waitFor(() => expect(save.disabled).toBe(false));
      fireEvent.click(save);
      const confirm = (await screen.findByTestId(
        'raw-source-rebuild-confirm'
      )) as HTMLButtonElement;
      fireEvent.click(screen.getByTestId('raw-source-rebuild-ack'));
      fireEvent.click(confirm);
      await waitFor(() => expect(client.rebuildRawSource).toHaveBeenCalledOnce());
      fireEvent.click(confirm);
      fireEvent.click(screen.getByLabelText('close'));
      expect.soft(screen.queryByTestId('raw-source-rebuild-dialog')).not.toBeNull();
      expect(client.rebuildRawSource).toHaveBeenCalledTimes(1);
      resolve({ source: { id: 's1' }, tables: [], skipped: [] });
      await waitFor(() => expect(h.onRebuilt).toHaveBeenCalledOnce());
    });
    it('保存 opens the delete confirmation, then rebuilds and reports back', async () => {
      const result = { source: { id: 's1' }, tables: [{ id: 'n1' }], skipped: [] };
      client.rebuildRawSource.mockResolvedValue(result);
      const h = renderDetail();
      await pickBuildMode(/选择一个 Sheet，单张表|One sheet, single table/i);
      const save = screen.getByTestId('raw-source-mode-save') as HTMLButtonElement;
      await waitFor(() => expect(save.disabled).toBe(false));
      fireEvent.click(save);
      const confirm = await screen.findByTestId('raw-source-rebuild-confirm');
      expect(client.rebuildRawSource).not.toHaveBeenCalled();
      fireEvent.click(screen.getByTestId('raw-source-rebuild-ack'));
      fireEvent.click(confirm);
      await waitFor(() =>
        expect(client.rebuildRawSource).toHaveBeenCalledWith(
          expect.objectContaining({
            sourceId: 's1',
            buildMode: 'excel_single',
            confirmDeleteExistingTables: true,
          })
        )
      );
      await waitFor(() => expect(h.onRebuilt).toHaveBeenCalledWith(result));
      expect(h.onChanged).toHaveBeenCalled();
      expect(screen.queryByTestId('raw-source-mode-change')).toBeNull();
    });
  });

  describe('changing a saved source path', () => {
    const folderSource = () =>
      source({
        id: 's-daily',
        name: '门店日报',
        sourcePath: '/d/日报',
        sourceKind: 'folder',
        buildMode: 'folder_per_file',
        config: { autoInclude: true, knownMembers: ['1月.csv', '2月.csv'], lastScannedAt: 1 },
      });
    const folderTables = () => [
      table('1月.csv', { name: '1月.csv', sourcePath: '/d/日报/1月.csv', sourceKind: 'folder' }),
      table('2月.csv', { name: '2月.csv', sourcePath: '/d/日报/2月.csv', sourceKind: 'folder' }),
    ];
    const okResult = (path: string) => ({
      source: { id: 's-daily', name: '门店日报', sourcePath: path },
      refreshed: ['1月.csv', '2月.csv'],
      added: [],
      missing: [],
      failed: [],
      renames: [],
      addedItems: [],
      missingItems: [],
      removed: [],
      removedItems: [],
      unchangedNames: ['1月.csv', '2月.csv'],
    });

    it('shows 更换文件夹 on a saved folder source', () => {
      renderDetail(folderSource(), folderTables());
      expect(screen.getByTestId('raw-source-change-folder').textContent).toContain('更换文件夹');
      expect(screen.queryByTestId('raw-source-reveal')).toBeNull();
    });

    it('picks a folder, persists the new path and rematerializes', async () => {
      client.pickRawTableSourcePath.mockResolvedValue('/d/新日报');
      client.changeRawSourcePath.mockResolvedValue(okResult('/d/新日报'));
      const h = renderDetail(folderSource(), folderTables());
      fireEvent.click(screen.getByTestId('raw-source-change-folder'));
      await waitFor(() => expect(client.pickRawTableSourcePath).toHaveBeenCalledWith('folder'));
      await waitFor(() =>
        expect(client.changeRawSourcePath).toHaveBeenCalledWith({
          sourceId: 's-daily',
          sourcePath: '/d/新日报',
        })
      );
      expect(h.onChanged).toHaveBeenCalled();
      expect(toast.showToast).toHaveBeenCalledWith('success', expect.any(String));
    });

    it('does nothing when the folder picker is cancelled', async () => {
      client.pickRawTableSourcePath.mockResolvedValue(null);
      const h = renderDetail(folderSource(), folderTables());
      fireEvent.click(screen.getByTestId('raw-source-change-folder'));
      await waitFor(() => expect(client.pickRawTableSourcePath).toHaveBeenCalled());
      expect(client.changeRawSourcePath).not.toHaveBeenCalled();
      expect(h.onChanged).not.toHaveBeenCalled();
      expect(toast.showToast).not.toHaveBeenCalled();
    });

    it('toasts when changing the folder fails', async () => {
      client.pickRawTableSourcePath.mockResolvedValue('/d/empty');
      client.changeRawSourcePath.mockRejectedValue(
        new Error('E_SOURCE_EMPTY: 所选文件夹中没有可导入的 Excel 或 CSV 文件')
      );
      renderDetail(folderSource(), folderTables());
      fireEvent.click(screen.getByTestId('raw-source-change-folder'));
      await waitFor(() =>
        expect(toast.showToast).toHaveBeenCalledWith('error', expect.stringMatching(/没有可导入/))
      );
    });

    it('toasts when refresh removes tables whose files are gone', async () => {
      client.refreshRawSource.mockResolvedValue({
        source: { id: 's-daily', name: '门店日报', sourcePath: '/d/日报' },
        refreshed: ['1月.csv'],
        added: [],
        missing: [],
        failed: [],
        renames: [],
        addedItems: [],
        missingItems: [],
        removed: ['2月.csv'],
        removedItems: [{ id: '2月.csv', name: '2月.csv', key: '2月.csv', pipelineNames: [] }],
        unchangedNames: ['1月.csv'],
      });
      renderDetail(folderSource(), folderTables());
      fireEvent.click(screen.getByTestId('raw-source-refresh'));
      await waitFor(() =>
        expect(toast.showToast).toHaveBeenCalledWith(
          'success',
          expect.stringMatching(/已移除 1 张表（文件已不存在）：2月\.csv/)
        )
      );
    });

    it('hides the change control for a cloud source', () => {
      renderDetail(
        source({ sourceKind: 'cloud', buildMode: 'cloud_table', sourcePath: 'cloud://t' }),
        [table('t1', { sourceKind: 'cloud', sourcePath: 'cloud://t' })]
      );
      expect(screen.queryByTestId('raw-source-change-folder')).toBeNull();
      expect(screen.queryByTestId('raw-source-change-file')).toBeNull();
    });
  });

  describe('title-bar table switcher', () => {
    const three = () => [table('客户'), table('商品'), table('订单', { rowCount: 180 })];
    const lastPreviewId = () => client.previewRawTable.mock.calls.at(-1)?.[0].id;
    const current = () => screen.getByTestId('raw-source-detail-current');
    const openMenu = () => fireEvent.click(current());

    it('N403 切表时旧预览迟到不能覆盖新表或显示旧错误', async () => {
      let reject!: (e: Error) => void;
      client.previewRawTable.mockImplementationOnce(
        () =>
          new Promise((_, r) => {
            reject = r;
          })
      );
      renderDetail(source({ id: 'switch' }), three());
      fireEvent.click(screen.getByTestId('raw-source-detail-tab-data'));
      await waitFor(() => expect(lastPreviewId()).toBe('客户'));
      openMenu();
      fireEvent.click(screen.getAllByTestId('raw-source-switcher-option')[2]);
      await waitFor(() => expect(lastPreviewId()).toBe('订单'));
      await act(async () => reject(new Error('stale customer error')));
      expect(current().textContent).toContain('订单');
      expect(screen.queryByText(/stale customer/)).toBeNull();
    });
    it('N404 预览重试针对同一成员，返回未重建', async () => {
      client.previewRawTable.mockRejectedValueOnce(Error('offline'));
      const h = renderDetail(source({ id: 'retry' }), three());
      fireEvent.click(screen.getAllByTestId('raw-source-member-preview')[2]);
      fireEvent.click(await screen.findByText(i18n.t('data.preview.retry')));
      await waitFor(() => expect(client.previewRawTable).toHaveBeenCalledTimes(2));
      expect(client.previewRawTable.mock.calls[1]).toEqual(client.previewRawTable.mock.calls[0]);
      expect(lastPreviewId()).toBe('订单');
      fireEvent.click(screen.getByText('返回'));
      expect(h.onBack).toHaveBeenCalledOnce();
      expect(client.rebuildRawSource).not.toHaveBeenCalled();
    });
    it('the title name opens a checked list; switching drives data and config tabs', async () => {
      renderDetail(source({ id: 'sw1' }), three());
      expect(current().textContent).toContain('客户');
      expect(screen.queryByTestId('raw-source-switcher')).toBeNull();
      openMenu();
      const options = screen.getAllByTestId('raw-source-switcher-option');
      expect(options).toHaveLength(3);
      expect(options[0].getAttribute('aria-selected')).toBe('true');
      expect(options[2].textContent).toContain('180');
      expect(screen.queryByTestId('raw-source-switcher-search')).toBeNull();
      fireEvent.click(options[2]);
      expect(screen.queryByTestId('raw-source-switcher')).toBeNull();
      expect(current().textContent).toContain('订单');
      const rows = screen.getAllByTestId('raw-source-member-row');
      expect(rows[2].className).toContain('bg-accent-muted');
      fireEvent.click(screen.getByTestId('raw-source-detail-tab-data'));
      await waitFor(() => expect(lastPreviewId()).toBe('订单'));
      openMenu();
      fireEvent.click(screen.getAllByTestId('raw-source-switcher-option')[1]);
      await waitFor(() => expect(lastPreviewId()).toBe('商品'));
      expect(screen.queryByText(/预览：/)).toBeNull();
      fireEvent.click(screen.getByTestId('raw-source-detail-tab-config'));
      fireEvent.click(screen.getAllByTestId('raw-source-member-row')[0]);
      expect(current().textContent).toContain('客户');
    });

    it('opens on the child picked in the list, else the last viewed table', async () => {
      renderDetail(source({ id: 'sw2' }), three(), { initialTableId: '订单' });
      expect(current().textContent).toContain('订单');
      openMenu();
      fireEvent.click(screen.getAllByTestId('raw-source-switcher-option')[1]);
      cleanup();
      renderDetail(source({ id: 'sw2' }), three());
      expect(current().textContent).toContain('商品');
      fireEvent.click(screen.getByTestId('raw-source-detail-tab-data'));
      await waitFor(() => expect(lastPreviewId()).toBe('商品'));
    });

    it('adds search for many tables and marks missing ones', async () => {
      const many = ['a1', 'a2', 'a3', 'a4', 'a5', 'b6'].map((id) =>
        table(id, id === 'b6' ? { memberStatus: 'missing' } : {})
      );
      renderDetail(source({ id: 'sw3' }), many);
      openMenu();
      fireEvent.change(screen.getByTestId('raw-source-switcher-search'), {
        target: { value: 'b' },
      });
      const options = screen.getAllByTestId('raw-source-switcher-option');
      expect(options).toHaveLength(1);
      expect(options[0].className).toContain('text-warning');
      expect(options[0].textContent).toContain('上次导入的数据');
      fireEvent.click(options[0]);
      expect(current().className).toContain('text-warning');
      expect(current().getAttribute('title')).toBe('上次导入的数据');
    });

    it('has no switcher for single-table or merged sources', () => {
      renderDetail(source({ id: 'sw4', sourceKind: 'folder', buildMode: 'folder_merge' }), [
        table('m1'),
      ]);
      expect(screen.queryByTestId('raw-source-detail-current')).toBeNull();
    });
  });

  describe('inline folder configuration editing', () => {
    it('N405 取消目录递归变更恢复原开关，未写盘或重建', () => {
      const h = renderDetail(
        source({
          id: 'f1',
          sourcePath: '/work/日报',
          sourceKind: 'folder',
          buildMode: 'folder_per_file',
          config: { recursive: true, autoInclude: true, fileRange: 'excel_csv' },
        }),
        [table('t1')]
      );
      const rec = () =>
        screen.getByTestId('raw-source-folder-recursive').getAttribute('aria-checked');
      expect(rec()).toBe('true');
      fireEvent.click(screen.getByTestId('raw-source-folder-recursive'));
      expect(rec()).toBe('false');
      fireEvent.click(screen.getByTestId('raw-source-cancel-config'));
      expect(rec()).toBe('true');
      expect(screen.queryByTestId('raw-source-save-config')).toBeNull();
      expect(client.updateRawSourceConfig).not.toHaveBeenCalled();
      expect(client.rebuildRawSource).not.toHaveBeenCalled();
      expect(h.onChanged).not.toHaveBeenCalled();
    });
    it('lets folder_per_file source detail edit folder options and save via updateRawSourceConfig', async () => {
      client.updateRawSourceConfig.mockResolvedValue({
        source: source({
          id: 'sf1',
          sourceKind: 'folder',
          buildMode: 'folder_per_file',
          config: { autoInclude: true, recursive: false, fieldStrategy: 'all_text' },
        }),
        refreshed: ['t1'],
      });
      const onChanged = vi.fn();
      renderDetail(
        source({
          id: 'sf1',
          name: '日报目录',
          sourcePath: '/d/日报目录',
          sourceKind: 'folder',
          buildMode: 'folder_per_file',
          config: { autoInclude: true, fileRange: 'excel_csv', recursive: true },
        }),
        [table('t1')],
        { onChanged }
      );
      expect(screen.getByTestId('raw-source-folder-options')).toBeTruthy();
      const sheetByTrigger = screen.getByTestId('raw-source-folder-sheet-by');
      expect(sheetByTrigger.getAttribute('role')).toBe('combobox');
      expect(sheetByTrigger.parentElement?.className).toContain('ui-flush-split');
      expect(screen.queryByTestId('raw-source-save-config')).toBeNull();

      fireEvent.click(screen.getByTestId('raw-source-folder-recursive'));
      fireEvent.click(screen.getByTestId('raw-source-folder-all-text'));
      const saveBtn = screen.getByTestId('raw-source-save-config');
      fireEvent.click(saveBtn);

      await waitFor(() =>
        expect(client.updateRawSourceConfig).toHaveBeenCalledWith(
          expect.objectContaining({
            sourceId: 'sf1',
            recursive: false,
            fieldStrategy: 'all_text',
          })
        )
      );
      expect(onChanged).toHaveBeenCalled();
    });

    it('renders complete folder options in ParsingDetailSection for folder_merge raw tables', () => {
      const folderConfig = getDefaultFolderRawTableConfig();
      const onUpdateConfig = vi.fn();
      render(
        <ParsingDetailSection
          localSourceKind="folder"
          localConfig={folderConfig}
          excelConfig={getDefaultExcelRawTableConfig()}
          folderConfig={folderConfig}
          disabled={false}
          onUpdateConfig={onUpdateConfig}
          loadSourceColumns={async () => []}
        />
      );
      expect(screen.getByTestId('raw-table-folder-options')).toBeTruthy();
      const tableSheetByTrigger = screen.getByTestId('raw-table-folder-sheet-by');
      expect(tableSheetByTrigger.getAttribute('role')).toBe('combobox');
      expect(tableSheetByTrigger.parentElement?.className).toContain('ui-flush-split');
      expect(screen.getByTestId('raw-table-folder-sheet-index')).toBeTruthy();
      expect(screen.getByTestId('raw-table-folder-sheet-all-tip')).toBeTruthy();
      expect(screen.getByTestId('raw-table-folder-all-text-tip')).toBeTruthy();

      fireEvent.click(screen.getByTestId('raw-table-folder-sheet-all'));
      expect(onUpdateConfig).toHaveBeenLastCalledWith(
        expect.objectContaining({ sheetStrategy: 'all' })
      );

      fireEvent.click(screen.getByTestId('raw-table-folder-all-text'));
      expect(onUpdateConfig).toHaveBeenLastCalledWith(
        expect.objectContaining({ fieldStrategy: 'all_text' })
      );
    });
  });
});
