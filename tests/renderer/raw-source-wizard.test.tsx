// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import i18n from './i18n-test';

const client = vi.hoisted(() => ({
  scanRawSource: vi.fn(),
  previewRawTableSource: vi.fn(
    async (input: { config: { columnTypeOverrides?: { type: string }[] } }) => {
      const asInt = input.config.columnTypeOverrides?.[0]?.type === 'integer';
      return {
        columns: ['门店编码'],
        columnTypes: [{ name: '门店编码', type: asInt ? 'integer' : 'text' }],
        rows: [{ 门店编码: asInt ? '1' : '001' }],
      };
    }
  ),
  createRawSource: vi.fn(),
  rebuildRawSource: vi.fn(),
  getRawSourceRebuildImpact: vi.fn(),
  pickRawTableSourcePath: vi.fn(),
}));
vi.mock('../../src/renderer/features/data/api/data-client', () => ({ dataClient: client }));

import { RawSourceWizard } from '../../src/renderer/components/data-view/raw-source-wizard';
import { RebuildConfirmDialog } from '../../src/renderer/components/data-view/raw-source-rebuild-dialog';
import { groupBySource } from '../../src/renderer/components/data-view/raw-tables';

const sheet = (name: string, columns = ['日期', '金额'], rowCount = 10) => ({
  name,
  rowCount,
  columnCount: columns.length,
  columns,
  empty: false,
});
const excelScan = {
  sourcePath: '/d/销售.xlsx',
  kind: 'excel',
  name: '销售.xlsx',
  sizeBytes: 1,
  sheets: [sheet('1月'), sheet('2月'), sheet('说明', ['备注'], 2)],
  files: [],
  merge: null,
};
const source = (patch: Record<string, unknown> = {}) => ({
  id: 's1',
  name: '销售.xlsx',
  sourcePath: '/d/销售.xlsx',
  sourceKind: 'excel',
  buildMode: 'excel_per_sheet',
  config: { autoInclude: true },
  memberIds: ['t1', 't2'],
  createdAt: 1,
  updatedAt: 1,
  ...patch,
});
const table = (id: string, patch: Record<string, unknown> = {}) => ({
  id,
  name: id,
  rowCount: 10,
  updatedAt: 1,
  sourceId: 's1',
  ...patch,
});

function props(overrides: Record<string, unknown> = {}) {
  return {
    onBack: vi.fn(),
    onOpenCloud: vi.fn(),
    onCreated: vi.fn(),
    ...overrides,
  };
}

async function scanPath(path: string) {
  const input = screen.getByTestId('raw-source-path-input');
  fireEvent.change(input, { target: { value: path } });
  await act(async () => {
    fireEvent.keyDown(input, { key: 'Enter' });
  });
}

async function selectHeaderRow(sheetIndex: number, row: number) {
  const trigger = screen.getAllByRole('combobox', { name: 'Header row' })[sheetIndex];
  fireEvent.keyDown(trigger, { key: 'Enter' });
  fireEvent.click(await screen.findByRole('option', { name: `Row ${row}` }));
  expect(trigger.textContent).toContain(`Row ${row}`);
}

beforeEach(() => {
  Object.values(client).forEach((fn) => fn.mockReset());
});

describe('RawSourceWizard', () => {
  it('updates the field sample and icon from the effective import recipe on every type change', async () => {
    client.scanRawSource.mockResolvedValue({ ...excelScan, sheets: [sheet('销售', ['门店编码'])] });
    render(<RawSourceWizard {...props()} />);
    await scanPath('/d/销售.xlsx');
    const fields = screen.getByTestId('field-inference');
    await waitFor(() => expect(fields.querySelector('td[title="001"]')).toBeTruthy());
    expect(fields.querySelector('.lucide-type')).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('combobox', { name: /门店编码/ }), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('option', { name: /^Integer$/i }));
    await waitFor(() => expect(fields.querySelector('td[title="1"]')).toBeTruthy());
    expect(fields.querySelector('.lucide-hash')).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('combobox', { name: /门店编码/ }), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('option', { name: /^Text$/i }));
    await waitFor(() => expect(fields.querySelector('td[title="001"]')).toBeTruthy());
    expect(fields.querySelector('.lucide-type')).toBeTruthy();
    expect(client.previewRawTableSource).toHaveBeenLastCalledWith(
      expect.objectContaining({
        config: expect.objectContaining({
          columnTypeOverrides: [{ name: '门店编码', type: 'text' }],
        }),
      })
    );
  });
  it('rescans the second sheet with recursion off and ignores a stale in-flight scan', async () => {
    const folder = (sub: boolean) => ({
      ...excelScan,
      kind: 'folder',
      sourcePath: '/d/门店',
      name: '门店',
      sheets: [],
      files: (sub ? ['1.xlsx', 'sub/3.xlsx'] : ['1.xlsx']).map((relativePath) => ({
        path: '/d/门店/' + relativePath,
        relativePath,
        kind: 'excel',
        status: 'ready',
        sheetNames: ['intro', 'sales'],
        usedSheet: 'sales',
        rowCount: 2,
        columns: ['code'],
      })),
      merge: {
        fileCount: sub ? 2 : 1,
        rowCount: sub ? 4 : 2,
        columns: ['code'],
        filledColumns: [],
      },
    });
    let stale!: (value: unknown) => void;
    client.scanRawSource
      .mockResolvedValueOnce(folder(true))
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            stale = resolve;
          })
      )
      .mockResolvedValueOnce(folder(false));
    render(<RawSourceWizard {...props()} />);
    await scanPath('/d/门店');
    fireEvent.click(screen.getByTestId('raw-source-next'));
    fireEvent.change(screen.getByTestId('raw-source-selector-index'), { target: { value: '2' } });
    await waitFor(() => expect(client.scanRawSource).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByTestId('raw-source-recursive'));
    await waitFor(() =>
      expect(client.scanRawSource).toHaveBeenLastCalledWith(
        expect.objectContaining({ recursive: false, sheetSelector: { by: 'index', index: 2 } })
      )
    );
    await act(async () => stale(folder(true)));
    expect(document.body.textContent).not.toContain('3.xlsx');
    expect(document.body.textContent).toContain('1.xlsx');
    expect((screen.getByTestId('raw-source-create') as HTMLButtonElement).disabled).toBe(false);
  });
  it('explains uncached formulas and prevents creating an unusable single sheet', async () => {
    client.scanRawSource.mockResolvedValue({
      ...excelScan,
      sheets: [
        {
          ...sheet('Summary', [], 0),
          empty: true,
          missingFormulaResults: { count: 20, range: 'B5:F8' },
        },
      ],
    });
    render(<RawSourceWizard {...props()} />);
    await scanPath('/d/orders.xlsx');
    expect(screen.getByRole('alert').textContent).toMatch(/Summary.*20.*B5:F8/);
    expect((screen.getByTestId('raw-source-create') as HTMLButtonElement).disabled).toBe(true);
  });

  it('creates one table per selected sheet and hands off directly via onCreated without a Done step', async () => {
    client.scanRawSource.mockResolvedValue(excelScan);
    const createdResult = {
      source: source(),
      tables: [table('t1', { name: '销售 / 1月' }), table('t2', { name: '销售 / 2月' })],
      skipped: [],
    };
    client.createRawSource.mockResolvedValue(createdResult);
    const p = props();
    render(<RawSourceWizard {...p} />);
    await scanPath('/d/销售.xlsx');
    fireEvent.click(screen.getByTestId('raw-source-mode-excel_per_sheet'));
    fireEvent.click(screen.getByTestId('raw-source-next'));
    // Three sheets checked by default; uncheck "说明".
    fireEvent.click(screen.getByTestId('raw-source-sheet-说明'));
    expect(screen.queryByText(/预览/)).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByTestId('raw-source-create'));
    });
    expect(client.createRawSource).toHaveBeenCalledWith(
      expect.objectContaining({ buildMode: 'excel_per_sheet', sheets: ['1月', '2月'] })
    );
    expect(p.onCreated).toHaveBeenCalledWith(createdResult);
    expect(screen.queryByTestId('raw-source-done')).toBeNull();
    expect(screen.queryByTestId('raw-source-open-data')).toBeNull();
  });

  it('config page follows the grouped layout: select-all, counts, merge reason, tabs', async () => {
    client.scanRawSource.mockResolvedValue(excelScan);
    render(<RawSourceWizard {...props()} />);
    await scanPath('/d/销售.xlsx');
    fireEvent.click(screen.getByTestId('raw-source-mode-excel_per_sheet'));
    fireEvent.click(screen.getByTestId('raw-source-next'));
    expect(screen.getByTestId('raw-source-source-group').textContent).toContain('/d/销售.xlsx');
    expect(screen.getByTestId('raw-source-create').textContent).toContain('3');
    const count = () => screen.getByTestId('raw-source-selected-count').textContent;
    expect(count()).toMatch(/3\s*\/\s*3/);
    // Different structures: merge is disabled and the reason lives in the ⓘ tooltip.
    expect((screen.getByTestId('raw-source-merge-sheets') as HTMLButtonElement).disabled).toBe(
      true
    );
    expect(screen.getByTestId('raw-source-merge-reason')).toBeTruthy();
    const all = screen.getByTestId('raw-source-sheet-all') as HTMLInputElement;
    expect(all.checked).toBe(true);
    fireEvent.click(all);
    expect(count()).toMatch(/0\s*\/\s*3/);
    fireEvent.click(all);
    expect(count()).toMatch(/3\s*\/\s*3/);
    // Data / Automation tabs are disabled before creation; no footer note.
    const tabs = screen.getByTestId('raw-source-config-tabs').querySelectorAll('[role=tab]');
    expect(Array.from(tabs).map((tab) => (tab as HTMLButtonElement).disabled)).toEqual([
      false,
      true,
      true,
    ]);
    expect(screen.queryByText(/将创建/)).toBeNull();
  });

  it('merges same-structure sheets only when the toggle is on', async () => {
    client.scanRawSource.mockResolvedValue(excelScan);
    client.createRawSource.mockResolvedValue({
      source: source({ buildMode: 'excel_merge_sheets', memberIds: ['t1'] }),
      tables: [table('t1')],
      skipped: [],
    });
    render(<RawSourceWizard {...props()} />);
    await scanPath('/d/销售.xlsx');
    fireEvent.click(screen.getByTestId('raw-source-mode-excel_per_sheet'));
    fireEvent.click(screen.getByTestId('raw-source-next'));
    const toggle = screen.getByTestId('raw-source-merge-sheets');
    expect((toggle as HTMLButtonElement).disabled).toBe(true); // 说明 has different columns
    fireEvent.click(screen.getByTestId('raw-source-sheet-说明'));
    expect((toggle as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(toggle);
    await act(async () => {
      fireEvent.click(screen.getByTestId('raw-source-create'));
    });
    expect(client.createRawSource).toHaveBeenCalledWith(
      expect.objectContaining({ buildMode: 'excel_merge_sheets', sheets: ['1月', '2月'] })
    );
  });

  it('submits only the manual header rows of selected sheets when merging', async () => {
    client.scanRawSource.mockResolvedValue(excelScan);
    client.createRawSource.mockResolvedValue({
      source: source(),
      tables: [table('t1')],
      skipped: [],
    });
    render(<RawSourceWizard {...props()} />);
    await scanPath(excelScan.sourcePath);
    fireEvent.click(screen.getByTestId('raw-source-mode-excel_per_sheet'));
    fireEvent.click(screen.getByTestId('raw-source-next'));
    await selectHeaderRow(2, 3);
    fireEvent.click(screen.getByTestId('raw-source-sheet-说明'));
    fireEvent.click(screen.getByTestId('raw-source-merge-sheets'));
    await selectHeaderRow(0, 2);
    await act(async () => {
      fireEvent.click(screen.getByTestId('raw-source-create'));
    });
    expect(client.createRawSource).toHaveBeenCalledWith(
      expect.objectContaining({
        buildMode: 'excel_merge_sheets',
        sheets: ['1月', '2月'],
        mergeHeaderRows: { '1月': 2 },
      })
    );
  });

  it('resets manual headers when replacing a workbook with the same sheet name', async () => {
    const scan = { ...excelScan, sheets: [sheet('Sheet1')] };
    client.scanRawSource
      .mockResolvedValueOnce(scan)
      .mockResolvedValueOnce({ ...scan, sourcePath: '/d/new.xlsx', name: 'new.xlsx' });
    client.createRawSource.mockResolvedValue({
      source: source(),
      tables: [table('t1')],
      skipped: [],
    });
    render(<RawSourceWizard {...props()} />);
    await scanPath(scan.sourcePath);
    await selectHeaderRow(0, 2);
    fireEvent.click(screen.getByTestId('raw-source-change-file'));
    await scanPath('/d/new.xlsx');
    expect(screen.getByRole('combobox', { name: 'Header row' }).textContent).toContain('Auto');
    await act(async () => {
      fireEvent.click(screen.getByTestId('raw-source-create'));
    });
    expect(client.createRawSource).toHaveBeenCalledWith(
      expect.objectContaining({
        sourcePath: '/d/new.xlsx',
        members: [{ key: 'Sheet1', name: 'new', headerRow: undefined }],
      })
    );
  });

  it('folder merge shows the sheet strategy row, filled-column notice and sends the selector', async () => {
    client.scanRawSource.mockResolvedValue({
      sourcePath: '/d/门店',
      kind: 'folder',
      name: '门店',
      sizeBytes: 1,
      sheets: [],
      files: [
        {
          path: '/d/门店/a.xlsx',
          relativePath: 'a.xlsx',
          kind: 'excel',
          status: 'ready',
          sheetNames: ['明细', '汇总'],
          usedSheet: '明细',
          rowCount: 5,
          columns: ['日期', '金额'],
        },
        {
          path: '/d/门店/b.xlsx',
          relativePath: 'b.xlsx',
          kind: 'excel',
          status: 'ready',
          sheetNames: ['明细'],
          usedSheet: '明细',
          rowCount: 3,
          columns: ['日期'],
        },
        {
          path: '/d/门店/c.xlsx',
          relativePath: 'c.xlsx',
          kind: 'excel',
          status: 'missing_sheet',
          reason: '无“明细”',
          sheetNames: ['Sheet1'],
          usedSheet: null,
          rowCount: 0,
          columns: [],
        },
      ],
      merge: {
        fileCount: 2,
        rowCount: 8,
        filledColumns: [{ name: '金额', missingInFiles: ['b.xlsx'] }],
      },
    });
    client.createRawSource.mockResolvedValue({
      source: source({ sourceKind: 'folder', buildMode: 'folder_merge', memberIds: ['t1'] }),
      tables: [table('t1')],
      skipped: [],
    });
    render(<RawSourceWizard {...props()} />);
    await scanPath('/d/门店');
    fireEvent.click(screen.getByTestId('raw-source-next'));
    expect(screen.getByTestId('raw-source-sheet-strategy')).toBeTruthy();
    const sheetAllTip = screen.getByTestId('raw-source-sheet-all-tip');
    const allTextTip = screen.getByTestId('raw-source-all-text-tip');
    expect(sheetAllTip.parentElement?.className).toContain('whitespace-nowrap');
    expect(allTextTip.parentElement?.className).toContain('whitespace-nowrap');
    fireEvent.mouseEnter(sheetAllTip);
    expect(screen.getByRole('tooltip').textContent).toBeTruthy();
    fireEvent.mouseLeave(sheetAllTip);
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.focus(allTextTip);
    expect(screen.getByRole('tooltip').textContent).toBeTruthy();
    fireEvent.blur(allTextTip);
    expect(screen.getByTestId('raw-source-filled-notice').textContent).toContain('金额');
    expect(screen.getByText('无“明细”')).toBeTruthy();
    // Index stepper never goes below 1.
    fireEvent.change(screen.getByTestId('raw-source-selector-index'), { target: { value: '0' } });
    expect((screen.getByTestId('raw-source-selector-index') as HTMLInputElement).value).toBe('1');
    const selectorBy = screen.getByTestId('raw-source-selector-by');
    expect(selectorBy.getAttribute('role')).toBe('combobox');
    expect(selectorBy.parentElement?.className).toContain('ui-flush-split');
    fireEvent.keyDown(selectorBy, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('option', { name: /按 sheet 名|By sheet name/i }));
    expect(screen.queryByTestId('raw-source-selector-index')).toBeNull();
    fireEvent.change(screen.getByTestId('raw-source-selector-name'), { target: { value: '明细' } });
    await act(async () => {
      fireEvent.click(screen.getByTestId('raw-source-create'));
    });
    expect(client.createRawSource).toHaveBeenCalledWith(
      expect.objectContaining({
        buildMode: 'folder_merge',
        sheetSelector: { by: 'name', name: '明细' },
      })
    );
  });

  it('rebuild asks for confirmation before deleting existing tables', async () => {
    client.scanRawSource.mockResolvedValue(excelScan);
    client.getRawSourceRebuildImpact.mockResolvedValue({
      sourceId: 's1',
      tables: [
        { id: 't1', name: '销售 / 1月', rowCount: 10, pipelineNames: ['月报'] },
        { id: 't2', name: '销售 / 2月', rowCount: 10, pipelineNames: [] },
      ],
    });
    client.rebuildRawSource.mockResolvedValue({
      source: source({ buildMode: 'excel_merge_sheets' }),
      tables: [table('t9')],
      skipped: [],
    });
    render(
      <RawSourceWizard
        {...props({
          rebuild: { source: source(), buildMode: 'excel_single' },
        })}
      />
    );
    await waitFor(() =>
      expect((screen.getByTestId('raw-source-create') as HTMLButtonElement).disabled).toBe(false)
    );
    await act(async () => {
      fireEvent.click(screen.getByTestId('raw-source-create'));
    });
    expect(client.rebuildRawSource).not.toHaveBeenCalled();
    const confirm = await screen.findByTestId('raw-source-rebuild-confirm');
    expect(screen.getByText('月报')).toBeTruthy();
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByTestId('raw-source-rebuild-ack'));
    await act(async () => {
      fireEvent.click(confirm);
    });
    expect(client.rebuildRawSource).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceId: 's1',
        confirmDeleteExistingTables: true,
        buildMode: 'excel_single',
      })
    );
  });
});

describe('RebuildConfirmDialog', () => {
  it('collapses unreferenced tables beyond three and cancels safely', () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    render(
      <RebuildConfirmDialog
        open
        sourceName="销售"
        fromMode="A"
        toMode="B"
        impact={{
          sourceId: 's1',
          tables: ['a', 'b', 'c', 'd', 'e'].map((id) => ({
            id,
            name: `表${id}`,
            rowCount: 1,
            pipelineNames: [],
          })),
        }}
        onCancel={onCancel}
        onConfirm={onConfirm}
      />
    );
    expect(screen.queryByText('表d')).toBeNull();
    fireEvent.click(screen.getByText('Cancel'));
    expect(onCancel).toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});

describe('groupBySource (layout A)', () => {
  it('groups multi-member sources under a header and keeps single sources flat', () => {
    const rows = groupBySource(
      [table('t2'), table('x', { sourceId: 's2' }), table('t1')] as never,
      [source({ memberIds: ['t1', 't2'] }), source({ id: 's2', memberIds: ['x'] })] as never
    );
    expect(rows.map((row) => `${row.kind}:${row.id}`)).toEqual([
      'source:source:s1',
      'rawTable:t1',
      'rawTable:t2',
      'rawTable:x',
    ]);
    expect(rows[1]).toMatchObject({ child: true });
    expect(rows[3]).not.toMatchObject({ child: true });
  });
});

describe('RawSourceWizard embedded (inline 组织方式 change)', () => {
  it('renders only the mode options, reports controls and defaults the merged name', async () => {
    client.scanRawSource.mockResolvedValue({
      sourcePath: '/d/门店',
      kind: 'folder',
      name: '门店',
      sizeBytes: 1,
      sheets: [],
      files: [
        {
          path: '/d/门店/a.xlsx',
          relativePath: 'a.xlsx',
          kind: 'excel',
          status: 'ready',
          sheetNames: ['明细'],
          usedSheet: '明细',
          rowCount: 5,
          columns: ['日期'],
        },
      ],
      merge: { fileCount: 1, rowCount: 5, columns: ['日期'], filledColumns: [] },
    });
    const onControls = vi.fn();
    render(
      <RawSourceWizard
        {...props({
          embedded: true,
          onControls,
          rebuild: {
            source: source({
              name: '门店',
              sourcePath: '/d/门店',
              sourceKind: 'folder',
              buildMode: 'folder_per_file',
            }),
            buildMode: 'folder_merge',
          },
        })}
      />
    );
    await waitFor(() =>
      expect(onControls).toHaveBeenLastCalledWith(expect.objectContaining({ canSave: true }))
    );
    expect(screen.getByTestId('raw-source-mode-editor')).toBeTruthy();
    expect(screen.queryByTestId('raw-source-create')).toBeNull();
    expect(screen.queryByTestId('raw-source-config-tabs')).toBeNull();
    expect(screen.queryByTestId('raw-source-source-group')).toBeNull();
    expect(screen.getByTestId('raw-source-selector-by')).toBeTruthy();
    expect(screen.getByDisplayValue(/^门店(?:（合并）| \(Merged\))$/)).toBeTruthy();
  });
});

describe('source picker and configuration boundaries', () => {
  const get = (id: string) => screen.getByTestId(`raw-source-${id}`);
  const fill = (id: string, value: string) => fireEvent.change(get(id), { target: { value } });
  const tr = (key: string) => String(i18n.t(`data.rawSources.${key}`));
  const press = async (id: string) => {
    await act(async () => {
      fireEvent.click(get(id));
    });
  };
  const choose = async (id: string, key: string) => {
    fireEvent.keyDown(get(id), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('option', { name: tr(`importOptions.${key}`) }));
  };
  it('routes cloud separately, cancels the file picker without scanning, and retries a trimmed path after a failed scan', async () => {
    const p = props();
    client.pickRawTableSourcePath.mockResolvedValue(null);
    client.scanRawSource.mockRejectedValueOnce(new Error('offline read failed')).mockResolvedValue({
      ...excelScan,
      kind: 'csv',
      name: 'demo.csv',
      sourcePath: '/d/demo.csv',
      sheets: [],
    });
    client.createRawSource.mockResolvedValue({
      source: source(),
      tables: [table('t1')],
      skipped: [],
    });
    render(<RawSourceWizard {...p} />);
    await press('pick-cloud');
    expect(p.onOpenCloud).toHaveBeenCalledTimes(1);
    expect(client.pickRawTableSourcePath).not.toHaveBeenCalled();
    await press('pick-file');
    expect(client.pickRawTableSourcePath).toHaveBeenCalledWith('excel');
    expect(client.scanRawSource).not.toHaveBeenCalled();
    fill('path-input', '  /d/demo.csv  ');
    const load = () => screen.getByRole('button', { name: tr('source.loadPath') });
    await act(async () => {
      fireEvent.click(load());
    });
    expect(get('error').textContent).toContain('offline read failed');
    expect(client.createRawSource).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(load());
    });
    expect(client.scanRawSource).toHaveBeenLastCalledWith(
      expect.objectContaining({ sourcePath: '/d/demo.csv' })
    );
    fill('table-name', '门店编码');
    await press('create');
    expect(client.createRawSource).toHaveBeenCalledWith(
      expect.objectContaining({
        sourcePath: '/d/demo.csv',
        buildMode: 'single',
        tableName: '门店编码',
      })
    );
    expect(p.onCreated).toHaveBeenCalledTimes(1);
  });
  it('changes folder sheet by stepper with bounds, then submits the chosen recipe and no stale index', async () => {
    const folder = {
      ...excelScan,
      kind: 'folder',
      name: '销售',
      sourcePath: '/d/销售',
      sheets: [],
      files: [
        {
          relativePath: 'a.xlsx',
          path: '/d/销售/a.xlsx',
          kind: 'excel',
          status: 'ready',
          sheetNames: ['intro', 'sales'],
          usedSheet: 'sales',
          rowCount: 2,
          columns: ['code'],
        },
      ],
      merge: { fileCount: 1, rowCount: 2, columns: ['code'], filledColumns: [] },
    };
    client.scanRawSource.mockResolvedValue(folder);
    client.createRawSource.mockResolvedValue({
      source: source(),
      tables: [table('t1')],
      skipped: [],
    });
    render(<RawSourceWizard {...props()} />);
    await scanPath(folder.sourcePath);
    await press('next');
    const minus = () => screen.getByRole('button', { name: '-' }) as HTMLButtonElement;
    expect(minus().disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '+' }));
    await waitFor(() =>
      expect(client.scanRawSource).toHaveBeenLastCalledWith(
        expect.objectContaining({ sheetSelector: { by: 'index', index: 2 } })
      )
    );
    fireEvent.click(minus());
    await waitFor(() =>
      expect(client.scanRawSource).toHaveBeenLastCalledWith(
        expect.objectContaining({ sheetSelector: { by: 'index', index: 1 } })
      )
    );
    expect(minus().disabled).toBe(true);
    fill('merged-name', '选中明细');
    await choose('sort-by', 'sort.natural');
    await choose('schema-strategy', 'schemaIndex');
    await choose('folder-header-mode', 'headerManual');
    fill('folder-header-row', '3');
    await choose('system-fields', 'systemNone');
    await press('all-text');
    await press('sheet-all-files');
    fill('password', 'offline fixture');
    await press('create');
    expect(client.createRawSource).toHaveBeenCalledWith(
      expect.objectContaining({
        sheetSelector: { by: 'index', index: 1 },
        tableName: '选中明细',
        sortBy: 'natural',
        schemaStrategy: 'align_by_index',
        sheetStrategy: 'all',
        headerMode: 'manual',
        headerRow: 3,
        fieldStrategy: 'all_text',
        systemFields: 'none',
        password: 'offline fixture',
      })
    );
  });
  it('expands hidden rebuild effects, closes after acknowledgement and requires a fresh acknowledgement', async () => {
    client.scanRawSource.mockResolvedValue(excelScan);
    client.getRawSourceRebuildImpact.mockResolvedValue({
      sourceId: 's1',
      tables: Array.from({ length: 5 }, (_, i) => ({
        id: `t${i}`,
        name: `旧明细${i}`,
        rowCount: 1,
        pipelineNames: [],
      })),
    });
    render(
      <RawSourceWizard {...props({ rebuild: { source: source(), buildMode: 'excel_single' } })} />
    );
    await waitFor(() => expect((get('create') as HTMLButtonElement).disabled).toBe(false));
    await press('create');
    expect(screen.queryByText('旧明细4')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: tr('rebuild.expand') }));
    expect(screen.getByText('旧明细4')).toBeTruthy();
    await press('rebuild-ack');
    expect((get('rebuild-confirm') as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'close' }));
    expect(screen.queryByTestId('raw-source-rebuild-dialog')).toBeNull();
    await press('create');
    expect((get('rebuild-confirm') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByText('旧明细4')).toBeNull();
    expect(client.rebuildRawSource).not.toHaveBeenCalled();
  });
});

describe('R03 工作表、合并与工作簿重选', () => {
  const by = (x: string) => screen.getByTestId('raw-source-' + x);
  async function enter(mode = 'excel_per_sheet') {
    client.scanRawSource.mockResolvedValue(excelScan);
    client.createRawSource.mockResolvedValue({
      source: source(),
      tables: [table('t1')],
      skipped: [],
    });
    const p = props();
    render(<RawSourceWizard {...p} />);
    await scanPath(excelScan.sourcePath);
    fireEvent.click(by('mode-' + mode));
    fireEvent.click(by('next'));
    return p;
  }
  async function save() {
    await act(async () => {
      fireEvent.click(by('create'));
    });
    expect(client.createRawSource).toHaveBeenCalledTimes(1);
    return client.createRawSource.mock.calls[0][0];
  }
  it('单选切换，名称跟随所选表，手动表头不带入下一张', async () => {
    await enter('excel_single');
    fireEvent.change(by('table-name'), { target: { value: ' One ' } });
    await selectHeaderRow(0, 2);
    fireEvent.keyDown(
      screen.getAllByRole('combobox').find((x) => x.textContent?.includes('1月'))!,
      { key: 'Enter' }
    );
    fireEvent.click(await screen.findByRole('option', { name: '2月' }));
    fireEvent.change(by('table-name'), { target: { value: ' Two ' } });
    const cfg = await save();
    expect(cfg.members).toEqual([{ key: '2月', name: 'Two', headerRow: undefined }]);
    expect(cfg.buildMode).toBe('excel_single');
  });
  it('分表全选/全不选、逐表命名、关闭自动收录，确认只提交两项', async () => {
    await enter();
    fireEvent.click(by('sheet-all'));
    expect((by('create') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(by('sheet-all'));
    fireEvent.click(by('sheet-说明'));
    fireEvent.click(screen.getByLabelText('Import new sheets automatically'));
    const input = by('sheet-1月').closest('tr')!.querySelector('input:not([type=checkbox])')!;
    fireEvent.change(input, { target: { value: 'Jan' } });
    await selectHeaderRow(1, 3);
    const cfg = await save();
    expect(cfg).toMatchObject({
      buildMode: 'excel_per_sheet',
      autoInclude: false,
      sheets: ['1月', '2月'],
      members: [
        { key: '1月', name: 'Jan' },
        { key: '2月', headerRow: 3 },
      ],
    });
  });
  it('合并只提交已选工作表与去空白后的合并名', async () => {
    await enter();
    fireEvent.click(by('sheet-说明'));
    fireEvent.click(by('merge-sheets'));
    fireEvent.change(by('merged-name'), { target: { value: '  H1  ' } });
    const cfg = await save();
    expect(cfg).toMatchObject({
      tableName: 'H1',
      sheets: ['1月', '2月'],
      buildMode: 'excel_merge_sheets',
    });
    expect(cfg.members).toBeUndefined();
  });
  it('更换文件再退出不保存', async () => {
    const p = await enter();
    fireEvent.click(by('change-file'));
    expect(by('path-input')).toBeTruthy();
    fireEvent.click(screen.getByText('Back'));
    expect(p.onBack).toHaveBeenCalledTimes(1);
    expect(client.createRawSource).not.toHaveBeenCalled();
  });
  it('每文件一表按范围和手选工作表、排除第二个文件、关闭自动收录', async () => {
    const folder = {
      kind: 'folder',
      name: 'Shop',
      sourcePath: '/d/Shop',
      sheets: [],
      files: ['a.xlsx', 'b.xlsx'].map((relativePath) => ({
        path: '/d/Shop/' + relativePath,
        relativePath,
        kind: 'excel',
        status: 'ready',
        sheetNames: ['cover', 'rows'],
        usedSheet: 'cover',
        rowCount: 2,
        columns: ['id'],
      })),
    };
    client.scanRawSource.mockResolvedValue(folder);
    client.createRawSource.mockResolvedValue({
      source: source(),
      tables: [table('t1')],
      skipped: [],
    });
    render(<RawSourceWizard {...props()} />);
    await scanPath(folder.sourcePath);
    fireEvent.click(by('mode-folder_per_file'));
    fireEvent.click(by('next'));
    async function option(id: string, name: string) {
      fireEvent.keyDown(by(id), { key: 'Enter' });
      const opt = await screen.findByRole('option', { name });
      await act(async () => {
        fireEvent.click(opt);
      });
    }
    await option('file-range', '*.xlsx, *.xls');
    await option('override-a.xlsx', 'rows');
    fireEvent.click(screen.getByLabelText('Include new files automatically'));
    const [a, b] = by('folder-per-file').querySelectorAll('tbody tr');
    fireEvent.click(b.querySelector('input[type=checkbox]')!);
    fireEvent.change(a.querySelector('input:not([type=checkbox])')!, {
      target: { value: ' Branch ' },
    });
    const cfg = await save();
    expect(cfg).toMatchObject({
      buildMode: 'folder_per_file',
      fileRange: 'excel',
      autoInclude: false,
      excludedFiles: ['b.xlsx'],
      fileSheetOverrides: { 'a.xlsx': 'rows' },
      members: [{ key: 'a.xlsx', name: 'Branch', sheetName: 'rows' }],
    });
  });
});
it('A01 mode Change 以及 footer Back 都回源路径，不建表', async () => {
  client.scanRawSource.mockResolvedValue(excelScan);
  const p = props();
  render(<RawSourceWizard {...p} />);
  await scanPath(excelScan.sourcePath);
  fireEvent.click(screen.getByRole('button', { name: 'Change' }));
  expect(screen.getByTestId('raw-source-path-input')).toBeTruthy();
  await scanPath(excelScan.sourcePath);
  fireEvent.click(screen.getByTestId('raw-source-next').previousElementSibling!);
  expect(screen.getByTestId('raw-source-path-input')).toBeTruthy();
  expect(p.onBack).not.toHaveBeenCalled();
  expect(client.createRawSource).not.toHaveBeenCalled();
});
it('A02 一个工作簿全选文字按钮恢复可用 Sheet，配置回退不保存，状态栏不虚构切换', async () => {
  client.scanRawSource.mockResolvedValue(excelScan);
  const p = props();
  render(<RawSourceWizard {...p} />);
  await scanPath(excelScan.sourcePath);
  fireEvent.click(screen.getByTestId('raw-source-mode-excel_per_sheet'));
  fireEvent.click(screen.getByTestId('raw-source-next'));
  fireEvent.click(screen.getByTestId('raw-source-sheet-all'));
  const create = screen.getByTestId('raw-source-create') as HTMLButtonElement;
  expect(create.disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: /^select all$/i }));
  expect(create.disabled).toBe(false);
  for (const n of excelScan.sheets)
    expect((screen.getByTestId('raw-source-sheet-' + n.name) as HTMLInputElement).checked).toBe(
      true
    );
  const tabs = screen.getAllByRole('tab');
  expect(
    tabs.map((x) => [(x as HTMLButtonElement).disabled, x.getAttribute('aria-selected')])
  ).toEqual([
    [false, 'true'],
    [true, 'false'],
    [true, 'false'],
  ]);
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(screen.getByTestId('raw-source-next')).toBeTruthy();
  expect(client.createRawSource).not.toHaveBeenCalled();
});
it('A03 Excel 单表字段推断页取消只返回宿主', async () => {
  client.scanRawSource.mockResolvedValue({ ...excelScan, sheets: [sheet('业务', ['门店编码'])] });
  const p = props();
  render(<RawSourceWizard {...p} />);
  await scanPath(excelScan.sourcePath);
  await waitFor(() =>
    expect(screen.getByTestId('field-inference').querySelector('td[title="001"]')).toBeTruthy()
  );
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(p.onBack).toHaveBeenCalledTimes(1);
  expect(client.createRawSource).not.toHaveBeenCalled();
});
