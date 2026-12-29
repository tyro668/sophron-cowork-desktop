// @vitest-environment happy-dom
import { Profiler } from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  CloudDatasourceActionResult,
  CloudDatasourceGroup,
  CloudDatasourceState,
} from '../../src/shared/contracts';
import { ConfirmDialogProvider } from '../../src/renderer/components/ConfirmDialog';
import { CloudSpacePanel } from '../../src/renderer/components/data-view/cloud-space';
import { SettingsCloudDatasource } from '../../src/renderer/components/settings/SettingsCloudDatasource';
import { SettingsPanel } from '../../src/renderer/components/SettingsPanel';
import { SettingsCloudSpace } from '../../src/renderer/components/settings/SettingsCloudSpace';
import { EMPTY_DASHBOARD } from '../../src/renderer/features/data/model/types';
import { DataViewPage } from '../../src/renderer/features/data/pages/DataViewPage';
import { useAppStore } from '../../src/renderer/store';
import i18n from './i18n-test';

const t = (key: string) => i18n.t(key);

const group: CloudDatasourceGroup = {
  id: 'g1',
  sourceName: '本地文件',
  tables: [
    {
      reportName: '销售合并',
      kind: 'raw',
      tableId: 'raw-1',
      displayName: '销售原始表',
      status: 'ok',
      nameConfirmed: true,
      rowCount: 10,
      columnCount: 3,
    },
  ],
  entries: [
    { id: '销售合并', kind: 'raw', tableId: 'raw-1', displayName: '销售原始表', status: 'ok' },
  ],
  entriesStatus: 'ready',
};

function makeState(patch: Partial<CloudDatasourceState> = {}): CloudDatasourceState {
  return {
    configured: true,
    config: {
      agentIdMasked: '0123****cdef',
      protocol: 'http',
      host: 'mock',
      port: 1,
      importedAt: 1,
      hasToken: true,
    },
    status: 'idle',
    connectedAt: null,
    remoteEnv: null,
    lastError: null,
    autoConnect: false,
    groups: [group],
    activities: [],
    ...patch,
  };
}

let state: CloudDatasourceState;
const ok = (): Promise<CloudDatasourceActionResult> => Promise.resolve({ success: true, state });
const api = {
  getState: vi.fn(() => Promise.resolve(state)),
  onState: vi.fn((_cb?: (next: CloudDatasourceState) => void) => () => undefined),
  importConfig: vi.fn(ok),
  clearConfig: vi.fn(ok),
  connect: vi.fn(ok),
  disconnect: vi.fn(ok),
  setAutoConnect: vi.fn(ok),
  addGroup: vi.fn(ok),
  updateGroup: vi.fn(ok),
  deleteGroup: vi.fn(ok),
  addTableRefs: vi.fn((_groupId?: string, _refs?: unknown) => ok()),
  updateTableRef: vi.fn((_groupId?: string, _previous?: string, _input?: { reportName: string }) =>
    ok()
  ),
  deleteTable: vi.fn(ok),
  refreshTables: vi.fn(ok),
  previewTable: vi.fn(),
};

beforeEach(() => {
  vi.clearAllMocks();
  state = makeState();
  (window as unknown as { electronAPI: unknown }).electronAPI = { cloudDatasource: api };
  useAppStore.setState({
    settingsTab: null,
    showSettings: false,
    pendingDataTabNavigation: null,
    pendingDataNavigation: null,
    mainView: 'chat',
    globalNotice: null,
  });
});

afterEach(() => {
  delete (window as unknown as { electronAPI?: unknown }).electronAPI;
});

const openMoreMenu = async () => {
  const trigger = await screen.findByTestId('cloud-datasource-more');
  fireEvent.pointerDown(trigger);
  fireEvent.click(trigger);
};

describe('数据 → 云空间 → 云数据源', () => {
  it('renders 分析空间 and 云数据源 as parallel entries without redundant header and drills down via breadcrumb', async () => {
    render(<CloudSpacePanel />);
    await screen.findByTestId('cloud-space-root-list');
    expect(screen.queryByTestId('cloud-space-breadcrumb')).toBeNull();
    expect(screen.queryByTestId('cloud-space-open-settings')).toBeNull();
    expect(screen.getByTestId('cloud-space-entry-analysis-space').textContent).toContain(
      t('analysisSpace.title')
    );
    expect(screen.getByTestId('cloud-space-entry-cloud-datasource').textContent).toContain(
      t('cloudDatasource.title')
    );

    fireEvent.click(screen.getByTestId('cloud-space-entry-analysis-space'));
    expect(screen.getByTestId('cloud-space-breadcrumb-current').textContent).toBe(
      t('analysisSpace.title')
    );
    expect(screen.queryByTestId('cloud-space-root-list')).toBeNull();

    fireEvent.click(screen.getByTestId('cloud-space-breadcrumb-root'));
    await screen.findByTestId('cloud-space-root-list');
    expect(screen.queryByTestId('cloud-space-breadcrumb')).toBeNull();

    fireEvent.click(screen.getByTestId('cloud-space-entry-cloud-datasource'));
    await screen.findByTestId('cloud-datasource-detail');
    const dsHeader = screen.getByTestId('cloud-datasource-tree-header');
    expect(dsHeader.contains(screen.getByTestId('cloud-space-breadcrumb'))).toBe(true);
    expect(dsHeader.contains(screen.getByTestId('cloud-datasource-status'))).toBe(true);
    expect(screen.getAllByTestId('cloud-space-breadcrumb')).toHaveLength(1);
    expect(screen.getByTestId('cloud-space-breadcrumb-current').textContent).toBe(
      t('cloudDatasource.title')
    );
  });

  it('shows one empty-state action that opens Settings → 云空间 when not configured', async () => {
    state = makeState({ configured: false, config: null, groups: [] });
    render(<CloudSpacePanel initialArea="cloud_datasource" />);
    const button = await screen.findByTestId('cloud-datasource-open-settings');
    expect(screen.getByText(t('cloudDatasource.emptyConfig'))).toBeTruthy();
    expect(screen.queryByText(t('cloudDatasource.actions.importConfig'))).toBeNull();
    fireEvent.click(button);
    expect(useAppStore.getState().settingsTab).toBe('cloud-space');
    expect(useAppStore.getState().showSettings).toBe(true);
  });

  it('云数据源：首帧即折叠，首次加载时不短暂显示表名；手动展开后显示', async () => {
    const commits: boolean[] = [];
    render(
      <Profiler
        id="initial-collapse"
        onRender={() => {
          if (screen.queryAllByText('本地文件').length > 0)
            commits.push(screen.queryAllByText('销售合并').length > 0);
        }}
      >
        <CloudSpacePanel initialArea="cloud_datasource" />
      </Profiler>
    );
    const label = await screen.findByText('本地文件');
    expect(commits.length).toBeGreaterThan(0);
    expect(commits).not.toContain(true);
    fireEvent.click(label);
    expect(await screen.findByText('销售合并')).toBeTruthy();
  });

  it('shows data-source management and jumps to Settings for connection config', async () => {
    render(<CloudSpacePanel initialArea="cloud_datasource" />);
    await screen.findByTestId('cloud-datasource-detail');
    expect(screen.getByText('本地文件')).toBeTruthy();
    expect(screen.getByText(t('cloudDatasource.ds.selectTitle'))).toBeTruthy();
    expect(screen.queryByText('销售合并')).toBeNull();
    expect(screen.getByTestId('cloud-datasource-add-group').textContent).toContain(
      t('cloudDatasource.ds.addGroup')
    );
    expect(screen.queryByTestId('cloud-datasource-add-table')).toBeNull();
    await openMoreMenu();
    expect(screen.queryByRole('menuitem', { name: t('cloudDatasource.ds.addGroup') })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: t('cloudDatasource.ds.addTable') })).toBeNull();
    fireEvent.click(
      await screen.findByRole('menuitem', { name: t('cloudDatasource.actions.openSettings') })
    );
    expect(useAppStore.getState().settingsTab).toBe('cloud-space');
    expect(useAppStore.getState().showSettings).toBe(true);
  });

  it('keeps the left and right pane toolbars the same height with or without actions', async () => {
    render(<CloudSpacePanel initialArea="cloud_datasource" />);
    await screen.findByTestId('cloud-datasource-detail');
    const left = screen.getByTestId('cloud-datasource-tree-header');
    const emptyRight = screen.getByTestId('cloud-datasource-pane-header');
    expect(left.className).toContain('h-12');
    expect(emptyRight.className).toContain('h-12');
    expect(emptyRight.className).toContain('border-b');
    expect(emptyRight.textContent?.trim()).toBe('');

    fireEvent.click(await screen.findByText('本地文件'));
    const groupRight = screen.getByTestId('cloud-datasource-pane-header');
    expect(groupRight.className).toContain('h-12');
    expect(screen.getByTestId('cloud-datasource-add-table')).toBeTruthy();

    fireEvent.click(await screen.findByText('销售合并'));
    const tableRight = screen.getByTestId('cloud-datasource-pane-header');
    expect(tableRight.className).toContain('h-12');
    expect(screen.getByTestId('cloud-datasource-preview-table')).toBeTruthy();
  });

  it('shows a referenced table config without a renameable name and locates the source table', async () => {
    render(<CloudSpacePanel initialArea="cloud_datasource" />);
    fireEvent.click(await screen.findByText('本地文件'));
    fireEvent.click(await screen.findByText('销售合并'));
    const form = await screen.findByTestId('cloud-datasource-table-form');
    expect(form.textContent).toContain(t('cloudDatasource.ds.refConfig'));
    expect(form.textContent).toContain(t('cloudDatasource.ds.refKindRaw'));
    expect(form.textContent).toContain(t('cloudDatasource.ds.sourceTableName'));
    expect(form.textContent).toContain('销售原始表');
    expect(screen.queryByTestId('cloud-datasource-report-name')).toBeNull();
    expect(form.textContent).not.toContain(t('cloudDatasource.ds.reportNameHint'));
    expect(form.textContent).not.toContain(t('cloudDatasource.ds.confirmNameHint'));
    fireEvent.click(screen.getByTestId('cloud-datasource-locate-table'));
    expect(useAppStore.getState().pendingDataNavigation).toMatchObject({
      kind: 'raw_table',
      id: 'raw-1',
      returnTab: 'cloud_space',
    });
  });

  it('shows only the table name as title with no extra description in the preview dialog', async () => {
    api.previewTable.mockResolvedValue({
      tableName: '销售合并',
      columns: ['日期', '金额'],
      columnTypes: [9, 5],
      rowCount: 120,
      rows: [['2026-01-01', '100']],
    });
    render(<CloudSpacePanel initialArea="cloud_datasource" />);
    fireEvent.click(await screen.findByText('本地文件'));
    fireEvent.click(await screen.findByText('销售合并'));
    fireEvent.click(await screen.findByTestId('cloud-datasource-preview-table'));

    const dialog = await screen.findByRole('dialog', { name: '销售合并' });
    expect(dialog.className).toContain('rounded-[20px]');
    expect(dialog.className).toContain('p-0');
    expect(dialog.querySelector('.ui-group')).toBeNull();
    const header = dialog.querySelector('[data-testid="raw-table-preview-header"]') as HTMLElement;
    expect(header.className).toContain('h-12');
    expect(header.textContent?.trim()).toBe('销售合并');
    expect(header.textContent).not.toContain(t('cloudDatasource.previewTitle'));
    expect(header.textContent).not.toContain('120');
  });

  it.each(['source', 'fallback'] as const)(
    'labels %s previews outside the header',
    async (freshness) => {
      api.previewTable.mockResolvedValue({
        tableName: '销售合并',
        columns: ['金额'],
        columnTypes: [5],
        rowCount: 1,
        rows: [['12.75']],
        freshness,
      });
      render(<CloudSpacePanel initialArea="cloud_datasource" />);
      fireEvent.click(await screen.findByText('本地文件'));
      fireEvent.click(await screen.findByText('销售合并'));
      fireEvent.click(await screen.findByTestId('cloud-datasource-preview-table'));
      const warning = await screen.findByTestId('preview-warnings');
      expect(warning.textContent).toBe(
        t(
          freshness === 'source'
            ? 'cloudDatasource.snapshotSource'
            : 'cloudDatasource.snapshotFallback'
        )
      );
      expect(screen.getByTestId('raw-table-preview-header').textContent?.trim()).toBe('销售合并');
    }
  );

  it('ignores late preview responses after closing and reopening, including freshness', async () => {
    const preview = {
      tableName: '销售合并',
      columns: ['金额'],
      columnTypes: [5],
      rowCount: 1,
      rows: [['12.75']],
      freshness: 'fallback',
    };
    let resolve!: (p: typeof preview) => void;
    api.previewTable
      .mockReturnValueOnce(
        new Promise<typeof preview>((done) => {
          resolve = done;
        })
      )
      .mockResolvedValueOnce(preview);
    render(<CloudSpacePanel initialArea="cloud_datasource" />);
    fireEvent.click(await screen.findByText('本地文件'));
    fireEvent.click(await screen.findByText('销售合并'));
    fireEvent.click(await screen.findByTestId('cloud-datasource-preview-table'));
    fireEvent.click(
      within(await screen.findByTestId('raw-table-preview-header')).getByRole('button', {
        name: t('common.close'),
      })
    );
    fireEvent.click(await screen.findByTestId('cloud-datasource-preview-table'));
    await screen.findByTestId('preview-warnings');
    await act(async () => {
      resolve({ ...preview, tableName: '旧响应', freshness: 'source' });
    });
    expect(api.previewTable).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('preview-warnings').textContent).toBe(
      t('cloudDatasource.snapshotFallback')
    );
    expect(screen.getByTestId('raw-table-preview-header').textContent?.trim()).toBe('销售合并');
  });

  it('creates a group through 添加分组', async () => {
    render(<CloudSpacePanel initialArea="cloud_datasource" />);
    fireEvent.click(await screen.findByTestId('cloud-datasource-add-group'));
    fireEvent.change(screen.getByTestId('cloud-datasource-group-name'), {
      target: { value: '新分组' },
    });
    fireEvent.click(screen.getByTestId('cloud-datasource-group-save'));
    await waitFor(() => expect(api.addGroup).toHaveBeenCalledWith({ sourceName: '新分组' }));
  });

  it('keeps an existing group name read-only and enables 添加表 after the group is selected', async () => {
    render(<CloudSpacePanel initialArea="cloud_datasource" />);
    fireEvent.click(await screen.findByText('本地文件'));
    expect(screen.getByTestId('cloud-datasource-add-table').textContent).toContain(
      t('cloudDatasource.ds.addTable')
    );
    expect((screen.getByTestId('cloud-datasource-add-table') as HTMLButtonElement).disabled).toBe(
      false
    );
    const name = (await screen.findByTestId('cloud-datasource-group-name')) as HTMLInputElement;
    expect(name.disabled).toBe(true);
    expect(name.value).toBe('本地文件');
    expect(screen.getByTitle(t('cloudDatasource.ds.groupNameLocked'))).toBeTruthy();
  });

  it('opens a raw/result table picker from 添加表', async () => {
    const dataApi = {
      getDashboard: vi.fn(() =>
        Promise.resolve({
          rawTables: [{ id: 'raw-2', name: '订单' }],
          resultTables: [{ id: 'out-1', name: '汇总' }],
        })
      ),
    };
    (
      window as unknown as { electronAPI: { cloudDatasource: typeof api; data: typeof dataApi } }
    ).electronAPI = { cloudDatasource: api, data: dataApi };
    render(<CloudSpacePanel initialArea="cloud_datasource" />);
    fireEvent.click(await screen.findByText('本地文件'));
    fireEvent.click(screen.getByTestId('cloud-datasource-add-table'));
    await screen.findByTestId('cloud-datasource-table-picker');
    await screen.findByTestId('cloud-datasource-picker-list');
    expect(screen.getByTestId('cloud-datasource-group-form')).toBeTruthy();
    expect(screen.getByText('订单')).toBeTruthy();
    expect(screen.queryByText('汇总')).toBeNull();
    expect(screen.getByTestId('cloud-datasource-create-raw-table').textContent).toContain(
      t('cloudDatasource.ds.createRawTable')
    );
    fireEvent.click(screen.getByTestId('table-ref-picker-tab-result'));
    expect(screen.getByText('汇总')).toBeTruthy();
    expect(screen.queryByText('订单')).toBeNull();
    expect(screen.queryByTestId('cloud-datasource-create-raw-table')).toBeNull();
    fireEvent.click(screen.getByTestId('table-ref-picker-tab-raw'));
    fireEvent.click(screen.getByText('订单'));
    fireEvent.click(screen.getByTestId('cloud-datasource-save-table'));
    await waitFor(() =>
      expect(api.addTableRefs).toHaveBeenCalledWith('g1', [
        expect.objectContaining({ kind: 'raw', tableId: 'raw-2' }),
      ])
    );
    expect(screen.queryByTestId('cloud-datasource-confirm-name-input-0')).toBeNull();
    await waitFor(() => expect(screen.queryByTestId('cloud-datasource-table-picker')).toBeNull());
  });

  it('marks a new ref as 未完成, allows editing the name, then locks it after confirm', async () => {
    state = makeState({
      groups: [
        {
          ...group,
          tables: [
            ...group.tables,
            {
              reportName: '订单',
              kind: 'raw',
              tableId: 'raw-2',
              displayName: '订单明细',
              status: 'ok',
              nameConfirmed: false,
            },
          ],
          entries: [
            ...group.entries,
            { id: '订单', kind: 'raw', tableId: 'raw-2', displayName: '订单明细', status: 'ok' },
          ],
        },
      ],
    });
    api.updateTableRef.mockImplementation(
      async (_groupId?: string, previous?: string, input?: { reportName: string }) => {
        const current = state.groups[0]!;
        const nextName = input?.reportName ?? previous ?? '';
        const tables = current.tables.map((table) =>
          table.reportName === previous
            ? { ...table, reportName: nextName, nameConfirmed: true }
            : table
        );
        state = makeState({
          groups: [
            {
              ...current,
              tables,
              entries: tables.map((table) => ({
                id: table.reportName,
                kind: table.kind,
                tableId: table.tableId,
                displayName: table.displayName,
                status: table.status,
              })),
            },
          ],
        });
        return { success: true, state };
      }
    );
    render(<CloudSpacePanel initialArea="cloud_datasource" />);
    fireEvent.click(await screen.findByText('本地文件'));
    expect(screen.getByText(t('cloudDatasource.ds.namePending'))).toBeTruthy();
    fireEvent.click(screen.getByText('订单'));
    const input = (await screen.findByTestId('cloud-datasource-report-name')) as HTMLInputElement;
    expect(input.value).toBe('订单');
    expect(input.className).toContain('cloud-datasource-pending-name');
    expect(input.className).toContain('border-dashed');
    expect(input.className).toContain('border-error');
    expect(input.getAttribute('aria-describedby')).toContain('cloud-datasource-report-name-hint');
    const hint = screen.getByTestId('cloud-datasource-pending-name-hint');
    expect(hint.textContent).toBe(t('cloudDatasource.ds.confirmNameHint'));
    expect(hint.className).toContain('text-error');
    expect(hint.id).toBe('cloud-datasource-report-name-hint');
    fireEvent.change(input, { target: { value: '   ' } });
    fireEvent.click(screen.getByTestId('cloud-datasource-confirm-name'));
    expect(await screen.findByText(t('cloudDatasource.ds.nameRequired'))).toBeTruthy();
    expect(api.updateTableRef).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: '销售合并' } });
    fireEvent.click(screen.getByTestId('cloud-datasource-confirm-name'));
    expect(await screen.findByText(t('cloudDatasource.ds.nameDuplicate'))).toBeTruthy();
    expect(api.updateTableRef).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: '订单上报' } });
    fireEvent.click(screen.getByTestId('cloud-datasource-confirm-name'));
    await waitFor(() =>
      expect(api.updateTableRef).toHaveBeenCalledWith('g1', '订单', { reportName: '订单上报' })
    );
    await waitFor(() => expect(screen.queryByTestId('cloud-datasource-report-name')).toBeNull());
    expect(screen.queryByTestId('cloud-datasource-pending-name-hint')).toBeNull();
    expect(screen.queryByText(t('cloudDatasource.ds.namePending'))).toBeNull();
    expect(screen.getByText('订单上报')).toBeTruthy();
  });

  it('closes the table picker when the header close button is clicked', async () => {
    const dataApi = {
      getDashboard: vi.fn(() =>
        Promise.resolve({
          rawTables: [{ id: 'raw-2', name: '订单' }],
          resultTables: [],
        })
      ),
    };
    (
      window as unknown as { electronAPI: { cloudDatasource: typeof api; data: typeof dataApi } }
    ).electronAPI = { cloudDatasource: api, data: dataApi };
    render(<CloudSpacePanel initialArea="cloud_datasource" />);
    fireEvent.click(await screen.findByText('本地文件'));
    fireEvent.click(screen.getByTestId('cloud-datasource-add-table'));
    await screen.findByTestId('cloud-datasource-table-picker');
    expect(screen.getByTestId('cloud-datasource-picker-close')).toBeTruthy();
    expect(screen.queryByText('引用到分组「本地文件」')).toBeNull();
    fireEvent.click(screen.getByTestId('cloud-datasource-picker-close'));
    await waitFor(() => expect(screen.queryByTestId('cloud-datasource-table-picker')).toBeNull());
    expect(screen.getByTestId('cloud-datasource-group-form')).toBeTruthy();
    expect(api.addTableRefs).not.toHaveBeenCalled();
  });

  it('shows 新建原始表 in the add-table picker even when the list is empty', async () => {
    const dataApi = {
      getDashboard: vi.fn(() =>
        Promise.resolve({
          rawTables: [],
          resultTables: [],
        })
      ),
    };
    (
      window as unknown as { electronAPI: { cloudDatasource: typeof api; data: typeof dataApi } }
    ).electronAPI = { cloudDatasource: api, data: dataApi };
    render(<CloudSpacePanel initialArea="cloud_datasource" />);
    fireEvent.click(await screen.findByText('本地文件'));
    fireEvent.click(screen.getByTestId('cloud-datasource-add-table'));
    await screen.findByTestId('cloud-datasource-table-picker');
    await screen.findByTestId('cloud-datasource-picker-empty');
    expect(screen.getByTestId('cloud-datasource-create-raw-table')).toBeTruthy();
    expect(screen.getByTestId('cloud-datasource-create-raw-table-empty').textContent).toContain(
      t('cloudDatasource.ds.createRawTable')
    );
    expect(screen.getByText(t('cloudDatasource.ds.pickerEmpty'))).toBeTruthy();
  });
});

describe('设置 → 云空间', () => {
  it('renders 分析空间 and 云数据源 sections side by side in SettingsCloudSpace', async () => {
    render(<SettingsCloudSpace />);
    const container = await screen.findByTestId('settings-cloud-space');
    const analysisSection = screen.getByTestId('settings-analysis-space');
    const datasourceSection = await screen.findByTestId('settings-cloud-datasource');
    expect(analysisSection.tagName).toBe('SECTION');
    expect(datasourceSection.tagName).toBe('SECTION');
    expect(analysisSection.parentElement).toBe(container);
    expect(datasourceSection.parentElement).toBe(container);
  });

  it('imports config from settings when nothing is configured', async () => {
    state = makeState({ configured: false, config: null, groups: [] });
    render(<SettingsCloudDatasource />);
    fireEvent.click(await screen.findByTestId('cloud-datasource-import'));
    await waitFor(() => expect(api.importConfig).toHaveBeenCalled());
  });

  it('shows only connection config, not data-source management', async () => {
    render(<SettingsCloudDatasource />);
    await screen.findByTestId('settings-cloud-datasource');
    expect(screen.getByText('0123****cdef')).toBeTruthy();
    expect(screen.queryByTestId('cloud-datasource-detail')).toBeNull();
    expect(screen.queryByTestId('cloud-datasource-add-group')).toBeNull();
    expect(screen.queryByText('销售合并')).toBeNull();
  });
});

describe('SettingsPanel registration', () => {
  it('opens the merged 云空间 tab under connections from a data workspace request', async () => {
    useAppStore.getState().setSettingsTab('cloud-space');
    render(
      <ConfirmDialogProvider>
        <SettingsPanel />
      </ConfirmDialogProvider>
    );
    const connections = screen.getByRole('group', { name: t('settings.groups.connections') });
    const cloud = within(connections).getByRole('button', { name: t('settings.cloudSpace') });
    expect(cloud.getAttribute('aria-current')).toBe('page');
    expect(useAppStore.getState().settingsTab).toBeNull();
    const page = within(await screen.findByTestId('settings-cloud-space'));
    expect(page.getByTestId('settings-analysis-space')).toBeTruthy();
    expect(await page.findByTestId('settings-cloud-datasource')).toBeTruthy();
    const source = readFileSync(
      path.resolve(process.cwd(), 'src/renderer/components/SettingsPanel.tsx'),
      'utf8'
    );
    expect(source).toContain('<SettingsCloudSpace />');
    expect(source).not.toContain("'cloud-connection'");
    expect(source).not.toContain("'personal-analysis'");
  });
});

const DATA_TAB_KEYS = [
  'data.tabs.rawTables',
  'data.tabs.resultTables',
  'data.tabs.pipelines',
  'data.tabs.cloudSpace',
] as const;

function dataTabLabels(): string[] {
  return [...document.querySelectorAll('[data-fixed-tab]')].map(
    (el) => el.textContent?.replace(/\s+/g, ' ').trim() ?? ''
  );
}

function expectedDataTabLabels(): string[] {
  return DATA_TAB_KEYS.map((key) => t(key));
}

describe('数据页「云空间」合并 tab', () => {
  function setupDataBridge() {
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
    (window as unknown as { electronAPI: unknown }).electronAPI = {
      data,
      cloudDatasource: api,
    };
  }

  it('merges 分析空间 and 云数据源 under 云空间 tab and drills into 云数据源 via breadcrumb', async () => {
    setupDataBridge();
    render(
      <ConfirmDialogProvider>
        <DataViewPage />
      </ConfirmDialogProvider>
    );
    await screen.findByText(t('data.tabs.pipelines'));
    expect(dataTabLabels()).toEqual(expectedDataTabLabels());
    expect(screen.queryByTestId('cloud-space-panel')).toBeNull();

    useAppStore.getState().navigateToDataTab('cloud_space');
    await screen.findByTestId('cloud-space-root-list');
    expect(screen.getByTestId('cloud-space-entry-analysis-space')).toBeTruthy();
    expect(screen.getByTestId('cloud-space-entry-cloud-datasource')).toBeTruthy();
    const active = document.querySelector('[data-fixed-tab][data-state="active"]');
    expect(active?.textContent).toContain(t('data.tabs.cloudSpace'));
    expect(dataTabLabels()).toEqual(expectedDataTabLabels());

    fireEvent.click(screen.getByTestId('cloud-space-entry-cloud-datasource'));
    await screen.findByTestId('cloud-datasource-detail');
    expect(screen.getByTestId('cloud-space-breadcrumb-current').textContent).toBe(
      t('cloudDatasource.title')
    );
    expect(screen.getByText('本地文件')).toBeTruthy();
    expect(screen.getByText(t('cloudDatasource.ds.selectTitle'))).toBeTruthy();
  });

  it('keeps the data-view tab bar visible when 云数据源 is unconfigured', async () => {
    state = makeState({ configured: false, config: null, groups: [] });
    setupDataBridge();
    useAppStore.getState().navigateToDataTab('cloud_space');
    render(
      <ConfirmDialogProvider>
        <DataViewPage />
      </ConfirmDialogProvider>
    );
    await screen.findByTestId('cloud-space-root-list');
    fireEvent.click(screen.getByTestId('cloud-space-entry-cloud-datasource'));
    await screen.findByTestId('cloud-datasource-open-settings');
    expect(dataTabLabels()).toEqual(expectedDataTabLabels());
    expect(screen.getByText(t('cloudDatasource.emptyConfig'))).toBeTruthy();
    const active = document.querySelector('[data-fixed-tab][data-state="active"]');
    expect(active?.textContent).toContain(t('data.tabs.cloudSpace'));
  });

  it('preserves 云空间 subview and selection when switching to another tab and back', async () => {
    setupDataBridge();
    render(
      <ConfirmDialogProvider>
        <DataViewPage />
      </ConfirmDialogProvider>
    );
    await screen.findByText(t('data.tabs.pipelines'));

    useAppStore.getState().navigateToDataTab('cloud_space');
    await screen.findByTestId('cloud-space-root-list');
    fireEvent.click(screen.getByTestId('cloud-space-entry-cloud-datasource'));
    await screen.findByTestId('cloud-datasource-detail');
    fireEvent.click(await screen.findByText('本地文件'));
    fireEvent.click(await screen.findByText('销售合并'));
    await screen.findByTestId('cloud-datasource-table-form');

    // Switch to another tab, then switch back to 云空间
    fireEvent.click(screen.getByRole('tab', { name: t('data.tabs.pipelines') }));
    await waitFor(() => {
      const panel = screen.getByTestId('cloud-space-panel').closest('[role="tabpanel"]');
      expect(panel?.getAttribute('hidden')).not.toBeNull();
    });

    fireEvent.click(screen.getByRole('tab', { name: t('data.tabs.cloudSpace') }));
    await waitFor(() => {
      const panel = screen.getByTestId('cloud-space-panel').closest('[role="tabpanel"]');
      expect(panel?.getAttribute('hidden')).toBeNull();
    });
    expect(screen.queryByTestId('cloud-space-root-list')).toBeNull();
    expect(screen.getByTestId('cloud-space-breadcrumb-current').textContent).toBe(
      t('cloudDatasource.title')
    );
    expect(screen.getByTestId('cloud-datasource-table-form')).toBeTruthy();
  });

  it('returns to the exact 云空间 › 云数据源 table state after locating a raw table or result table and clicking Back', async () => {
    const rawTable = {
      id: 'raw-1',
      name: '销售原始表',
      groupId: null,
      sourcePath: '/tmp/sales.csv',
      sourceKind: 'csv' as const,
      inputConfig: { sourceKind: 'csv' as const },
      fileCount: 1,
      relatedPipelineNames: [],
      tableName: 'tbl_raw_1',
      rowCount: 10,
      columnCount: 3,
      createdAt: 1,
      updatedAt: 1,
    };
    const resultTable = {
      id: 'out-1',
      name: '销售汇总表',
      groupId: null,
      sourceRawTableId: null,
      tableName: 'tbl_out_1',
      rowCount: 5,
      columnCount: 2,
      relatedPipelineNames: [],
      relatedPipelineIds: [],
      createdAt: 1,
      updatedAt: 1,
    };
    state = makeState({
      groups: [
        {
          ...group,
          tables: [
            ...group.tables,
            {
              reportName: '汇总上报',
              kind: 'result',
              tableId: 'out-1',
              displayName: '销售汇总表',
              status: 'ok',
              nameConfirmed: true,
              rowCount: 5,
              columnCount: 2,
            },
          ],
          entries: [
            ...group.entries,
            {
              id: '汇总上报',
              kind: 'result',
              tableId: 'out-1',
              displayName: '销售汇总表',
              status: 'ok',
            },
          ],
        },
      ],
    });
    const data = new Proxy(
      {},
      {
        get: (_target, prop: string) => {
          if (prop === 'getDashboard') return vi.fn(async () => EMPTY_DASHBOARD);
          if (prop === 'getAppConfig') return vi.fn(async () => ({}));
          if (prop === 'getRawTable') return vi.fn(async () => rawTable);
          if (prop === 'getResultTable') return vi.fn(async () => resultTable);
          if (prop === 'listRawSources') return vi.fn(async () => []);
          if (prop === 'listRawTables') {
            return vi.fn(async () => ({ rawTables: [rawTable], total: 1, groupCounts: {} }));
          }
          if (prop === 'listSchedules') return vi.fn(async () => []);
          if (prop === 'previewRawTable' || prop === 'previewResultTable') {
            return vi.fn(async () => ({
              columns: [],
              columnTypes: [],
              rows: [],
              fileCount: 1,
              limit: 100,
              offset: 0,
              totalRows: 0,
            }));
          }
          return vi.fn(async () => []);
        },
        has: () => true,
      }
    );
    (window as unknown as { electronAPI: unknown }).electronAPI = {
      data,
      cloudDatasource: api,
    };

    render(
      <ConfirmDialogProvider>
        <DataViewPage />
      </ConfirmDialogProvider>
    );
    await screen.findByText(t('data.tabs.pipelines'));

    useAppStore.getState().navigateToDataTab('cloud_space');
    await screen.findByTestId('cloud-space-root-list');
    fireEvent.click(screen.getByTestId('cloud-space-entry-cloud-datasource'));
    await screen.findByTestId('cloud-datasource-detail');
    fireEvent.click(await screen.findByText('本地文件'));
    fireEvent.click(await screen.findByText('销售合并'));
    await screen.findByTestId('cloud-datasource-table-form');

    // Locate raw table -> RawTableEditor -> Back -> returns to 云空间 › 云数据源 with 销售合并 selected
    fireEvent.click(screen.getByTestId('cloud-datasource-locate-table'));
    const rawBackButton = await screen.findByText(t('data.rawTables.editor.backShort'));
    fireEvent.click(rawBackButton);
    await screen.findByTestId('cloud-datasource-table-form');
    expect(screen.getByTestId('cloud-space-breadcrumb-current').textContent).toBe(
      t('cloudDatasource.title')
    );
    expect(screen.getByTestId('cloud-datasource-table-form').textContent).toContain('销售原始表');
    expect(document.querySelector('[data-fixed-tab][data-state="active"]')?.textContent).toContain(
      t('data.tabs.cloudSpace')
    );

    // Switch to result table ref -> locate -> ResultTableEditor -> Back -> returns to 汇总上报 selected
    fireEvent.click(await screen.findByText('汇总上报'));
    expect(screen.getByTestId('cloud-datasource-table-form').textContent).toContain('销售汇总表');
    fireEvent.click(screen.getByTestId('cloud-datasource-locate-table'));
    const resultBackButton = await screen.findByText(t('data.resultTables.editor.back'));
    fireEvent.click(resultBackButton);
    await screen.findByTestId('cloud-datasource-table-form');
    expect(screen.getByTestId('cloud-space-breadcrumb-current').textContent).toBe(
      t('cloudDatasource.title')
    );
    expect(screen.getByTestId('cloud-datasource-table-form').textContent).toContain('销售汇总表');
    expect(document.querySelector('[data-fixed-tab][data-state="active"]')?.textContent).toContain(
      t('data.tabs.cloudSpace')
    );
  });
});

describe('云数据源：新建原始表并自动引用', () => {
  const createdTable = {
    id: 'raw-new',
    name: '销售日报（合并）',
    groupId: null,
    sourcePath: '/tmp/销售日报',
    sourceKind: 'folder' as const,
    inputConfig: { sourceKind: 'folder' as const },
    fileCount: 1,
    relatedPipelineNames: [],
    tableName: 'tbl_raw-new',
    rowCount: 30,
    columnCount: 3,
    createdAt: 1,
    updatedAt: 1,
  };
  const folderScan = {
    sourcePath: '/tmp/销售日报',
    kind: 'folder' as const,
    name: '销售日报',
    sizeBytes: 100,
    sheets: [],
    files: [
      {
        path: '/tmp/销售日报/1月.csv',
        relativePath: '1月.csv',
        kind: 'csv' as const,
        status: 'ready' as const,
        sheetNames: [],
        usedSheet: null,
        rowCount: 30,
        columns: ['门店', '日期', '销售额'],
      },
    ],
    merge: {
      fileCount: 1,
      rowCount: 30,
      filledColumns: [{ name: '门店', missingInFiles: [] as string[] }],
    },
  };

  function setupWizardBridge() {
    const createRawSource = vi.fn(async () => ({
      source: {
        id: 'src-new',
        name: '销售日报',
        sourcePath: '/tmp/销售日报',
        sourceKind: 'folder' as const,
        buildMode: 'folder_merge' as const,
        config: { autoInclude: true },
        memberIds: [createdTable.id],
        createdAt: 1,
        updatedAt: 1,
      },
      tables: [createdTable],
      skipped: [],
    }));
    const data = new Proxy(
      {},
      {
        get: (_target, prop: string) => {
          if (prop === 'getDashboard') {
            return vi.fn(async () => ({
              ...EMPTY_DASHBOARD,
              rawTables: [{ id: 'raw-1', name: '销售原始表' }],
              resultTables: [],
            }));
          }
          if (prop === 'getAppConfig') return vi.fn(async () => ({}));
          if (prop === 'scanRawSource') return vi.fn(async () => folderScan);
          if (prop === 'createRawSource') return createRawSource;
          if (prop === 'listRawSources') return vi.fn(async () => []);
          return vi.fn(async () => []);
        },
        has: () => true,
      }
    );
    const listeners: Array<(next: CloudDatasourceState) => void> = [];
    api.onState.mockImplementation((cb?: (next: CloudDatasourceState) => void) => {
      if (cb) listeners.push(cb);
      return () => {
        if (!cb) return;
        const index = listeners.indexOf(cb);
        if (index >= 0) listeners.splice(index, 1);
      };
    });
    api.addTableRefs.mockImplementation(async (_groupId?: string, _refs?: unknown) => {
      const table = {
        reportName: createdTable.name,
        kind: 'raw' as const,
        tableId: (Array.isArray(_refs) ? _refs[0]?.tableId : undefined) ?? createdTable.id,
        displayName: createdTable.name,
        status: 'ok' as const,
        nameConfirmed: false,
        rowCount: 30,
        columnCount: 3,
      };
      const current = state.groups[0]!;
      state = makeState({
        groups: [
          {
            ...current,
            tables: [...current.tables, table],
            entries: [
              ...current.entries,
              {
                id: table.reportName,
                kind: 'raw',
                tableId: table.tableId,
                displayName: table.displayName,
                status: 'ok',
              },
            ],
          },
        ],
      });
      listeners.forEach((cb) => cb(state));
      return { success: true, state };
    });
    (window as unknown as { electronAPI: unknown }).electronAPI = {
      data,
      selectRawTableSource: async () => ({ path: folderScan.sourcePath, kind: 'folder' }),
      cloudDatasource: api,
    };
    return { createRawSource };
  }

  async function openCreateRawWizard() {
    render(
      <ConfirmDialogProvider>
        <DataViewPage />
      </ConfirmDialogProvider>
    );
    useAppStore.getState().navigateToDataTab('cloud_space');
    await screen.findByTestId('cloud-space-root-list');
    fireEvent.click(screen.getByTestId('cloud-space-entry-cloud-datasource'));
    await screen.findByTestId('cloud-datasource-detail');
    fireEvent.click(await screen.findByText('本地文件'));
    fireEvent.click(screen.getByTestId('cloud-datasource-add-table'));
    await screen.findByTestId('cloud-datasource-table-picker');
    fireEvent.click(screen.getByTestId('cloud-datasource-create-raw-table'));
    await screen.findByTestId('raw-source-wizard');
  }

  it('opens the raw-source wizard from 云数据源 and returns to the picker on cancel', async () => {
    setupWizardBridge();
    await openCreateRawWizard();
    expect(screen.queryByTestId('cloud-space-panel')).toBeNull();
    fireEvent.click(screen.getByText(t('data.rawSources.back')));
    await screen.findByTestId('cloud-space-panel');
    await screen.findByTestId('cloud-datasource-table-picker');
    expect(api.addTableRefs).not.toHaveBeenCalled();
    const active = document.querySelector('[data-fixed-tab][data-state="active"]');
    expect(active?.textContent).toContain(t('data.tabs.cloudSpace'));
  });

  it('binds the created raw table to the selected group and returns to 云空间', async () => {
    const { createRawSource } = setupWizardBridge();
    await openCreateRawWizard();
    fireEvent.click(screen.getByTestId('raw-source-pick-folder'));
    await screen.findByTestId('raw-source-mode-folder_merge');
    fireEvent.click(screen.getByTestId('raw-source-next'));
    fireEvent.click(await screen.findByTestId('raw-source-create'));
    await waitFor(() => expect(createRawSource).toHaveBeenCalled());
    await waitFor(() =>
      expect(api.addTableRefs).toHaveBeenCalledWith('g1', [{ kind: 'raw', tableId: 'raw-new' }])
    );
    await screen.findByTestId('cloud-space-panel');
    expect(screen.queryByTestId('raw-source-wizard')).toBeNull();
    await screen.findByTestId('cloud-datasource-table-form');
    const nameInput = (await screen.findByTestId(
      'cloud-datasource-report-name'
    )) as HTMLInputElement;
    expect(nameInput.value).toBe('销售日报（合并）');
    expect(screen.getByText(t('cloudDatasource.ds.namePending'))).toBeTruthy();
    expect(screen.getAllByText('销售日报（合并）').length).toBeGreaterThan(0);
    const active = document.querySelector('[data-fixed-tab][data-state="active"]');
    expect(active?.textContent).toContain(t('data.tabs.cloudSpace'));
  });
});

describe('云数据源：引用表弹窗分组与已引用', () => {
  const rawGroup = { id: 'rg1', scope: 'raw' as const, name: '销售组', createdAt: 1 };
  const resultGroup = { id: 'og1', scope: 'result' as const, name: '分析组', createdAt: 1 };
  const source = {
    id: 's1',
    name: '经营.xlsx',
    sourcePath: '/data/经营.xlsx',
    sourceKind: 'excel' as const,
    buildMode: 'excel_per_sheet' as const,
    config: { autoInclude: true },
    memberIds: ['t1', 't2'],
    createdAt: 1,
    updatedAt: 1,
  };
  const member = (id: string, name: string) => ({
    id,
    name,
    groupId: 'rg1',
    sourcePath: '/data/经营.xlsx',
    sourceKind: 'excel' as const,
    fileCount: 1,
    tableName: `rawTable_${id}`,
    rowCount: 3,
    columnCount: 2,
    relatedPipelineNames: [] as string[],
    inputConfig: { sourceKind: 'excel' },
    sourceId: 's1',
    memberStatus: 'ok' as const,
    createdAt: 1,
    updatedAt: 1,
  });

  function installPickerData() {
    const dataApi = {
      getDashboard: vi.fn(() =>
        Promise.resolve({
          rawTables: [
            { id: 'raw-1', name: '销售原始表', groupId: 'rg1' },
            member('t1', '经营 / 目标'),
            member('t2', '经营 / 销售'),
            { id: 'raw-2', name: '订单', groupId: 'rg1' },
          ],
          resultTables: [
            {
              id: 'out-1',
              name: '汇总',
              groupId: 'og1',
              sourceRawTableId: null,
              tableName: 'out_1',
              rowCount: 1,
              columnCount: 1,
              relatedPipelineNames: [],
              relatedPipelineIds: [],
              createdAt: 1,
              updatedAt: 1,
            },
          ],
          groups: [rawGroup, resultGroup],
        })
      ),
      listRawSources: vi.fn(() => Promise.resolve([source])),
    };
    (
      window as unknown as { electronAPI: { cloudDatasource: typeof api; data: typeof dataApi } }
    ).electronAPI = { cloudDatasource: api, data: dataApi };
  }

  async function openPicker() {
    render(<CloudSpacePanel initialArea="cloud_datasource" />);
    fireEvent.click(await screen.findByText('本地文件'));
    fireEvent.click(screen.getByTestId('cloud-datasource-add-table'));
    await screen.findByTestId('cloud-datasource-table-picker');
  }

  it('keeps folder and source grouping, marks already-referenced tables, and selects across tabs', async () => {
    installPickerData();
    await openPicker();
    await screen.findByTestId('raw-table-tree');
    expect(screen.getByText('销售组')).toBeTruthy();
    expect(screen.getByTestId('raw-source-group-row').textContent).toContain('经营.xlsx');
    expect(screen.getByText('目标')).toBeTruthy();
    expect(screen.getByText('销售')).toBeTruthy();
    expect(screen.getByText('订单')).toBeTruthy();
    const referenced = screen.getByText('销售原始表').closest('[data-testid="raw-table-tree-row"]');
    expect(referenced?.textContent).toContain(t('cloudDatasource.ds.pickerReferenced'));
    const referencedBox = referenced?.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(referencedBox.disabled).toBe(true);
    const salesGroup = screen
      .getByText('销售组')
      .closest('[data-testid="table-picker-tree-group"]');
    expect(salesGroup?.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(screen.getByText('销售组'));
    expect(salesGroup?.getAttribute('aria-expanded')).toBe('false');
    expect(
      screen.queryByText('订单', { selector: '[data-testid="raw-table-tree-row"]' })
    ).toBeNull();
    fireEvent.click(screen.getByText('销售组'));
    expect(screen.getByText('订单')).toBeTruthy();
    fireEvent.click(screen.getByText('销售原始表'));
    fireEvent.click(screen.getByText('订单'));
    fireEvent.click(screen.getByTestId('table-ref-picker-tab-result'));
    expect(screen.queryByTestId('raw-table-tree')).toBeNull();
    await screen.findByTestId('result-table-tree');
    expect(screen.getByText('分析组')).toBeTruthy();
    expect(screen.getByText('汇总')).toBeTruthy();
    expect(screen.queryByTestId('raw-table-tree-row')).toBeNull();
    fireEvent.click(screen.getByText('汇总'));
    fireEvent.click(screen.getByTestId('cloud-datasource-save-table'));
    await waitFor(() => expect(api.addTableRefs).toHaveBeenCalled());
    const refs = api.addTableRefs.mock.calls[0][1] as Array<{
      kind: string;
      tableId: string;
    }>;
    expect(refs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'raw', tableId: 'raw-2' }),
        expect.objectContaining({ kind: 'result', tableId: 'out-1' }),
      ])
    );
    expect(refs).toHaveLength(2);
    expect(refs.some((item) => item.tableId === 'raw-1')).toBe(false);
  });
});

describe('云数据源状态徽标', () => {
  const listeners: Array<(next: CloudDatasourceState) => void> = [];

  const emit = (patch: Partial<CloudDatasourceState>) => {
    state = makeState({ ...state, ...patch });
    listeners.forEach((cb) => cb(state));
  };

  beforeEach(() => {
    listeners.length = 0;
    api.onState.mockImplementation((cb?: (next: CloudDatasourceState) => void) => {
      if (cb) listeners.push(cb);
      return () => {
        if (!cb) return;
        const index = listeners.indexOf(cb);
        if (index >= 0) listeners.splice(index, 1);
      };
    });
  });

  it('clicking 未连接 connects and then shows 已连接', async () => {
    state = makeState({ status: 'idle' });
    api.connect.mockImplementation(async () => {
      emit({ status: 'connecting', lastError: null });
      emit({ status: 'connected', connectedAt: Date.now(), lastError: null });
      return { success: true, state };
    });
    render(<CloudSpacePanel initialArea="cloud_datasource" />);
    const badge = await screen.findByTestId('cloud-datasource-status');
    expect(badge.textContent).toContain(t('cloudDatasource.status.idle'));
    expect(badge.getAttribute('title')).toBe(t('cloudDatasource.actions.clickToConnect'));
    expect(badge.getAttribute('data-clickable')).toBe('true');
    fireEvent.click(badge);
    await waitFor(() =>
      expect(screen.getByTestId('cloud-datasource-status').textContent).toContain(
        t('cloudDatasource.status.connected')
      )
    );
    expect(api.connect).toHaveBeenCalledTimes(1);
    expect(useAppStore.getState().showSettings).toBe(false);
  });

  it('clicking 未连接 opens Settings → 云空间 and toasts when connect fails', async () => {
    state = makeState({ status: 'idle' });
    api.connect.mockImplementation(async () => {
      emit({ status: 'connecting', lastError: null });
      emit({ status: 'stopped', lastError: 'gateway unreachable' });
      return { success: true, state };
    });
    render(<CloudSpacePanel initialArea="cloud_datasource" />);
    fireEvent.click(await screen.findByTestId('cloud-datasource-status'));
    await waitFor(() => expect(useAppStore.getState().showSettings).toBe(true));
    expect(useAppStore.getState().settingsTab).toBe('cloud-space');
    expect(useAppStore.getState().globalNotice?.type).toBe('error');
    expect(useAppStore.getState().globalNotice?.message).toContain('gateway unreachable');
  });

  it('does not start a new connect when the badge already shows 已连接', async () => {
    state = makeState({ status: 'connected', connectedAt: 1 });
    render(<CloudSpacePanel initialArea="cloud_datasource" />);
    const badge = await screen.findByTestId('cloud-datasource-status');
    expect(badge.textContent).toContain(t('cloudDatasource.status.connected'));
    expect(badge.getAttribute('data-clickable')).toBe('false');
    fireEvent.click(badge);
    expect(api.connect).not.toHaveBeenCalled();
  });
});

describe('云数据源：表搜索框过滤逻辑', () => {
  it('filters tables across groups, auto-expands matched groups, and restores collapsed state when cleared', async () => {
    state = makeState({
      groups: [
        group,
        {
          id: 'g2',
          sourceName: '财务组',
          tables: [
            {
              reportName: '预算汇总',
              kind: 'result',
              tableId: 'out-1',
              displayName: '年度预算明细',
              status: 'ok',
              nameConfirmed: true,
              rowCount: 20,
              columnCount: 4,
            },
            {
              reportName: '进阶加工测试',
              kind: 'raw',
              tableId: 'raw-2',
              displayName: '进阶加工测试',
              status: 'ok',
              nameConfirmed: true,
              rowCount: 15,
              columnCount: 3,
            },
          ],
          entries: [],
          entriesStatus: 'ready',
        },
      ],
    });

    render(<CloudSpacePanel initialArea="cloud_datasource" />);
    const searchInput = (await screen.findByTestId(
      'cloud-datasource-table-search'
    )) as HTMLInputElement;
    expect(searchInput.placeholder).toBe(t('cloudDatasource.ds.searchTablesPlaceholder'));

    // Groups start collapsed by default
    expect(screen.getByText('本地文件')).toBeTruthy();
    expect(screen.getByText('财务组')).toBeTruthy();
    expect(screen.queryByText('销售合并')).toBeNull();
    expect(screen.queryByText('预算汇总')).toBeNull();

    // Searching by reportName auto-expands only matching group and shows matched table
    fireEvent.change(searchInput, { target: { value: '进阶' } });
    expect(screen.queryByText('本地文件')).toBeNull();
    expect(screen.getByText('财务组')).toBeTruthy();
    expect(screen.getByText('进阶加工测试')).toBeTruthy();
    expect(screen.queryByText('预算汇总')).toBeNull();

    // Searching by source displayName also matches
    fireEvent.change(searchInput, { target: { value: '销售原始表' } });
    expect(screen.getByText('本地文件')).toBeTruthy();
    expect(screen.getByText('销售合并')).toBeTruthy();
    expect(screen.queryByText('财务组')).toBeNull();

    // Unmatched query shows empty search state
    fireEvent.change(searchInput, { target: { value: '不存在的表' } });
    expect(screen.getByText(t('cloudDatasource.ds.noMatchingTables'))).toBeTruthy();

    // Clearing restores both groups in their collapsed state
    fireEvent.change(searchInput, { target: { value: '' } });
    expect(screen.getByText('本地文件')).toBeTruthy();
    expect(screen.getByText('财务组')).toBeTruthy();
    expect(screen.queryByText('销售合并')).toBeNull();
    expect(screen.queryByText('预算汇总')).toBeNull();
  });
});
