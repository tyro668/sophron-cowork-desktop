// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import i18n from './i18n-test';
import { useAppStore } from '../../src/renderer/store';
import { CloudSpacePanel } from '../../src/renderer/components/data-view/cloud-space';

vi.mock('../../src/renderer/components/data-view/raw-tables', () => ({
  RawTablePreviewDialog: ({ footer }: { footer?: import('react').ReactNode }) => <>{footer}</>,
}));

const listCloudSpaces = vi.fn();
const listCloudProjects = vi.fn();
const listCloudTables = vi.fn();
const searchCloudTables = vi.fn();
const listCloudDriveFiles = vi.fn();
const saveCloudResource = vi.fn();
const createCloudResource = vi.fn();
const previewCloudDriveFile = vi.fn();

beforeEach(() => {
  useAppStore.setState({
    appConfig: {
      ...useAppStore.getState().appConfig,
      personalAnalysis: { apiOrigin: '', apiKey: '' },
    } as NonNullable<ReturnType<typeof useAppStore.getState>['appConfig']>,
    desktopAuthStatus: { authenticated: false, updatedAt: 1 },
  });
  (window as { electronAPI?: unknown }).electronAPI = {
    data: {
      listCloudSpaces,
      listCloudProjects,
      listCloudTables,
      searchCloudTables,
      listCloudDriveFiles,
      saveCloudResource,
      createCloudResource,
      previewCloudDriveFile,
    },
    auth: { login: vi.fn() },
  };
  listCloudSpaces.mockResolvedValue({ spaces: [{ spaceId: 's1', spaceName: 'Private space' }] });
  listCloudProjects.mockResolvedValue({ projects: [] });
  listCloudTables.mockResolvedValue({
    tables: [],
    page: 1,
    pageSize: 10,
    total: 0,
    hasMore: false,
  });
  searchCloudTables.mockResolvedValue({
    tables: [],
    page: 1,
    pageSize: 10,
    total: 0,
    hasMore: false,
  });
  listCloudDriveFiles.mockResolvedValue({
    files: [],
    page: 1,
    pageSize: 10,
    total: 0,
    hasMore: false,
  });
});
afterEach(cleanup);

function signIn() {
  act(() =>
    useAppStore.getState().setDesktopAuthStatus({
      authenticated: true,
      apiOrigin: 'https://cloud.example',
      updatedAt: 2,
    })
  );
}
function signOut() {
  act(() => useAppStore.getState().setDesktopAuthStatus({ authenticated: false, updatedAt: 3 }));
}

describe('cloud analysis account gate', () => {
  it('shows login when neither an account nor API key is configured', () => {
    render(<CloudSpacePanel initialArea="analysis_space" />);
    expect(listCloudSpaces).not.toHaveBeenCalled();
  });

  it('uses the independent API key configuration while logged out', async () => {
    useAppStore.setState({
      appConfig: {
        ...useAppStore.getState().appConfig,
        personalAnalysis: { apiOrigin: 'https://key.example', apiKey: 'fixed-key' },
      } as NonNullable<ReturnType<typeof useAppStore.getState>['appConfig']>,
    });
    render(<CloudSpacePanel initialArea="analysis_space" />);
    await screen.findByText('Private space');
    expect(listCloudSpaces).toHaveBeenCalledWith({
      apiOrigin: 'https://key.example',
      apiKey: 'fixed-key',
      connectionMode: 'apiKey',
    });
    expect(useAppStore.getState().desktopAuthStatus.authenticated).toBe(false);
  });

  it('loads with the account after login and clears cloud content after logout', async () => {
    render(<CloudSpacePanel initialArea="analysis_space" />);
    signIn();
    await screen.findByText('Private space');
    expect(listCloudSpaces).toHaveBeenCalledWith({
      apiOrigin: 'https://cloud.example',
      connectionMode: 'account',
    });
    signOut();
    expect(screen.queryByText('Private space')).toBeNull();
    expect(screen.getByText(i18n.t('analysisSpace.connectTitle'))).toBeTruthy();
    expect(listCloudSpaces).toHaveBeenCalledTimes(1);
    signIn();
    await waitFor(() => expect(listCloudSpaces).toHaveBeenCalledTimes(2));
  });

  it('reloads under the account and changes the mode badge when the key disconnects', async () => {
    signIn();
    const config = {
      ...useAppStore.getState().appConfig,
      personalAnalysis: { apiOrigin: 'https://key.example', apiKey: 'fixed-key', updatedAt: 1 },
    } as NonNullable<ReturnType<typeof useAppStore.getState>['appConfig']>;
    useAppStore.setState({ appConfig: config });
    listCloudSpaces
      .mockResolvedValueOnce({ spaces: [{ spaceId: 'api', spaceName: 'API private space' }] })
      .mockResolvedValueOnce({
        spaces: [{ spaceId: 'account', spaceName: 'Account private space' }],
      });
    render(<CloudSpacePanel initialArea="analysis_space" />);
    await screen.findByText('API private space');
    expect(screen.getByText(i18n.t('analysisSpace.apiModeBadge'))).toBeTruthy();
    act(() =>
      useAppStore.setState({
        appConfig: {
          ...config,
          personalAnalysis: {
            ...config.personalAnalysis,
            connectionStatus: 'disconnected',
            updatedAt: 2,
          },
        },
      })
    );
    await screen.findByText('Account private space');
    expect(screen.queryByText('API private space')).toBeNull();
    expect(screen.getByText(i18n.t('analysisSpace.accountModeBadge'))).toBeTruthy();
    expect(listCloudSpaces).toHaveBeenLastCalledWith({
      apiOrigin: 'https://cloud.example',
      connectionMode: 'account',
    });
  });

  it('shows the login page when the key disconnects and no account is logged in', async () => {
    const config = {
      ...useAppStore.getState().appConfig,
      personalAnalysis: { apiOrigin: 'https://key.example', apiKey: 'fixed-key', updatedAt: 1 },
    } as NonNullable<ReturnType<typeof useAppStore.getState>['appConfig']>;
    useAppStore.setState({ appConfig: config });
    render(<CloudSpacePanel initialArea="analysis_space" />);
    await screen.findByText('Private space');
    act(() =>
      useAppStore.setState({
        appConfig: {
          ...config,
          personalAnalysis: { ...config.personalAnalysis, connectionStatus: 'disconnected' },
        },
      })
    );
    expect(screen.queryByText('Private space')).toBeNull();
    expect(screen.getByText(i18n.t('analysisSpace.connectTitle'))).toBeTruthy();
    expect(listCloudSpaces).toHaveBeenCalledTimes(1);
  });

  it('replaces cloud content when the account server disconnects and recovers on retry', async () => {
    signIn();
    render(<CloudSpacePanel initialArea="analysis_space" />);
    await screen.findByText('Private space');
    const online = useAppStore.getState().desktopAuthStatus;
    act(() =>
      useAppStore.getState().setDesktopAuthStatus({ ...online, connectionStatus: 'disconnected' })
    );
    expect(screen.getByRole('alert').textContent).toBe(i18n.t('analysisSpace.serverUnavailable'));
    expect(screen.queryByText('Private space')).toBeNull();
    (
      window as unknown as { electronAPI: { auth: { getStatus: unknown } } }
    ).electronAPI.auth.getStatus = vi
      .fn()
      .mockResolvedValue({ ...online, connectionStatus: 'connected' });
    fireEvent.click(screen.getByRole('button', { name: i18n.t('analysisSpace.retryConnection') }));
    await screen.findByText('Private space');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(listCloudSpaces).toHaveBeenCalledTimes(2);
  });

  it('shows the server error page when catalog loading fails over the network', async () => {
    signIn();
    listCloudSpaces.mockRejectedValueOnce(new Error('fetch failed'));
    render(<CloudSpacePanel initialArea="analysis_space" />);
    await screen.findByRole('alert');
    expect(useAppStore.getState().desktopAuthStatus).toMatchObject({
      authenticated: true,
      connectionStatus: 'disconnected',
    });
  });

  it('keeps a missing catalog route separate from account failure and retries it', async () => {
    signIn();
    listCloudSpaces.mockRejectedValueOnce(new Error('Request failed: HTTP 404 ?apiKey=secret'));
    render(<CloudSpacePanel initialArea="analysis_space" />);
    expect((await screen.findByRole('alert')).textContent).toBe(
      i18n.t('analysisSpace.cloudMissing')
    );
    expect(useAppStore.getState().desktopAuthStatus.connectionStatus).not.toBe('disconnected');
    fireEvent.click(screen.getByRole('button', { name: i18n.t('analysisSpace.retryConnection') }));
    await screen.findByText('Private space');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(listCloudSpaces).toHaveBeenCalledTimes(2);
  });

  it('retrieves the analysis catalog on retry even when the signed-in account status endpoint is unavailable', async () => {
    signIn();
    const offline = {
      ...useAppStore.getState().desktopAuthStatus,
      connectionStatus: 'disconnected' as const,
      error: 'Request failed: HTTP 404',
    };
    useAppStore.getState().setDesktopAuthStatus(offline);
    (
      window as unknown as { electronAPI: { auth: { getStatus: unknown } } }
    ).electronAPI.auth.getStatus = vi.fn().mockResolvedValue(offline);
    render(<CloudSpacePanel initialArea="analysis_space" />);
    expect((await screen.findByRole('alert')).textContent).toBe(
      i18n.t('analysisSpace.cloudMissing')
    );
    fireEvent.click(screen.getByRole('button', { name: i18n.t('analysisSpace.retryConnection') }));
    await screen.findByText('Private space');
    expect(listCloudSpaces).toHaveBeenCalledTimes(1);
    expect(useAppStore.getState().desktopAuthStatus.connectionStatus).toBe('disconnected');
  });

  it('ignores a pending catalog response after logout', async () => {
    let resolve!: (value: unknown) => void;
    listCloudSpaces.mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      })
    );
    signIn();
    render(<CloudSpacePanel initialArea="analysis_space" />);
    signOut();
    await act(async () => resolve({ spaces: [{ spaceId: 's1', spaceName: 'Stale space' }] }));
    expect(screen.queryByText('Stale space')).toBeNull();
    expect(listCloudProjects).not.toHaveBeenCalled();
    expect(listCloudSpaces).toHaveBeenCalledTimes(1);
  });

  it('uses unified h-12 flush pane header and DataListTable when a project is selected', async () => {
    listCloudProjects.mockResolvedValue({
      projects: [{ projectId: 'p1', projectName: '经营分析项目' }],
    });
    listCloudTables.mockResolvedValue({
      tables: [
        {
          tableId: 't1',
          tableName: '月度销售表',
          kind: 'analysis',
          rowCount: 120,
          updatedAt: '2026-01-01T00:00:00Z',
        },
      ],
      page: 1,
      pageSize: 10,
      total: 1,
      hasMore: false,
    });
    listCloudDriveFiles.mockResolvedValue({
      files: [{ fileId: 'f1', fileName: '月报.csv', fileType: 'csv', size: 128 }],
      page: 1,
      pageSize: 10,
      total: 1,
      hasMore: false,
    });
    signIn();
    render(<CloudSpacePanel initialArea="analysis_space" />);

    await screen.findByText('Private space');
    const leftHeader = screen.getByTestId('analysis-space-tree-header');
    const rightHeader = screen.getByTestId('analysis-space-content-header');
    expect(leftHeader.className).toContain('h-12');
    expect(rightHeader.className).toContain('h-12');
    expect(screen.getByTestId('cloud-space-breadcrumb-root').textContent).toBe(
      i18n.t('cloudSpace.title')
    );
    expect(screen.getByTestId('cloud-space-breadcrumb-current').textContent).toBe(
      i18n.t('analysisSpace.title')
    );
    expect(screen.queryByTestId('analysis-space-preview')).toBeNull();

    fireEvent.click(screen.getByText('Private space'));
    fireEvent.click(await screen.findByText('经营分析项目'));

    expect(rightHeader.textContent).toContain('经营分析项目');
    expect(screen.getByTestId('analysis-space-preview')).toBeTruthy();
    expect(screen.getByTestId('analysis-space-batch-select')).toBeTruthy();

    const listShell = await screen.findByTestId('cloud-table-list-table');
    expect(listShell.querySelector('table')?.className).toContain('data-list-table-fill');
    expect(screen.getByTestId('data-list-filler')).toBeTruthy();
    expect(screen.getByText('月度销售表')).toBeTruthy();
    const tables = screen.getByRole('tab', { name: i18n.t('analysisSpace.tablesTab') });
    const files = screen.getByRole('tab', { name: i18n.t('analysisSpace.filesTab') });
    expect(tables.getAttribute('aria-selected')).toBe('true');
    expect(tables.closest('.dw-bottom-tabs')).toBeTruthy();
    fireEvent.click(files);
    expect((await screen.findByTestId('cloud-file-list-table')).textContent).toContain('月报.csv');
    expect(files.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('data-list-filler')).toBeTruthy();
    fireEvent.click(tables);
    expect(tables.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('月度销售表')).toBeTruthy();
  });

  it('renders a search row in the left sidebar header and searches tables globally or within the selected project', async () => {
    listCloudProjects.mockResolvedValue({
      projects: [
        { projectId: 'p1', projectName: '经营分析项目' },
        { projectId: 'p2', projectName: '财务项目' },
      ],
    });
    const allTables = [
      {
        tableId: 't1',
        tableName: '月度销售表',
        spaceId: 's1',
        projectId: 'p1',
        kind: 'analysis' as const,
        rowCount: 120,
        updatedAt: '2026-01-01T00:00:00Z',
      },
      {
        tableId: 't2',
        tableName: '库存明细表',
        spaceId: 's1',
        projectId: 'p1',
        kind: 'base' as const,
        rowCount: 80,
        updatedAt: '2026-01-02T00:00:00Z',
      },
    ];
    const filterByKeyword = async (payload: { keyword?: string }) => {
      const keyword = (payload.keyword ?? '').trim().toLowerCase();
      const matched = keyword
        ? allTables.filter((tb) => tb.tableName.toLowerCase().includes(keyword))
        : allTables;
      return {
        tables: matched,
        page: 1,
        pageSize: 10,
        total: matched.length,
        hasMore: false,
      };
    };
    listCloudTables.mockImplementation(filterByKeyword);
    searchCloudTables.mockImplementation(filterByKeyword);

    signIn();
    render(<CloudSpacePanel initialArea="analysis_space" />);

    await screen.findByText('Private space');
    const sidebar = screen.getByTestId('analysis-space-tree');
    const searchInput = screen.getByTestId('analysis-space-table-search') as HTMLInputElement;
    expect(sidebar.contains(searchInput)).toBe(true);
    expect(searchInput.placeholder).toBe(i18n.t('analysisSpace.searchTablesPlaceholder'));

    // Global table search before any project is selected
    fireEvent.change(searchInput, { target: { value: '月度' } });
    await waitFor(() =>
      expect(searchCloudTables).toHaveBeenCalledWith(
        expect.objectContaining({
          keyword: '月度',
          matchField: 'table',
        })
      )
    );
    await screen.findByText('月度销售表');
    expect(screen.queryByText('库存明细表')).toBeNull();

    // Clearing global search returns to the project locator empty state
    fireEvent.change(searchInput, { target: { value: '' } });
    await screen.findByText(i18n.t('analysisSpace.locateTitle'));

    // Selecting a project and searching filters project tables via listCloudTables
    fireEvent.click(screen.getByText('Private space'));
    fireEvent.click(await screen.findByText('经营分析项目'));

    await screen.findByText('月度销售表');
    expect(screen.getByText('库存明细表')).toBeTruthy();

    fireEvent.change(searchInput, { target: { value: '库存' } });
    await waitFor(() =>
      expect(listCloudTables).toHaveBeenCalledWith(
        expect.objectContaining({
          spaceId: 's1',
          projectId: 'p1',
          keyword: '库存',
        })
      )
    );
    await waitFor(() => expect(screen.queryByText('月度销售表')).toBeNull());
    expect(screen.getByText('库存明细表')).toBeTruthy();

    fireEvent.change(searchInput, { target: { value: '不存在的表' } });
    await screen.findByText(i18n.t('analysisSpace.noMatchingTables'));

    fireEvent.change(searchInput, { target: { value: '' } });
    await screen.findByText('月度销售表');
    expect(screen.getByText('库存明细表')).toBeTruthy();
  });
});

describe('analysis space transfer controls', () => {
  const file = {
    fileId: 'f1',
    fileName: 'budget.xlsx',
    extension: 'xlsx',
    fileType: 'excel',
    version: 2,
    sheets: [{ name: 'Main' }, { name: 'Channels' }],
  };
  const page = { page: 1, pageSize: 10, total: 1, hasMore: false };
  const connection = { apiOrigin: 'https://cloud.example', connectionMode: 'account' };
  const project = { spaceId: 's1', projectId: 'p1', folderId: 'folder' };
  beforeEach(async () => {
    vi.clearAllMocks();
    listCloudProjects.mockResolvedValue({ projects: [{ ...project, projectName: 'Retail' }] });
    listCloudTables.mockResolvedValue({
      ...page,
      tables: [
        { tableId: 'a1', tableName: 'Cities', kind: 'analysis', version: 1 },
        { tableId: 'b1', tableName: 'Orders', kind: 'base', version: 3 },
      ],
      total: 2,
    });
    listCloudDriveFiles.mockResolvedValue({ ...page, files: [file] });
    saveCloudResource.mockResolvedValue({ canceled: true });
    signIn();
    render(<CloudSpacePanel initialArea="analysis_space" />);
    fireEvent.click(await screen.findByText('Private space'));
    fireEvent.click(await screen.findByText('Retail'));
    await screen.findByText('Cities');
  });
  function openFiles() {
    fireEvent.click(screen.getByRole('tab', { name: i18n.t('analysisSpace.filesTab') }));
  }
  it('distinguishes versions and exports exactly the selected table or original file', async () => {
    expect(screen.getByText('Cities').closest('tr')?.textContent).toContain(
      i18n.t('analysisSpace.kindAnalysis') + ' · v1'
    );
    expect(screen.getByText('Orders').closest('tr')?.textContent).toContain(
      i18n.t('analysisSpace.kindBase') + ' · v3'
    );
    const button = screen.getByRole('button', { name: i18n.t('analysisSpace.exportCsv') });
    expect(button.hasAttribute('disabled')).toBe(true);
    fireEvent.click(screen.getByText('Cities'));
    await act(async () => {
      fireEvent.click(button);
    });
    expect(saveCloudResource).toHaveBeenCalledWith({
      ...connection,
      kind: 'table',
      tableId: 'a1',
      tableName: 'Cities',
    });
    openFiles();
    fireEvent.click(await screen.findByText('budget.xlsx'));
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: i18n.t('analysisSpace.downloadOriginal') })
      );
    });
    expect(saveCloudResource).toHaveBeenLastCalledWith({
      ...connection,
      kind: 'file',
      spaceId: 's1',
      projectId: 'p1',
      fileId: 'f1',
      fileName: 'budget.xlsx',
    });
    expect(createCloudResource).not.toHaveBeenCalled();
  });
  it('selects the second worksheet in the original preview dialog', async () => {
    previewCloudDriveFile.mockResolvedValue({ file, sheetName: 'Main', preview: {} });
    openFiles();
    fireEvent.click(await screen.findByText('budget.xlsx'));
    fireEvent.click(screen.getByTestId('analysis-space-preview'));
    const channels = await screen.findByRole('button', { name: 'Channels' });
    previewCloudDriveFile.mockResolvedValue({ file, sheetName: 'Channels', preview: {} });
    await act(async () => {
      fireEvent.click(channels);
    });
    expect(previewCloudDriveFile).toHaveBeenLastCalledWith({
      ...connection,
      fileId: 'f1',
      spaceId: 's1',
      projectId: 'p1',
      sheetName: 'Channels',
    });
    expect(channels.getAttribute('aria-pressed')).toBe('true');
  });
  it.each(['file', 'table'])(
    'creates only a new %s and reloads both lists after confirmation',
    async (kind) => {
      if (kind === 'file') openFiles();
      const label = i18n.t(
        kind === 'file' ? 'analysisSpace.uploadFile' : 'analysisSpace.publishBase'
      );
      fireEvent.click(screen.getByRole('button', { name: label }));
      const dialog = within(screen.getByRole('dialog', { name: label }));
      const choose = dialog.getByLabelText(i18n.t('analysisSpace.localSource'));
      const button = dialog.getByRole('button', { name: label });
      fireEvent.change(choose, { target: { files: [new File(['bytes'], 'invalid.txt')] } });
      expect(button.hasAttribute('disabled')).toBe(true);
      const data = new Uint8Array([65, 10, 48, 10]);
      fireEvent.change(choose, { target: { files: [new File([data], 'original.csv')] } });
      const name = kind === 'file' ? 'other.csv' : 'Other';
      fireEvent.change(dialog.getByRole('textbox'), { target: { value: name } });
      let resolve!: (value: unknown) => void;
      createCloudResource.mockImplementationOnce(
        () =>
          new Promise((done) => {
            resolve = done;
          })
      );
      listCloudDriveFiles.mockClear();
      listCloudTables.mockClear();
      fireEvent.click(button);
      await waitFor(() => expect(createCloudResource).toHaveBeenCalledTimes(1));
      expect(createCloudResource).toHaveBeenCalledWith({
        ...connection,
        ...project,
        kind,
        name,
        bytes: data,
      });
      expect(listCloudDriveFiles).not.toHaveBeenCalled();
      expect(button.hasAttribute('disabled')).toBe(true);
      await act(async () => resolve({ id: 'new', name, version: 1 }));
      expect(listCloudDriveFiles).toHaveBeenCalledTimes(1);
      expect(listCloudTables).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('dialog', { name: label })).toBeNull();
    }
  );
});
