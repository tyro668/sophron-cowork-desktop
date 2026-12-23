// @vitest-environment happy-dom
/**
 * Input-table workbench draft persistence: a customize draft must survive a
 * failed save. The parent hook reloads rawTables on update errors, which used
 * to feed a new-but-identical inputConfig object into the workbench and reset
 * local state back to the auto strategy — losing the unpublished draft.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import './i18n-test';
import { ConfirmDialogProvider } from '../../src/renderer/components/ConfirmDialog';
import { RawTableEditorWorkbench } from '../../src/renderer/components/data-view/raw-table-editor-workbench';
import type {
  DataRawTable,
  DataRawTableConfig,
  DataRawTableNormalizerArtifactVersion,
} from '../../src/renderer/types';

const AUTO_CONFIG: DataRawTableConfig = {
  sourceKind: 'excel',
  sheetName: 'Sheet1',
  sheetNames: ['Sheet1'],
  headerMode: 'auto',
  headerRow: 1,
  dataProcessing: { strategy: 'auto' },
};

const DRAFT_VERSION: DataRawTableNormalizerArtifactVersion = {
  id: 'ver_1',
  artifactId: 'art_1',
  version: 1,
  status: 'draft',
  source: 'rule',
  commit: 'c1',
  tree: { 'main.py': 'b1' },
  files: [{ path: 'main.py', content: 'print(1)\n' }],
  fileTreeHash: 'hash_1',
  rulePrompt: 'keep paid rows',
  entrypoint: { command: ['python', 'main.py'] },
  runtime: { language: 'python', environment: 'system' },
  dependencies: [],
  createdAt: 1,
  updatedAt: 1,
};

const CUSTOMIZE_DRAFT_PROCESSING: DataRawTableConfig['dataProcessing'] = {
  strategy: 'customize',
  rulePrompt: 'keep paid rows',
  artifactId: 'art_1',
  artifactVersionId: 'ver_1',
  artifactVersionStatus: 'draft',
  fileTreeHash: 'hash_1',
  runtime: { language: 'python', environment: 'system' },
  entrypoint: { command: ['python', 'main.py'] },
};

function makeRawTable(inputConfig: DataRawTableConfig): DataRawTable {
  return {
    id: 'ds_1',
    name: 'Orders',
    groupId: null,
    sourcePath: '/tmp/orders.xlsx',
    sourceKind: 'excel',
    inputConfig,
    fileCount: 1,
    relatedPipelineNames: [],
    tableName: 'in_orders',
    rowCount: 10,
    columnCount: 3,
    createdAt: 1,
    updatedAt: 1,
  };
}

function renderWorkbench(options: {
  rawTable: DataRawTable;
  onUpdateRawTableConfig?: ReturnType<typeof vi.fn>;
  versions?: DataRawTableNormalizerArtifactVersion[];
  publish?: ReturnType<typeof vi.fn>;
  preview?: ReturnType<typeof vi.fn>;
  generate?: ReturnType<typeof vi.fn>;
}) {
  const listRawTableNormalizerVersions = vi.fn(async () => ({
    versions: options.versions ?? [],
  }));
  (window as { electronAPI?: unknown }).electronAPI = {
    data: {
      previewRawTable: vi.fn(),
      generateRawTableNormalizerDraft: options.generate,
      listRawTableNormalizerVersions,
      publishRawTableNormalizerVersion:
        options.publish ?? vi.fn(async () => ({ artifact: {}, version: {} })),
      deleteRawTableNormalizerVersion: vi.fn(async () => undefined),
      previewRawTableNormalizerVersion:
        options.preview ??
        vi.fn(async () => {
          throw new Error('no preview');
        }),
      onRawTableNormalizerDraftProgress: vi.fn(() => () => undefined),
    },
    skills: { getAll: async () => [] },
    automation: { list: async () => [] },
  };
  const workbench = (rawTable: DataRawTable, onUpdateRawTableConfig?: unknown) => (
    <ConfirmDialogProvider>
      <RawTableEditorWorkbench
        rawTable={rawTable}
        isBusy={false}
        onBack={vi.fn()}
        onRenameRawTable={vi.fn()}
        onChooseRawTableSource={vi.fn()}
        onUpdateRawTableConfig={(onUpdateRawTableConfig ?? options.onUpdateRawTableConfig) as never}
        onSyncCloudSource={vi.fn()}
      />
    </ConfirmDialogProvider>
  );
  return { render: () => render(workbench(options.rawTable)), workbench };
}

function findStrategySelect(): HTMLElement {
  const trigger = screen
    .getAllByRole('combobox')
    .find((el) => el.textContent === 'Auto' || el.textContent === 'Custom');
  if (!trigger) throw new Error('strategy select not found');
  return trigger;
}

async function chooseStrategy(label: 'Auto' | 'Custom') {
  fireEvent.keyDown(findStrategySelect(), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('option', { name: label }));
  await waitFor(() => expect(findStrategySelect().textContent).toBe(label));
}

function promptTextarea(): HTMLTextAreaElement {
  const textarea = document.querySelector('textarea');
  if (!textarea) throw new Error('rule prompt textarea not found');
  return textarea;
}

describe('RawTableEditorWorkbench custom draft persistence', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps in-progress custom edits when a refetched config is equal by content', async () => {
    const rawTable = makeRawTable(AUTO_CONFIG);
    const { render, workbench } = renderWorkbench({ rawTable });
    const { rerender } = render();

    await chooseStrategy('Custom');
    fireEvent.change(promptTextarea(), { target: { value: 'keep only paid rows' } });
    expect(promptTextarea().value).toBe('keep only paid rows');

    // The failed-save path reloads rawTables — a fresh object with identical
    // persisted content must not reset the editor.
    rerender(
      workbench({
        ...rawTable,
        inputConfig: JSON.parse(JSON.stringify(rawTable.inputConfig)),
      })
    );

    expect(findStrategySelect().textContent).toBe('Custom');
    expect(promptTextarea().value).toBe('keep only paid rows');
  });

  it('restores the custom config after toggling back to Auto and back', async () => {
    renderWorkbench({ rawTable: makeRawTable(AUTO_CONFIG) }).render();

    await chooseStrategy('Custom');
    fireEvent.change(promptTextarea(), { target: { value: 'dedupe by id' } });

    await chooseStrategy('Auto');
    expect(document.querySelector('textarea')).toBeNull();

    await chooseStrategy('Custom');
    expect(promptTextarea().value).toBe('dedupe by id');
  });

  it('saving an unconfirmed draft publishes it and applies it to the table', async () => {
    const publish = vi.fn(async () => ({
      artifact: {
        id: 'art_1',
        name: 'Orders normalizer',
        sourceKind: 'excel',
        primaryLanguage: 'python',
        activeVersionId: 'ver_1',
        createdAt: 1,
        updatedAt: 1,
      },
      version: { ...DRAFT_VERSION, status: 'published', publishedAt: 2 },
    }));
    const onUpdateRawTableConfig = vi.fn();
    const rawTable = makeRawTable({
      ...AUTO_CONFIG,
      dataProcessing: CUSTOMIZE_DRAFT_PROCESSING,
    });
    renderWorkbench({
      rawTable,
      onUpdateRawTableConfig,
      versions: [DRAFT_VERSION],
      publish,
    }).render();

    // A persisted artifact lands on the review step — go back to step 1 to
    // edit the rule prompt.
    fireEvent.click(screen.getByRole('button', { name: /Describe rules/ }));

    // Make the config dirty so Save is enabled.
    fireEvent.change(promptTextarea(), {
      target: { value: 'keep paid rows, drop test data' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    // 保存 on an unconfirmed draft = 确认使用: publish it, then apply it to the table.
    await waitFor(() => expect(publish).toHaveBeenCalledWith({ versionId: 'ver_1' }));
    await waitFor(() => expect(onUpdateRawTableConfig).toHaveBeenCalledTimes(1));
    expect(findStrategySelect().textContent).toBe('Custom');
    const savedConfig = onUpdateRawTableConfig.mock.calls[0][1] as DataRawTableConfig;
    expect(savedConfig.dataProcessing).toMatchObject({
      strategy: 'customize',
      artifactVersionStatus: 'published',
      artifactVersionId: 'ver_1',
      rulePrompt: 'keep paid rows, drop test data',
    });
  });

  it('确认结果 opens on the output table and 确认使用 publishes and applies it', async () => {
    const publish = vi.fn(async () => ({
      artifact: { id: 'art_1' },
      version: { ...DRAFT_VERSION, status: 'published', publishedAt: 2 },
    }));
    const preview = vi.fn(async () => ({
      preview: {
        columns: ['门店', '销售额'],
        columnTypes: [],
        rows: [
          { 门店: 'A', 销售额: '10' },
          { 门店: 'B', 销售额: '20' },
        ],
        fileCount: 1,
        limit: 50,
        offset: 0,
        totalRows: 2,
      },
    }));
    const onUpdateRawTableConfig = vi.fn(async () => true);
    renderWorkbench({
      rawTable: makeRawTable({ ...AUTO_CONFIG, dataProcessing: CUSTOMIZE_DRAFT_PROCESSING }),
      onUpdateRawTableConfig,
      versions: [DRAFT_VERSION],
      publish,
      preview,
    }).render();
    // Config tab renders the code pane directly instead of embedding a duplicate data grid.
    expect(await screen.findByTestId('raw-customize-review')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    // Unconfirmed draft exposes a button to inspect execution output in a temporary preview dialog.
    fireEvent.click(screen.getByTestId('raw-customize-preview-result'));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect((await screen.findByTestId('raw-result-explain')).textContent).toContain(
      '2 rows × 2 columns'
    );
    expect(screen.getByTestId('raw-result-wrong')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Close|关闭/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    // Before confirmation, stepping back to rules is still allowed.
    expect(screen.getByTestId('raw-customize-back')).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: /Describe rules/ }) as HTMLButtonElement).disabled
    ).toBe(false);

    fireEvent.click(screen.getByTestId('raw-customize-publish'));
    await waitFor(() => expect(publish).toHaveBeenCalledWith({ versionId: 'ver_1' }));
    await waitFor(() => expect(onUpdateRawTableConfig).toHaveBeenCalledTimes(1));

    // Once confirmed, returning to earlier steps is locked and the draft-only preview button hides
    // because the published data is shown in the 数据 tab.
    expect(screen.queryByTestId('raw-customize-back')).toBeNull();
    expect(screen.queryByTestId('raw-customize-preview-result')).toBeNull();
    expect(
      (screen.getByRole('button', { name: /Describe rules/ }) as HTMLButtonElement).disabled
    ).toBe(true);
    expect((screen.getByRole('button', { name: /Generate/ }) as HTMLButtonElement).disabled).toBe(
      true
    );

    // Confirmed versions expose an explicit Regenerate entry to edit rules for a new draft.
    fireEvent.click(screen.getByTestId('raw-customize-reedit'));
    expect(promptTextarea().value).toBe('keep paid rows');
    // Still possible to jump back to the active confirmed result before generating.
    expect(
      (screen.getByRole('button', { name: /Confirm result/ }) as HTMLButtonElement).disabled
    ).toBe(false);
  });
});

describe('custom normalizer preview consent', () => {
  const denied = new Error(
    "Error invoking remote method 'data.previewRawTableNormalizerVersion': DataCommandError: [SANDBOX_DENIED] refused"
  );
  const draft = { artifact: { id: 'art_1' }, version: DRAFT_VERSION, summary: { hash: 'abc' } };
  it('retains rules and files, disables applying the untested draft, and retries only on a click without regenerating', async () => {
    const generate = vi.fn().mockResolvedValue({ ...draft, previewDenied: true });
    const publish = vi.fn();
    const preview = vi
      .fn()
      .mockRejectedValueOnce(denied)
      .mockResolvedValueOnce({
        preview: {
          columns: ['id'],
          rows: [{ id: '0001' }],
          limit: 50,
          offset: 0,
          totalRows: 1,
          fileCount: 1,
        },
      });
    renderWorkbench({
      rawTable: makeRawTable(AUTO_CONFIG),
      generate,
      preview,
      publish,
      versions: [DRAFT_VERSION],
      onUpdateRawTableConfig: vi.fn(),
    }).render();
    await chooseStrategy('Custom');
    fireEvent.change(promptTextarea(), { target: { value: DRAFT_VERSION.rulePrompt } });
    fireEvent.click(screen.getByTestId('raw-customize-generate'));
    expect(await screen.findByTestId('raw-customize-review')).toBeTruthy();
    expect(screen.getByTestId('raw-preview-denied').textContent).toContain('sandbox');
    expect(preview).not.toHaveBeenCalled();
    expect((screen.getByTestId('raw-editor-save') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId('raw-customize-publish') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByTestId('raw-customize-versions'));
    const blocked = (await screen.findByTestId('normalizer-version-publish')) as HTMLButtonElement;
    expect(blocked.disabled).toBe(true);
    fireEvent.click(blocked);
    expect(publish).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.click(screen.getByTestId('raw-customize-back'));
    expect(promptTextarea().value).toBe(DRAFT_VERSION.rulePrompt);
    fireEvent.click(screen.getByRole('button', { name: /Confirm result/ }));
    fireEvent.click(screen.getByTestId('raw-customize-preview-result'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(preview).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('fix-error-panel')).toBeNull();
    expect(screen.getByTestId('raw-preview-denied')).toBeTruthy();
    fireEvent.click(screen.getByTestId('raw-customize-preview-result'));
    expect(await screen.findByTestId('raw-result-explain')).toBeTruthy();
    expect(screen.queryByTestId('raw-preview-denied')).toBeNull();
    expect((screen.getByTestId('raw-customize-publish') as HTMLButtonElement).disabled).toBe(false);
    expect(preview.mock.calls.map(([call]) => call.versionId)).toEqual(['ver_1', 'ver_1']);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(publish).not.toHaveBeenCalled();
  });

  it.each(['agent', 'verification'] as const)(
    'ends a multi-round repair when denied during %s',
    async (when) => {
      const fixed = { ...DRAFT_VERSION, id: 'ver_2', version: 2 };
      const generate = vi.fn();
      if (when === 'agent') generate.mockRejectedValue(denied);
      else generate.mockResolvedValue({ ...draft, version: fixed, changedFiles: ['main.py'] });
      const preview = vi.fn().mockRejectedValueOnce(new Error('bad row')).mockRejectedValue(denied);
      renderWorkbench({
        rawTable: makeRawTable({ ...AUTO_CONFIG, dataProcessing: CUSTOMIZE_DRAFT_PROCESSING }),
        generate,
        preview,
        versions: [DRAFT_VERSION, fixed],
      }).render();
      fireEvent.click(await screen.findByTestId('raw-customize-preview-result'));
      await screen.findByTestId('fix-error-panel');
      const options = screen
        .getAllByRole('combobox')
        .find((el) => el.closest('[data-testid="fix-error-panel"]'))!;
      fireEvent.keyDown(options, { key: 'Enter' });
      fireEvent.click(await screen.findByRole('option', { name: /5 rounds/ }));
      fireEvent.click(screen.getByTestId('fix-error-fix'));
      expect(await screen.findByTestId('raw-preview-denied')).toBeTruthy();
      expect(screen.getByTestId('raw-customize-review')).toBeTruthy();
      expect(generate).toHaveBeenCalledTimes(1);
      expect(generate.mock.calls[0][0].fix.maxRounds).toBe(5);
      expect(preview).toHaveBeenCalledTimes(when === 'agent' ? 1 : 2);
      fireEvent.click(screen.getByTestId('raw-customize-preview-result'));
      await waitFor(() =>
        expect(preview.mock.calls.at(-1)?.[0].versionId).toBe(when === 'agent' ? 'ver_1' : 'ver_2')
      );
      expect(generate).toHaveBeenCalledTimes(1);
    }
  );
});
