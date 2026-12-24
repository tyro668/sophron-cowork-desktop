// @vitest-environment happy-dom
import { render, fireEvent, screen, act, cleanup, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import i18n from './i18n-test';
import { EMPTY_DASHBOARD } from '../../src/renderer/features/data/model/types';
import { ConfirmDialogProvider } from '../../src/renderer/components/ConfirmDialog';
import { DataViewPage } from '../../src/renderer/features/data/pages/DataViewPage';

it.each(['denied', 'failed', 'pending'] as const)(
  'W01 整页重开持续拦截 %s，历史及主操作仅在手动成功后恢复',
  async (mode) => {
    localStorage.clear();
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
    const v2 = { ...version, id: 'v-2', version: 2, rulePrompt: '第二版' };
    let showSecond = false;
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
    const publish = vi.fn().mockResolvedValue({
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
        listRawTableNormalizerVersions: async () => ({
          versions: showSecond ? [version, v2] : [version],
        }),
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

      cleanup();
      await act(async () => {
        render(
          <ConfirmDialogProvider>
            <DataViewPage />
          </ConfirmDialogProvider>
        );
      });
      await click((await screen.findAllByText('门店月报')).find((e) => e.closest('tr'))!);
      await click(await screen.findByRole('button', { name: '配置' }));
      await screen.findByTestId('raw-customize-preview-result');

      await act(async () => {});
      const mainDisabled = btn('raw-customize-publish').disabled;
      expect(
        screen.getByTestId(mode === 'denied' ? 'raw-preview-denied' : 'raw-preview-blocked')
          .textContent
      ).toMatch(/重试|重新验证/);
      await click(btn('raw-customize-versions'));
      await screen.findByTestId('normalizer-version-publish');
      const historyDisabled = btn('normalizer-version-publish').disabled;
      expect(preview).toHaveBeenCalledOnce();
      expect(publish).not.toHaveBeenCalled();
      expect(update).not.toHaveBeenCalled();
      expect.soft(mainDisabled).toBe(true);
      expect.soft(historyDisabled).toBe(true);
      await close();
      await click(btn('raw-customize-preview-result'));
      await close();
      await waitFor(() => expect(btn('raw-customize-publish').disabled).toBe(false));
      expect(preview).toHaveBeenCalledTimes(2);
      await click(btn('raw-customize-versions'));
      expect(
        ((await screen.findByTestId('normalizer-version-publish')) as HTMLButtonElement).disabled
      ).toBe(false);
      expect(publish).not.toHaveBeenCalled();
      expect(update).not.toHaveBeenCalled();
      const reopen = async () => {
        cleanup();
        await act(async () => {
          render(
            <ConfirmDialogProvider>
              <DataViewPage />
            </ConfirmDialogProvider>
          );
        });
        await click((await screen.findAllByText('门店月报')).find((e) => e.closest('tr'))!);
        await click(await screen.findByRole('button', { name: '配置' }));
        await screen.findByTestId('raw-customize-preview-result');
      };
      await reopen();
      await waitFor(() => expect(btn('raw-customize-publish').disabled).toBe(false));
      // Same saved revision, modified source layout: do not reuse a successful preview.
      rawTable.inputConfig.headerRow = 2;
      await reopen();
      expect(btn('raw-customize-publish').disabled).toBe(true);
      expect(screen.getByTestId('raw-preview-blocked').textContent).toContain('重新验证');
      rawTable.id = 'monthly-west';
      await reopen();
      await waitFor(() => expect(btn('raw-customize-publish').disabled).toBe(false));
      rawTable.id = 'monthly';
      showSecond = true;
      await reopen();
      await click(btn('raw-customize-versions'));
      const versions = await screen.findAllByTestId('normalizer-version-row');
      expect(versions).toHaveLength(2);
      const row = (which: string) =>
        versions.find((el) => within(el).getByTestId('version-open').textContent?.includes(which))!;
      const disabled = (n: string) =>
        (within(row(n)).getByTestId('normalizer-version-publish') as HTMLButtonElement).disabled;
      expect(disabled('1')).toBe(true);
      expect(disabled('2')).toBe(false);
      await click(within(row('2')).getByTestId('version-open'));
      await waitFor(() => expect(btn('raw-customize-publish').disabled).toBe(false));
      await click(btn('raw-customize-versions'));
      const back = (await screen.findAllByTestId('version-open')).find((el) =>
        el.textContent?.includes('1')
      )!;
      await click(back);
      expect(btn('raw-customize-publish').disabled).toBe(true);
      expect(preview).toHaveBeenCalledTimes(2);
      expect(publish).not.toHaveBeenCalled();
      expect(update).not.toHaveBeenCalled();
    } finally {
      localStorage.clear();
      cleanup();
      (window as { electronAPI?: unknown }).electronAPI = previous;
    }
  }
);
