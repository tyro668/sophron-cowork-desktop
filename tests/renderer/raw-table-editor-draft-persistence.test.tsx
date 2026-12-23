// @vitest-environment happy-dom
import { useAppStore } from '../../src/renderer/store';
/**
 * Input-table workbench draft persistence: a customize draft must survive a
 * failed save. The parent hook reloads rawTables on update errors, which used
 * to feed a new-but-identical inputConfig object into the workbench and reset
 * local state back to the auto strategy — losing the unpublished draft.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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

function localWorkbench(busy = false, withSource = false) {
  const source = vi.fn(),
    stored = vi.fn(),
    choose = vi.fn(),
    back = vi.fn(),
    rename = vi.fn(),
    update = vi.fn(),
    refresh = vi.fn();
  const raw = { ...makeRawTable(AUTO_CONFIG), sourceId: withSource ? 'file1' : undefined };
  Object.assign(window, {
    electronAPI: {
      data: { previewRawTableSource: source, previewRawTable: stored },
      skills: { getAll: async () => [] },
      automation: { list: async () => [] },
    },
  });
  function editor(table: DataRawTable) {
    return (
      <ConfirmDialogProvider>
        <RawTableEditorWorkbench
          rawTable={table}
          isBusy={busy}
          onBack={back}
          onRenameRawTable={rename}
          onUpdateRawTableConfig={update}
          onChooseRawTableSource={choose}
          onRefreshSource={refresh}
          onSyncCloudSource={vi.fn()}
        />
      </ConfirmDialogProvider>
    );
  }
  const view = render(editor(raw));
  return {
    raw,
    source,
    stored,
    choose,
    back,
    rename,
    update,
    refresh,
    switchTo: (table: DataRawTable) => view.rerender(editor(table)),
  };
}
const wbClick = (el: Element) => fireEvent.click(el);
const rawName = () => {
  wbClick(screen.getByTitle('Edit'));
  return screen.getByDisplayValue('Orders');
};
const verifyRows = async (count: number) =>
  waitFor(() =>
    expect(screen.getByTestId('grid-pager').querySelector('span')?.textContent).toContain(
      String(count)
    )
  );
const dataTab = () => wbClick(screen.getByRole('tab', { name: 'Data' }));
const previewFile = () => wbClick(screen.getByRole('button', { name: 'Preview' }));
const saveFile = () => screen.getByTestId('raw-editor-save') as HTMLButtonElement;
const sample = (name: string, rows = 1) => ({
  columns: [name],
  rows: [{ [name]: '001' }],
  columnTypes: [],
  totalRows: rows,
  fileCount: 1,
  offset: 0,
  limit: 50,
});
it.each(['Enter', 'Escape', 'blur', 'empty', 'composing'])(
  '工作台改名 %s：保存只提交确认的有效名称',
  (key) => {
    const p = localWorkbench();
    const field = rawName();
    fireEvent.change(field, { target: { value: key === 'empty' ? '   ' : 'North' } });
    if (key === 'blur' || key === 'empty') fireEvent.blur(field);
    else
      fireEvent.keyDown(field, {
        key: key === 'composing' ? 'Enter' : key,
        isComposing: key === 'composing',
      });
    if (key === 'composing') {
      expect(document.activeElement).toBe(field);
      expect(p.rename).not.toHaveBeenCalled();
      return;
    }
    const valid = ['Enter', 'blur'].includes(key);
    expect(saveFile().disabled).toBe(!valid);
    wbClick(saveFile());
    expect(p.rename.mock.calls).toEqual(valid ? [[p.raw, 'North']] : []);
    expect(p.update).not.toHaveBeenCalled();
  }
);
it('工作台：二次编辑按 Esc 保留首轮已确认未保存的名称', () => {
  const p = localWorkbench();
  const first = rawName();
  fireEvent.change(first, { target: { value: 'East' } });
  fireEvent.keyDown(first, { key: 'Enter' });
  wbClick(screen.getByTitle('Edit'));
  const second = screen.getByDisplayValue('East');
  fireEvent.change(second, { target: { value: 'West' } });
  fireEvent.keyDown(second, { key: 'Escape' });
  wbClick(saveFile());
  expect(p.rename.mock.calls).toEqual([[p.raw, 'East']]);
});
it('工作台忙时不能改名、换源、预览或保存', () => {
  const p = localWorkbench(true);
  for (const btn of [
    screen.getByTitle('Edit'),
    screen.getByTestId('raw-source-change'),
    screen.getByRole('button', { name: 'Preview' }),
    saveFile(),
  ]) {
    expect((btn as HTMLButtonElement).disabled).toBe(true);
    wbClick(btn);
  }
  expect(p.source).not.toHaveBeenCalled();
  expect(p.choose).not.toHaveBeenCalled();
});
it('工作台换源：提交当前文件类型和配置；关闭错误再试不残留原错误', async () => {
  const p = localWorkbench();
  p.choose.mockResolvedValueOnce('Invalid workbook').mockResolvedValueOnce(null);
  const change = () => wbClick(screen.getByTestId('raw-source-change'));
  change();
  expect(await screen.findByText(/Invalid workbook/)).toBeTruthy();
  expect(p.choose.mock.calls[0]).toEqual([p.raw, 'excel', AUTO_CONFIG, 'Orders']);
  wbClick(screen.getByLabelText('Close'));
  expect(screen.queryByText(/Invalid workbook/)).toBeNull();
  change();
  await waitFor(() => expect(p.choose).toHaveBeenCalledTimes(2));
  expect(screen.queryByText(/Invalid workbook/)).toBeNull();
});
it('工作台换源：跨表后清除旧表错误且忽略迟到错误', async () => {
  const p = localWorkbench();
  p.choose.mockResolvedValueOnce('Bad source');
  wbClick(screen.getByTestId('raw-source-change'));
  expect(await screen.findByText(/Bad source/)).toBeTruthy();
  p.switchTo({ ...p.raw, id: 'two', name: 'Two' });
  expect(screen.queryByText(/Bad source/)).toBeNull();
  let finish!: (s: string) => void;
  p.choose.mockImplementation(
    () =>
      new Promise<string>((resolve) => {
        finish = resolve;
      })
  );
  wbClick(screen.getByTestId('raw-source-change'));
  p.switchTo(p.raw);
  await act(async () => finish('Other failure'));
  expect(screen.queryByText(/Other failure/)).toBeNull();
});
it('工作台未存离开：取消保留改名，再次放弃只返回一次', async () => {
  const p = localWorkbench();
  const field = rawName();
  fireEvent.change(field, { target: { value: 'North' } });
  fireEvent.blur(field);
  const back = () => wbClick(screen.getByText('Back'));
  back();
  wbClick(await screen.findByText('Cancel'));
  expect(screen.getByTitle('North')).toBeTruthy();
  expect(p.back).not.toHaveBeenCalled();
  back();
  wbClick(await screen.findByText('Discard changes'));
  await waitFor(() => expect(p.back).toHaveBeenCalledOnce());
  expect(p.rename).not.toHaveBeenCalled();
});
it('工作台预览：读取失败原页重试，再返回配置而非离开编辑器', async () => {
  const p = localWorkbench();
  p.source
    .mockRejectedValueOnce(new Error('Unreadable'))
    .mockResolvedValueOnce(sample('First', 61));
  previewFile();
  expect(await screen.findByText(/Unreadable/)).toBeTruthy();
  wbClick(screen.getByText('Retry'));
  await verifyRows(61);
  expect(p.source.mock.calls.map((c) => c[0].offset)).toEqual([0, 0]);
  wbClick(screen.getByText('Back'));
  expect(screen.getByTestId('raw-source-change')).toBeTruthy();
  expect(p.back).not.toHaveBeenCalled();
});
it.each(['success', 'failure'])('工作台切表：首表预览晚到 %s 不覆盖当前表', async (status) => {
  const p = localWorkbench();
  let done!: () => void;
  p.source
    .mockImplementationOnce(
      () =>
        new Promise((resolve, reject) => {
          done = () =>
            status === 'success' ? resolve(sample('Old', 19)) : reject(new Error('Old issue'));
        })
    )
    .mockResolvedValueOnce(sample('Latest', 37));
  previewFile();
  p.switchTo({ ...p.raw, id: 'two', sourcePath: '/tmp/new.xlsx', name: 'Other' });
  previewFile();
  await verifyRows(37);
  await act(async () => done());
  expect(screen.queryByText(/Old issue/)).toBeNull();
  expect(screen.getByTestId('grid-pager').querySelector('span')?.textContent).not.toContain('19');
  await verifyRows(37);
  expect(p.source.mock.calls[1][0].filePath).toBe('/tmp/new.xlsx');
});
it('工作台异常表：仅预览上次保存结果，不请求已丢失的文件', async () => {
  const p = localWorkbench();
  p.switchTo({ ...p.raw, health: { reason: 'Missing file' } as never });
  p.stored.mockResolvedValue(sample('Saved', 21));
  previewFile();
  await verifyRows(21);
  expect(p.stored).toHaveBeenCalledWith(expect.objectContaining({ id: p.raw.id, offset: 0 }));
  expect(p.source).not.toHaveBeenCalled();
});
it('工作台重开：改名保存后按父组件返回值重新挂载，已保存状态不可重复提交', () => {
  const p = localWorkbench();
  const field = rawName();
  fireEvent.change(field, { target: { value: 'North' } });
  fireEvent.blur(field);
  wbClick(saveFile());
  const [[table, name]] = p.rename.mock.calls;
  cleanup();
  renderWorkbench({ rawTable: { ...table, name } }).render();
  expect(screen.getByTitle('North')).toBeTruthy();
  expect(saveFile().disabled).toBe(true);
});
it('工作台翻页：下一页按原表偏移，并禁止在加载中再次刷新', async () => {
  const p = localWorkbench();
  p.source.mockResolvedValueOnce(sample('First', 101)).mockResolvedValueOnce(sample('Next', 101));
  dataTab();
  await verifyRows(101);
  wbClick(screen.getByRole('button', { name: /Next/ }));
  expect((screen.getByTestId('raw-editor-refresh') as HTMLButtonElement).disabled).toBe(true);
  await waitFor(() => expect(p.source).toHaveBeenCalledTimes(2));
  expect(p.source.mock.calls[1][0].offset).toBe(p.source.mock.calls[0][0].limit);
});
it('工作台：换源请求被拒绝仍可重试，未修改原配置', async () => {
  const p = localWorkbench();
  p.choose.mockRejectedValueOnce(new Error('No file access')).mockResolvedValueOnce(null);
  wbClick(screen.getByTestId('raw-source-change'));
  expect(await screen.findByText(/No file access/)).toBeTruthy();
  wbClick(screen.getByTestId('raw-source-change'));
  await waitFor(() => expect(screen.queryByText(/No file access/)).toBeNull());
  expect(p.update).not.toHaveBeenCalled();
});
it('工作台：文件刷新失败提示且可重试，不以旧数据冒充刷新成功', async () => {
  const p = localWorkbench(false, true);
  p.source.mockResolvedValue(sample('First', 62));
  p.refresh.mockRejectedValueOnce(new Error('Source locked')).mockResolvedValueOnce(p.raw);
  dataTab();
  await verifyRows(62);
  const reload = () => wbClick(screen.getByTestId('raw-editor-refresh'));
  reload();
  expect(await screen.findByText(/Source locked/)).toBeTruthy();
  expect(p.source).toHaveBeenCalledOnce();
  reload();
  await waitFor(() => expect(p.source).toHaveBeenCalledTimes(2));
  expect(screen.queryByText(/Source locked/)).toBeNull();
});

async function switchKind(from: string, to: string) {
  const trigger = screen.getAllByRole('combobox').find((c) => c.textContent === from)!;
  fireEvent.keyDown(trigger, { key: 'Enter' });
  wbClick(await screen.findByRole('option', { name: to }));
}
it('工作台联动：自动化与配置往返，未保存的规则不丢失，不触发预览或执行', async () => {
  const p = localWorkbench();
  const list = vi.fn(async () => ({ automations: [] }));
  Object.assign(
    (window as unknown as { electronAPI: { automation: object; data: object } }).electronAPI
      .automation,
    { list, getTablePolicy: async () => ({ runOnTrigger: true, runOnChange: false }) }
  );
  await chooseStrategy('Custom');
  fireEvent.change(promptTextarea(), { target: { value: 'keep 001' } });
  wbClick(screen.getByRole('tab', { name: 'Automation' }));
  expect(await screen.findByTestId('table-automation-grid')).toBeTruthy();
  await waitFor(() => expect(list).toHaveBeenCalledOnce());
  wbClick(screen.getByRole('tab', { name: 'Configuration' }));
  expect(promptTextarea().value).toBe('keep 001');
  expect(p.update).not.toHaveBeenCalled();
  expect(p.source).not.toHaveBeenCalled();
});
it('工作台联动：切换为云表后关闭选择器，不写入来源且可回到原文件', async () => {
  const p = localWorkbench();
  const spaces = vi.fn(async () => ({ spaces: [] }));
  Object.assign(
    (window as unknown as { electronAPI: { automation: object; data: object } }).electronAPI.data,
    { listCloudSpaces: spaces }
  );
  await switchKind('Excel file', 'Cloud table');
  wbClick(screen.getByTestId('raw-source-change'));
  await screen.findByTestId('cloud-source-dialog-actions');
  wbClick(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByTestId('cloud-source-dialog-actions')).toBeNull());
  expect(p.choose).not.toHaveBeenCalled();
  await switchKind('Cloud table', 'Excel file');
  expect(saveFile().disabled).toBe(true);
  expect(p.update).not.toHaveBeenCalled();
});
it('工作台联动：工作簿多表切换合并，取消后恢复原模式不重建', async () => {
  const rebuilt = vi.fn();
  const raw = { ...makeRawTable(AUTO_CONFIG), sourceId: 's1' };
  Object.assign(window, {
    electronAPI: {
      data: {
        previewRawTable: vi.fn(),
        inspectRawTableSource: vi.fn(async () => ({ sheets: [] })),
      },
      skills: { getAll: async () => [] },
    },
  });
  render(
    <ConfirmDialogProvider>
      <RawTableEditorWorkbench
        rawTable={raw}
        rawSource={
          {
            id: 's1',
            name: 'Orders',
            sourceKind: 'excel',
            sourcePath: raw.sourcePath,
            buildMode: 'excel_per_sheet',
            memberIds: [raw.id],
            config: { knownMembers: ['Sheet1', 'Sheet2'], autoInclude: true, lastScannedAt: 1 },
            createdAt: 1,
            updatedAt: 1,
          } as never
        }
        onBuildModeRebuilt={rebuilt}
        isBusy={false}
        onBack={vi.fn()}
        onRenameRawTable={vi.fn()}
        onUpdateRawTableConfig={vi.fn()}
        onChooseRawTableSource={vi.fn()}
        onSyncCloudSource={vi.fn()}
      />
    </ConfirmDialogProvider>
  );
  await switchKind('One table per sheet', 'Sheets merged into one table');
  expect((await screen.findByTestId('raw-source-mode-change-hint')).textContent).toContain(
    'Sheets merged'
  );
  wbClick(screen.getByTestId('raw-source-mode-cancel'));
  expect(screen.queryByTestId('raw-source-mode-change')).toBeNull();
  expect(screen.getByText('One table per sheet')).toBeTruthy();
  expect(rebuilt).not.toHaveBeenCalled();
});
it.each(['apply', 'reset'] as const)(
  '工作台联动：字段类型 %s 与配置的实际提交值一致',
  async (mode) => {
    const p = localWorkbench();
    p.stored.mockResolvedValue({
      ...sample('Code'),
      columnTypes: [{ name: 'Code', type: 'integer' }],
    });
    p.source.mockResolvedValue({
      ...sample('Code'),
      columnTypes: [{ name: 'Code', type: 'text' }],
    });
    const select = async (name: RegExp) => {
      const trigger = await screen.findByRole('combobox', { name: /Code ·/ });
      fireEvent.keyDown(trigger, { key: 'Enter' });
      wbClick(await screen.findByRole('option', { name }));
    };
    await select(/Text/);
    await waitFor(() => expect(p.source).toHaveBeenCalled());
    const fields = [{ name: 'Code', type: 'text' }];
    expect(p.source.mock.calls[0][0].config.columnTypeOverrides).toEqual(fields);
    if (mode === 'reset') {
      await select(/^Auto/);
      expect(saveFile().disabled).toBe(true);
      expect(p.update).not.toHaveBeenCalled();
    } else {
      wbClick(saveFile());
      await waitFor(() => expect(p.update).toHaveBeenCalledOnce());
      expect(p.update.mock.calls[0][1].columnTypeOverrides).toEqual(fields);
    }
  }
);
it.each(['/tmp/scripts/p-10/.sophron/output.csv', 'C:\\tmp\\scripts\\p-10\\.sophron\\output.csv'])(
  '工作台异常修复：脚本路径 %s 只打开对应脚本不执行',
  (path) => {
    const p = localWorkbench();
    const spy = vi.spyOn(useAppStore.getState(), 'openScriptEditor').mockImplementation(() => {});
    try {
      p.switchTo({ ...p.raw, sourcePath: path, health: { reason: 'missing' } as never });
      wbClick(screen.getByTestId('raw-table-abnormal').querySelector('button')!);
      expect(spy).toHaveBeenCalledWith({ packageId: 'p-10' });
      expect(p.refresh).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  }
);
function reviewDraft(abnormal = false) {
  const publish = vi.fn().mockResolvedValue({
      artifact: { id: 'art_1' },
      version: { ...DRAFT_VERSION, status: 'published' },
    }),
    preview = vi.fn().mockResolvedValue({ preview: sample('Code') }),
    update = vi.fn().mockResolvedValue(true),
    generate = vi.fn();
  renderWorkbench({
    rawTable: {
      ...makeRawTable({ ...AUTO_CONFIG, dataProcessing: CUSTOMIZE_DRAFT_PROCESSING }),
      ...(abnormal ? { health: { reason: 'broken source' } as never } : {}),
    },
    versions: [DRAFT_VERSION],
    publish,
    preview,
    generate,
    onUpdateRawTableConfig: update,
  }).render();
  return { publish, preview, update, generate };
}
it('工作台异常修复：健康提示只打开修复面板，不生成不应用', async () => {
  const p = reviewDraft(true);
  wbClick(screen.getByTestId('raw-table-abnormal').querySelector('button')!);
  expect((await screen.findByTestId('fix-error-panel')).textContent).toContain('broken source');
  expect(p.generate).not.toHaveBeenCalled();
  expect(p.publish).not.toHaveBeenCalled();
  expect(p.preview).not.toHaveBeenCalled();
});
it('工作台异常修复：预览失败关闭再打开报错，保留原错误且不重新发起', async () => {
  const p = reviewDraft();
  p.preview.mockRejectedValueOnce(Error('column missing'));
  wbClick(await screen.findByTestId('raw-customize-preview-result'));
  await screen.findByTestId('fix-error-panel');
  wbClick(screen.getByRole('button', { name: /^Close$/ }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  wbClick(screen.getByTestId('raw-customize-preview-failure'));
  expect((await screen.findByTestId('fix-error-panel')).textContent).toContain('column missing');
  expect(p.preview).toHaveBeenCalledOnce();
  expect(p.generate).not.toHaveBeenCalled();
});
it('工作台异常修复：结果不对进入人工描述，不自动请求修复', async () => {
  const p = reviewDraft();
  wbClick(await screen.findByTestId('raw-customize-preview-result'));
  wbClick(await screen.findByTestId('raw-result-wrong'));
  expect(await screen.findByTestId('fix-error-panel')).toBeTruthy();
  expect(p.generate).not.toHaveBeenCalled();
  expect(p.publish).not.toHaveBeenCalled();
});
it.each(['normal', 'retry'])(
  '工作台弹窗内确认使用 %s：失败不提交配置，可手动再试同一版本',
  async (mode) => {
    const p = reviewDraft();
    if (mode === 'retry') p.publish.mockRejectedValueOnce(Error('version busy'));
    const apply = async () => {
      wbClick(await screen.findByTestId('raw-customize-preview-result'));
      wbClick(await screen.findByTestId('raw-preview-publish'));
    };
    await apply();
    if (mode === 'retry') {
      await screen.findByText(/version busy/);
      expect(p.update).not.toHaveBeenCalled();
      await apply();
    }
    await waitFor(() => expect(p.update).toHaveBeenCalledOnce());
    expect(p.publish).toHaveBeenCalledTimes(mode === 'retry' ? 2 : 1);
    expect(p.publish).toHaveBeenLastCalledWith({ versionId: 'ver_1' });
    expect(p.update.mock.calls[0][1].dataProcessing).toMatchObject({
      artifactVersionId: 'ver_1',
      artifactVersionStatus: 'published',
    });
  }
);
it.each(['generate', 'fix'])(
  '工作台取消 %s：连点仅取消当前请求一次，迟到的成功不切换版本或开始验证',
  async (mode) => {
    let done!: () => void;
    const generate = vi.fn(
      () =>
        new Promise((resolve) => {
          done = () =>
            resolve({
              artifact: { id: 'art_1' },
              version: { ...DRAFT_VERSION, id: 'ver_2', version: 2 },
              summary: { hash: 'abc' },
              changedFiles: ['main.py'],
            });
        })
    );
    const cancel = vi.fn(async () => true),
      preview = vi.fn().mockRejectedValue(Error('bad row')),
      publish = vi.fn();
    renderWorkbench({
      rawTable: makeRawTable(
        mode === 'fix'
          ? { ...AUTO_CONFIG, dataProcessing: CUSTOMIZE_DRAFT_PROCESSING }
          : AUTO_CONFIG
      ),
      generate,
      preview,
      publish,
      versions: [DRAFT_VERSION],
      onUpdateRawTableConfig: vi.fn(),
    }).render();
    Object.assign(
      (window as unknown as { electronAPI: { automation: object; data: object } }).electronAPI.data,
      { cancelRawTableNormalizerDraft: cancel }
    );
    if (mode === 'fix') {
      wbClick(await screen.findByTestId('raw-customize-preview-result'));
      wbClick(await screen.findByTestId('fix-error-fix'));
    } else {
      await chooseStrategy('Custom');
      fireEvent.change(promptTextarea(), { target: { value: 'keep paid' } });
      wbClick(screen.getByTestId('raw-customize-generate'));
    }
    const stop = await screen.findByTestId('raw-agent-cancel');
    wbClick(stop);
    wbClick(stop);
    await act(async () => done());
    expect(cancel).toHaveBeenCalledOnce();
    expect(cancel.mock.calls[0]).toEqual([
      (generate.mock.calls as unknown as [{ progressId: string }][])[0][0].progressId,
    ]);
    expect(generate).toHaveBeenCalledOnce();
    expect(preview).toHaveBeenCalledTimes(mode === 'fix' ? 1 : 0);
    expect(screen.queryByTestId('raw-customize-review')).toBeNull();
    expect(publish).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('Cancelled');
  }
);
it.each(['拒绝', '读取失败', '用户指出错误'])(
  'N421 %s 后不能通过主操作或历史直接启用；手动试跑成功后才恢复',
  async (mode) => {
    const p = reviewDraft();
    const btn = (id: string) => screen.getByTestId(id) as HTMLButtonElement;
    const run = () => wbClick(btn('raw-customize-preview-result'));
    if (mode !== '用户指出错误')
      p.preview.mockRejectedValueOnce(
        Error(mode === '拒绝' ? '[SANDBOX_DENIED] declined' : 'input locked')
      );
    await screen.findByTestId('raw-customize-preview-result');
    run();
    if (mode === '用户指出错误') wbClick(await screen.findByTestId('raw-result-wrong'));
    if (mode === '拒绝') await screen.findByTestId('raw-preview-denied');
    else {
      await screen.findByTestId('fix-error-panel');
      wbClick(screen.getByRole('button', { name: 'Close' }));
    }
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect.soft(btn('raw-customize-publish').disabled).toBe(true);
    wbClick(btn('raw-customize-versions'));
    await screen.findByTestId('normalizer-version-publish');
    expect.soft(btn('normalizer-version-publish').disabled).toBe(true);
    wbClick(screen.getByRole('button', { name: 'Close' }));
    expect(p.preview).toHaveBeenCalledOnce();
    expect(p.publish).not.toHaveBeenCalled();
    run();
    await screen.findByTestId('raw-result-explain');
    wbClick(btn('raw-preview-publish'));
    await waitFor(() => expect(p.update).toHaveBeenCalledOnce());
    expect(p.publish).toHaveBeenCalledWith({ versionId: 'ver_1' });
    expect(p.preview).toHaveBeenCalledTimes(2);
    expect(p.generate).not.toHaveBeenCalled();
  }
);
it('N422 草稿规则清空只改本地，不再生成', async () => {
  const p = reviewDraft();
  wbClick(await screen.findByTestId('raw-customize-back'));
  wbClick(screen.getByText('Clear'));
  expect(promptTextarea().value).toBe('');
  expect((screen.getByTestId('raw-customize-generate') as HTMLButtonElement).disabled).toBe(true);
  expect(p.update).not.toHaveBeenCalled();
  expect(p.generate).not.toHaveBeenCalled();
});
it('N423 查看并复制选中的第二个文件，不混入入口代码', async () => {
  const copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
  const generate = vi.fn();
  renderWorkbench({
    rawTable: makeRawTable({ ...AUTO_CONFIG, dataProcessing: CUSTOMIZE_DRAFT_PROCESSING }),
    versions: [
      {
        ...DRAFT_VERSION,
        files: [...DRAFT_VERSION.files, { path: 'rules.py', content: 'gross = 5' }],
      },
    ],
    generate,
    onUpdateRawTableConfig: vi.fn(),
  }).render();
  wbClick(await screen.findByText('rules.py'));
  wbClick(screen.getByTestId('raw-customize-copy-code'));
  await waitFor(() => expect(copy).toHaveBeenLastCalledWith('gross = 5'));
  expect(generate).not.toHaveBeenCalled();
  copy.mockRestore();
});
it('N424 试跑未返回时关闭弹窗，不能抢先应用，错误后仍需重试', async () => {
  const p = reviewDraft();
  let fail!: (e: Error) => void;
  p.preview.mockImplementationOnce(
    () =>
      new Promise((_, r) => {
        fail = r;
      })
  );
  wbClick(await screen.findByTestId('raw-customize-preview-result'));
  wbClick(await screen.findByRole('button', { name: 'Close' }));
  const check = () =>
    expect
      .soft((screen.getByTestId('raw-customize-publish') as HTMLButtonElement).disabled)
      .toBe(true);
  check();
  await act(async () => fail(Error('bad input')));
  check();
  expect(p.publish).not.toHaveBeenCalled();
  expect(p.generate).not.toHaveBeenCalled();
});
