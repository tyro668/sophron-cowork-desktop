// @vitest-environment happy-dom
import { render, fireEvent, screen, act, cleanup } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from './i18n-test';
import { EMPTY_DASHBOARD } from '../../src/renderer/features/data/model/types';
import { ConfirmDialogProvider } from '../../src/renderer/components/ConfirmDialog';
import { DataViewPage } from '../../src/renderer/features/data/pages/DataViewPage';

function setupBridge() {
  const passthrough = (name: string) =>
    vi.fn(async () => {
      if (name === 'getDashboard') return EMPTY_DASHBOARD;
      if (name === 'getAppConfig') return {};
      return [];
    });
  const data = new Proxy(
    {},
    {
      get: (_target, prop: string) => passthrough(prop),
      has: () => true,
    }
  );
  (window as { electronAPI?: unknown }).electronAPI = { data };
}

describe('DataViewPage', () => {
  beforeEach(async () => {
    setupBridge();
    await i18n.changeLanguage('zh');
  });

  it('renders the workspace without crashing', async () => {
    const { container } = render(
      <ConfirmDialogProvider>
        <DataViewPage />
      </ConfirmDialogProvider>
    );
    await vi.waitFor(() => expect(container.textContent).toContain('数据加工'));
    expect(container.textContent).toContain('原始表');
  });
});

it('N502 数据主页→原始表→新建→路径扫描失败后更正，仅选工作表不提交', async () => {
  const previous = window.electronAPI;
  const sheets = ['March', 'April'].map((name) => ({
    name,
    rowCount: 1,
    columnCount: 2,
    columns: ['ticket', 'amount'],
    empty: false,
  }));
  const scan = vi
    .fn()
    .mockRejectedValueOnce(Error('input-unavailable'))
    .mockResolvedValue({
      sourcePath: '/qa/month.xlsx',
      name: 'month.xlsx',
      kind: 'excel',
      sheets,
      files: [],
      sizeBytes: 3120,
      merge: null,
    });
  const create = vi.fn();
  const data = new Proxy(
    {},
    {
      get: (_, p) =>
        p === 'getDashboard'
          ? async () => EMPTY_DASHBOARD
          : p === 'getAppConfig'
            ? async () => ({})
            : p === 'createRawSource'
              ? create
              : p === 'scanRawSource'
                ? scan
                : async () => [],
      has: () => true,
    }
  );
  (window as { electronAPI?: unknown }).electronAPI = { data };
  try {
    await i18n.changeLanguage('zh');
    await act(async () => {
      render(
        <ConfirmDialogProvider>
          <DataViewPage />
        </ConfirmDialogProvider>
      );
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('tab', { name: '原始表' }));
    });
    fireEvent.click(await screen.findByTestId('raw-table-add-button'));
    const run = async (value: string) => {
      const box = await screen.findByTestId('raw-source-path-input');
      fireEvent.change(box, { target: { value } });
      await act(async () => {
        fireEvent.keyDown(box, { key: 'Enter' });
      });
    };
    await run('/qa/missing.xlsx');
    expect(screen.getByTestId('raw-source-error').textContent).toContain('input-unavailable');
    expect(create).not.toHaveBeenCalled();
    await run('/qa/month.xlsx');
    expect(screen.queryByTestId('raw-source-error')).toBeNull();
    expect(scan).toHaveBeenCalledTimes(2);
    expect(scan.mock.calls[1][0]).toMatchObject({ sourcePath: '/qa/month.xlsx' });
    fireEvent.click(screen.getByTestId('raw-source-mode-excel_per_sheet'));
    await act(async () => {
      fireEvent.click(screen.getByTestId('raw-source-next'));
    });
    const config = screen.getByTestId('raw-source-config');
    expect(config.textContent).toContain('March');
    expect(config.textContent).toContain('April');
    expect(create).not.toHaveBeenCalled();
  } finally {
    cleanup();
    (window as { electronAPI?: unknown }).electronAPI = previous;
  }
});
