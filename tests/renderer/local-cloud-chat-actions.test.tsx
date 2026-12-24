// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, afterEach, vi, it, expect } from 'vitest';
import type { ComponentProps } from 'react';
import i18n from './i18n-test';
import { ChatComposerForm } from '../../src/renderer/components/chat/ChatComposerForm';
import { AnalysisSpaceSidebar } from '../../src/renderer/components/data-view/analysis-space/AnalysisSpaceSidebar';
import { AnalysisSpaceUnconnectedState } from '../../src/renderer/components/data-view/analysis-space/AnalysisSpaceUnconnectedState';
import { AnalysisSpaceContentList } from '../../src/renderer/components/data-view/analysis-space/AnalysisSpaceContentList';
const t = (key: string) => String(i18n.t(key));
const click = (el: HTMLElement) => fireEvent.click(el);
const title = (key: string) => screen.getByTitle(t(key));
const btn = (key: string) => screen.getByRole('button', { name: t(key) }) as HTMLButtonElement;
const change = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
beforeEach(async () => {
  await i18n.changeLanguage('zh');
  vi.stubGlobal('electronAPI', {});
  vi.stubGlobal(
    'fetch',
    vi.fn(() => {
      throw Error('No external requests');
    })
  );
});
afterEach(() => {
  cleanup();
  expect(fetch).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});
function mount() {
  const p = {
    prompt: '总数',
    modelLabel: '选择测试模型',
    hasSelectedModel: true,
    hasConfiguredModel: false,
    pastedImages: [],
    attachedFiles: [],
    attachedCloudTables: [],
    queuedTurns: [
      { turnId: 'first', prompt: '销售', mode: 'queue', content: [] },
      { turnId: 'last', prompt: '库存', mode: 'steer', content: [] },
    ],
    textareaRef: { current: null },
    isComposingRef: { current: false },
    skillMentions: {
      handlePromptKeyDown: vi.fn(),
      handlePromptChange: vi.fn(),
      insertMentionTrigger: vi.fn(),
      filteredSkills: [],
      selectedSkills: [],
    },
    onQueueSetMode: vi.fn(),
    onQueueUpdate: vi.fn(),
    onQueueReorder: vi.fn(),
    onQueueRemove: vi.fn(),
    onStop: vi.fn(),
    onSubmit: vi.fn((e) => e?.preventDefault()),
    onModelButtonClick: vi.fn(),
    onFileSelect: vi.fn(),
    onRemoveImage: vi.fn(),
    onRemoveFile: vi.fn(),
    onRemoveCloudTable: vi.fn(),
  };
  const view = (extra: Record<string, unknown>) => (
    <ChatComposerForm
      {...({ ...p, ...extra } as unknown as ComponentProps<typeof ChatComposerForm>)}
    />
  );
  const r = render(view({}));
  return { p, update: (x: Record<string, unknown>) => r.rerender(view(x)) };
}
it('W20 队列调整、切换和删除只指向该轮，首尾边界不越界', () => {
  const { p } = mount();
  const [one, two] = screen.getAllByRole('listitem');
  const action = (el: HTMLElement, key: string) => within(el).getByTitle(t('chat.queue.' + key));
  click(action(one, 'actionMoveDown'));
  click(action(two, 'actionMoveUp'));
  expect(p.onQueueReorder.mock.calls).toEqual([
    ['first', 'down'],
    ['last', 'up'],
  ]);
  expect((action(one, 'actionMoveUp') as HTMLButtonElement).disabled).toBe(true);
  expect((action(two, 'actionMoveDown') as HTMLButtonElement).disabled).toBe(true);
  click(action(two, 'queueTooltip'));
  click(action(one, 'steerTooltip'));
  expect(p.onQueueSetMode.mock.calls).toEqual([
    ['last', 'queue'],
    ['first', 'steer'],
  ]);
  click(action(two, 'actionRemove'));
  expect(p.onQueueRemove).toHaveBeenCalledWith('last');
  expect(p.onSubmit).not.toHaveBeenCalled();
});
it('W21 排队消息取消、空白拦截和修改；退队后丢弃未提交编辑', () => {
  const { p, update } = mount();
  const tray = within(screen.getByTestId('queued-turns-tray'));
  const edit = () => click(tray.getAllByTitle(t('chat.queue.actionEdit'))[0]);
  edit();
  change(tray.getByRole('textbox'), ' ');
  expect(btn('chat.queue.save').disabled).toBe(true);
  click(btn('chat.queue.cancel'));
  expect(p.onQueueUpdate).not.toHaveBeenCalled();
  edit();
  change(tray.getByRole('textbox'), '  实收  ');
  click(btn('chat.queue.save'));
  expect(p.onQueueUpdate.mock.calls).toEqual([['first', '实收']]);
  edit();
  update({ queuedTurns: p.queuedTurns.slice(1) });
  expect(tray.queryByRole('textbox')).toBeNull();
  expect(p.onSubmit).not.toHaveBeenCalled();
});
it('W22 排队编辑时输入法 Esc 不丢草稿', () => {
  const { p } = mount();
  const tray = within(screen.getByTestId('queued-turns-tray'));
  click(tray.getAllByTitle(t('chat.queue.actionEdit'))[1]);
  const input = tray.getByRole('textbox');
  change(input, '盘点');
  fireEvent.keyDown(input, { key: 'Escape', isComposing: true });
  expect(tray.getByRole('textbox')).toBe(input);
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(p.onQueueUpdate).toHaveBeenCalledWith('last', '盘点');
});
it('W23 附件、模型、技能、停止、发送分流；提交中不能新增附件', () => {
  const { p, update } = mount();
  click(title('welcome.attachFiles'));
  click(title('welcome.mentionSkill'));
  click(screen.getByTitle(p.modelLabel));
  expect(p.onFileSelect).toHaveBeenCalledOnce();
  expect(p.skillMentions.insertMentionTrigger).toHaveBeenCalledOnce();
  expect(p.onModelButtonClick).toHaveBeenCalledOnce();
  const input = screen.getByRole('textbox');
  change(input, '试算');
  expect(p.skillMentions.handlePromptChange).toHaveBeenCalledOnce();
  fireEvent.compositionStart(input);
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(p.onSubmit).not.toHaveBeenCalled();
  fireEvent.compositionEnd(input);
  fireEvent.keyDown(input, { key: 'Enter' });
  click(title('chat.sendMessage'));
  expect(p.onSubmit).toHaveBeenCalledTimes(2);
  update({ canStop: true, isSubmitting: true });
  click(title('chat.stop'));
  expect(p.onStop).toHaveBeenCalledOnce();
  for (const k of ['welcome.attachFiles', 'welcome.mentionSkill', 'chat.sendMessage'])
    expect((title(k) as HTMLButtonElement).disabled).toBe(true);
});
it('W24 图像、本地文件和云表删除互不串号，不触发发送', () => {
  const { p, update } = mount();
  update({
    pastedImages: [{ url: 'data:image/png;base64,' }],
    attachedFiles: [{ path: '/tmp/a', name: '订单' }],
    attachedCloudTables: [{ id: 'b', tableName: '门店' }],
  });
  const form = screen.getByRole('textbox').closest('form')!;
  const [image, file, table] = Array.from(form.querySelectorAll('button')).filter(
    (el) => !el.closest('ul')
  );
  click(table);
  click(image);
  click(file);
  for (const spy of [p.onRemoveCloudTable, p.onRemoveImage, p.onRemoveFile])
    expect(spy.mock.calls).toEqual([[0]]);
  expect(p.onSubmit).not.toHaveBeenCalled();
});
it.each([true, false])('W30 云空间不可达 %s 时，重试、连接和设置互不替代', (serverUnavailable) => {
  const p = {
    serverUnavailable,
    loginBusy: false,
    loadingCatalog: false,
    retryingConnection: false,
    onLogin: vi.fn(),
    onOpenSettings: vi.fn(),
    onRetryConnection: vi.fn(),
  };
  const r = render(<AnalysisSpaceUnconnectedState {...p} />);
  const key = serverUnavailable ? 'analysisSpace.retryConnection' : 'analysisSpace.startConnect';
  click(btn(key));
  click(btn(serverUnavailable ? 'analysisSpace.cloudSettings' : 'analysisSpace.configureApiKey'));
  expect(p.onLogin).toHaveBeenCalledTimes(+!serverUnavailable);
  expect(p.onRetryConnection).toHaveBeenCalledTimes(+serverUnavailable);
  expect(p.onOpenSettings).toHaveBeenCalledOnce();
  r.rerender(<AnalysisSpaceUnconnectedState {...p} loginBusy retryingConnection />);
  expect(btn(key).disabled).toBe(true);
});
it('W31 空间树查找与同名项目定位只返回对应空间组合', async () => {
  const pair = { spaceId: 'west', projectId: 'one' };
  const s = {
    usesStoredConnection: false,
    loadingCatalog: false,
    spaces: [
      { spaceId: 'east', spaceName: '华东' },
      { spaceId: 'west', spaceName: '西部' },
    ],
    projectsBySpace: {
      east: [{ projectId: 'one', projectName: '销售' }],
      west: [{ projectId: 'one', projectName: '销售' }],
    },
    expandedSpaceIds: ['east', 'west'],
    loadingProjectsBySpace: {},
    selectedProject: null,
    tableSearchQuery: '',
    onRefreshProject: vi.fn(),
    onSelectProject: vi.fn(),
    onBackToRoot: vi.fn(),
    onTableSearchChange: vi.fn(),
    onToggleSpace: vi.fn(),
    onOpenSettings: vi.fn(),
    onRefreshCatalog: vi.fn(),
  };
  render(
    <AnalysisSpaceSidebar {...(s as unknown as ComponentProps<typeof AnalysisSpaceSidebar>)} />
  );
  click(screen.getByText('西部'));
  expect(s.onToggleSpace).toHaveBeenCalledWith('west');
  click(screen.getAllByText('销售')[1]);
  expect(s.onSelectProject).toHaveBeenCalledWith(pair);
  change(document.querySelector('input')!, '金额');
  expect(s.onTableSearchChange).toHaveBeenCalledWith('金额');
  click(screen.getByTestId('cloud-space-breadcrumb-root'));
  expect(s.onBackToRoot).toHaveBeenCalledOnce();
  await act(async () => {
    fireEvent.pointerDown(screen.getByTestId('analysis-space-more'), { button: 0, ctrlKey: false });
  });
  click(await screen.findByText(t('data.actions.refresh')));
  expect(s.onRefreshCatalog).toHaveBeenCalledOnce();
  expect(s.onRefreshProject).not.toHaveBeenCalled();
});
it.each(['tables', 'files'])(
  'W32 %s 列表行、选择、全选、翻页、预览、批量及切页互不串对象',
  async (tab) => {
    const file = { fileId: 'f', fileName: '门店.csv', fileSize: 2 },
      table = { tableId: 't', tableName: '订单', kind: 'base', rowCount: 2 };
    const page = { total: 3, hasMore: true };
    const files = tab === 'files';
    const s = {
      listTab: tab,
      selectedProject: { spaceId: 'west', projectId: 'one' },
      tables: [table],
      driveFiles: [file],
      batchSelectMode: true,
      selectedFiles: [file],
      selectedFileIdSet: new Set(['f']),
      selectedTables: [table],
      selectedTableIdSet: new Set(['t']),
      singleSelectedTable: table,
      singleSelectedFile: file,
      tableSearchQuery: '',
      tablePageInfo: page,
      driveFilePageInfo: page,
      allVisibleFilesSelected: true,
      allVisibleTablesSelected: true,
      onLoadMoreTables: vi.fn(),
      onLoadMoreFiles: vi.fn(),
      onPreviewFile: vi.fn(),
      onPreviewTable: vi.fn(),
      onSelectTableRow: vi.fn(),
      onSelectFileRow: vi.fn(),
      onToggleAllVisibleFiles: vi.fn(),
      onToggleAllVisibleTables: vi.fn(),
      onToggleBatchSelectMode: vi.fn(),
      onListTabChange: vi.fn(),
      onStartProjectLookup: vi.fn(),
    };
    const props = s as unknown as ComponentProps<typeof AnalysisSpaceContentList>;
    const r = render(<AnalysisSpaceContentList {...props} />);
    const label = files ? file.fileName : table.tableName;
    click(screen.getByText(label));
    click(screen.getByLabelText(label));
    expect((files ? s.onSelectFileRow : s.onSelectTableRow).mock.calls).toEqual(
      files ? [['f'], ['f']] : [['t'], ['t']]
    );
    expect(files ? s.onSelectTableRow : s.onSelectFileRow).not.toHaveBeenCalled();
    click(screen.getByTestId('analysis-space-preview'));
    expect(files ? s.onPreviewFile : s.onPreviewTable).toHaveBeenCalledWith(files ? file : table);
    click(screen.getByTestId('analysis-space-batch-select'));
    expect(s.onToggleBatchSelectMode).toHaveBeenCalledOnce();
    click(btn(files ? 'analysisSpace.loadMoreFiles' : 'analysisSpace.loadMoreTables'));
    expect(files ? s.onLoadMoreFiles : s.onLoadMoreTables).toHaveBeenCalledOnce();
    const dest = screen.getByRole('tab', {
      name: t(files ? 'analysisSpace.tablesTab' : 'analysisSpace.filesTab'),
    });
    click(dest);
    expect(s.onListTabChange).toHaveBeenCalledWith(files ? 'tables' : 'files');
    click(
      screen.getByLabelText(
        t(files ? 'analysisSpace.selectAllFiles' : 'analysisSpace.selectAllTables')
      )
    );
    expect(files ? s.onToggleAllVisibleFiles : s.onToggleAllVisibleTables).toHaveBeenCalledOnce();
    r.rerender(<AnalysisSpaceContentList {...props} showListLocator />);
    click(btn('analysisSpace.loadList'));
    expect(s.onStartProjectLookup).toHaveBeenCalledOnce();
  }
);
