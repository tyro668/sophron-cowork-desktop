// @vitest-environment happy-dom
import { render, fireEvent, screen, act, cleanup, waitFor, within } from '@testing-library/react';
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
  const previous = (window as { electronAPI?: unknown }).electronAPI;
  const sheets = ['March', 'April'].map((name) => ({
    name,
    rowCount: 1,
    columnCount: 2,
    columns: ['ticket', 'amount'],
    empty: false,
  }));
  const scan = vi.fn().mockRejectedValueOnce(Error('input-unavailable')).mockResolvedValue({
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

it.each(['denied', 'failed', 'pending'] as const)(
  'N503 返回列表再开同一草稿仍拦截 %s，显式重试后才提交',
  async (mode) => {
    const previous = (window as { electronAPI?: unknown }).electronAPI;
    const version = {
      id: 'v-1',
      artifactId: 'notes',
      version: 1,
      status: 'draft',
      rulePrompt: '汇总门店',
      files: [{ path: 'main.py', content: 'pass' }],
      createdAt: 1,
    };
    const rawTable = {
      id: 'monthly',
      name: '门店月报',
      sourcePath: '/qa/complex.xlsx',
      sourceKind: 'excel',
      inputConfig: {
        sourceKind: 'excel',
        sheetNames: [],
        headerMode: 'auto',
        headerRow: 1,
        dataProcessing: {
          strategy: 'customize',
          artifactId: 'notes',
          artifactVersionId: 'v-1',
          rulePrompt: version.rulePrompt,
          artifactVersionStatus: 'draft',
        },
      },
      columnCount: 1,
      rowCount: 2,
      createdAt: 1,
      updatedAt: 1,
      relatedPipelineNames: [],
    };
    const ok = {
      preview: {
        rows: [{ ticket: '0001' }, { ticket: '0002' }],
        columns: ['ticket'],
        totalRows: 2,
        fileCount: 1,
        limit: 50,
        offset: 0,
      },
    };
    let finish!: (v: typeof ok) => void;
    const preview = vi.fn().mockResolvedValue(ok);
    if (mode === 'pending')
      preview.mockImplementationOnce(
        () =>
          new Promise((r) => {
            finish = r;
          })
      );
    else
      preview.mockRejectedValueOnce(
        Error(mode === 'denied' ? '[SANDBOX_DENIED] refused' : 'invalid decimal')
      );
    const publish = vi
      .fn()
      .mockResolvedValue({
        artifact: { id: 'notes' },
        version: { ...version, status: 'published' },
      });
    const update = vi.fn().mockResolvedValue({ rawTable });
    const data = new Proxy<Record<string, unknown>>(
      {
        getDashboard: async () => ({
          ...EMPTY_DASHBOARD,
          rawTables: [rawTable],
          totalRawTables: 1,
        }),
        getAppConfig: async () => ({}),
        getRawTable: async () => rawTable,
        listRawSources: async () => [],
        listRawTableNormalizerVersions: async () => ({ versions: [version] }),
        previewRawTableNormalizerVersion: preview,
        publishRawTableNormalizerVersion: publish,
        updateRawTable: update,
      },
      { get: (t, k) => t[String(k)] ?? (async () => []), has: () => true }
    );
    (window as { electronAPI?: unknown }).electronAPI = {
      skills: { getAll: async () => [] },
      data,
      automation: { list: async () => [], scripts: { list: async () => [] } },
    };
    const click = async (e: HTMLElement) =>
      act(async () => {
        fireEvent.click(e);
      });
    const btn = (id: string) => screen.getByTestId(id) as HTMLButtonElement;
    const close = () => click(within(screen.getByRole('dialog')).getByLabelText('关闭'));
    try {
      await i18n.changeLanguage('zh');
      await act(async () => {
        render(
          <ConfirmDialogProvider>
            <DataViewPage />
          </ConfirmDialogProvider>
        );
      });
      await click((await screen.findAllByText('门店月报')).find((e) => e.closest('tr'))!);
      await click(await screen.findByRole('button', { name: '配置' }));
      await click(await screen.findByTestId('raw-customize-preview-result'));
      if (mode === 'denied') await screen.findByTestId('raw-preview-denied');
      else await close();
      expect(btn('raw-customize-publish').disabled).toBe(true);
      await click(screen.getByRole('button', { name: '返回' }));
      await click(await screen.findByRole('button', { name: '编辑' }));
      await screen.findByTestId('raw-customize-preview-result');
      if (mode === 'pending') await act(async () => finish(ok));
      expect.soft(btn('raw-customize-publish').disabled).toBe(true);
      if (mode === 'denied') expect.soft(screen.queryByTestId('raw-preview-denied')).not.toBeNull();
      await click(btn('raw-customize-versions'));
      await screen.findByTestId('normalizer-version-publish');
      expect.soft(btn('normalizer-version-publish').disabled).toBe(true);
      await close();
      expect(preview).toHaveBeenCalledOnce();
      expect(publish).not.toHaveBeenCalled();
      expect(update).not.toHaveBeenCalled();
      await click(btn('raw-customize-preview-result'));
      await click(await screen.findByTestId('raw-preview-publish'));
      await waitFor(() => expect(update).toHaveBeenCalledOnce());
      expect(preview).toHaveBeenCalledTimes(2);
      expect(publish.mock.calls).toEqual([[{ versionId: 'v-1' }]]);
      expect(update.mock.calls[0][0].config.dataProcessing).toMatchObject({
        artifactVersionId: 'v-1',
        artifactVersionStatus: 'published',
      });
    } finally {
      cleanup();
      (window as { electronAPI?: unknown }).electronAPI = previous;
    }
  }
);
