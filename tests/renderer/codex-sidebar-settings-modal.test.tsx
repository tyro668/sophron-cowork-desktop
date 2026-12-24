// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ConfirmDialogProvider } from '../../src/renderer/components/ConfirmDialog';
import {
  Sidebar,
  isOpenSettingsShortcut,
  isSearchTasksShortcut,
} from '../../src/renderer/components/Sidebar';
import { ChatHeader } from '../../src/renderer/components/chat/ChatHeader';
import { Titlebar } from '../../src/renderer/components/Titlebar';
import { SettingsPanel } from '../../src/renderer/components/SettingsPanel';
import { Dialog } from '../../src/renderer/components/ui';
import { desktopClient } from '../../src/renderer/features/desktop/api/desktop-client';
import { useAppStore } from '../../src/renderer/store';
import { updateClient } from '../../src/renderer/features/update/api/update-client';
import type { AppUpdateState } from '../../src/shared/contracts';

beforeEach(() => {
  vi.spyOn(desktopClient, 'platform').mockReturnValue('darwin');
  useAppStore.setState({
    mainView: 'chat',
    sidebarCollapsed: false,
    showSettings: false,
    settingsTab: null,
    scriptEditor: null,
    activeSessionId: 'sess-1',
    sessions: [
      {
        id: 'sess-1',
        title: '验证导航改版',
        status: 'idle',
        mountedPaths: [],
        allowedTools: [],
        memoryEnabled: false,
        cwd: '/workspace/demo',
        createdAt: 1,
        updatedAt: 2,
      },
      {
        id: 'sess-2',
        title: '周报自动化',
        status: 'idle',
        mountedPaths: [],
        allowedTools: [],
        memoryEnabled: false,
        cwd: '/workspace/analytics',
        createdAt: 3,
        updatedAt: 4,
      },
    ],
    sessionStates: {
      'sess-2': {
        messages: [
          {
            id: 'msg-2',
            sessionId: 'sess-2',
            role: 'assistant',
            content: [{ type: 'text', text: '已生成季度销售异常归因报告并导出结果表。' }],
            timestamp: 10,
          },
        ],
        traceSteps: [],
        activeTurn: null,
        pendingTurns: [],
        queuedTurns: [],
        partialMessage: '',
        partialThinking: '',
        executionClock: { startAt: null, endAt: null },
        liveToolOutputs: {},
        lastActivityAt: null,
        contextWindow: 0,
      },
    },
    projects: [],
    isConfigured: true,
    desktopAuthStatus: {
      authenticated: true,
      updatedAt: 1,
      connectionStatus: 'connected',
      user: {
        userId: 'u-1',
        username: 'richer',
        displayName: 'richer ji',
      },
      aiCredits: {
        availableCredits: 1280,
        quotaCredits: 1280,
        usedCredits: 0,
      },
    },
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Codex activity rail, search modal & Settings modal layout', () => {
  it.each(['darwin', 'win32'] as const)(
    '%s only shows an available update above Settings and installs it with a single click',
    async (platform) => {
      vi.mocked(desktopClient.platform).mockReturnValue(platform);
      vi.spyOn(updateClient, 'isAvailable').mockReturnValue(true);
      vi.spyOn(updateClient, 'getState').mockResolvedValue({
        currentVersion: '1.0.0',
        status: 'not-available',
      });
      const events = vi.spyOn(updateClient, 'onState').mockReturnValue(vi.fn());
      const next: AppUpdateState = {
        currentVersion: '1.0.0',
        availableVersion: '1.0.1',
        status: 'available',
        installer: platform === 'darwin' ? 'dmg' : 'exe',
      };
      const download = vi
        .spyOn(updateClient, 'checkAndInstall')
        .mockResolvedValue({ ...next, status: 'downloaded' });
      const install = vi
        .spyOn(updateClient, 'installDownloaded')
        .mockResolvedValue({ ...next, status: 'installing' });
      render(
        <ConfirmDialogProvider>
          <Sidebar />
        </ConfirmDialogProvider>
      );
      expect(screen.queryByTestId('rail-update')).toBeNull();
      const notify = events.mock.calls[0][0];
      act(() => notify(next));
      const update = screen.getByTestId('rail-update');
      expect(update.nextElementSibling).toBe(screen.getByTestId('rail-settings'));
      fireEvent.click(update);
      expect(download).toHaveBeenCalledOnce();
      await waitFor(() => expect(install).toHaveBeenCalledOnce());
      expect(screen.queryByRole('dialog')).toBeNull();
      fireEvent.click(update);
      expect(install).toHaveBeenCalledOnce();
    }
  );

  it('macOS: keeps collapsed toggle and search clickable above ChatHeader drag region and opens search modal on click', async () => {
    const { container } = render(
      <ConfirmDialogProvider>
        <Sidebar />
        <ChatHeader title="验证导航改版" isElectron={false} />
      </ConfirmDialogProvider>
    );

    const sidebarEl = screen.getByTestId('app-sidebar');
    const toolbarControls = screen.getByTestId('mac-task-toolbar-controls');
    const macToggle = screen.getByTestId('mac-task-sidebar-toggle');
    const macSearch = screen.getByTestId('mac-task-search-toggle');
    const chatHeader = container.querySelector('.glass-panel-header') as HTMLElement;

    expect(toolbarControls.contains(macToggle)).toBe(true);
    expect(toolbarControls.contains(macSearch)).toBe(true);
    expect(toolbarControls.className).toContain('titlebar-no-drag');
    expect(toolbarControls.className).toContain('fixed');
    // Portaled to document.body AFTER ChatHeader in DOM order so Electron draggable regions cannot shadow it
    expect(
      chatHeader.compareDocumentPosition(toolbarControls) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();

    // The jade rail is distinct from the neutral task panel on both layouts.
    const expandedRail = screen.getByTestId('sidebar-activity-rail');
    const taskPanel = screen.getByTestId('sidebar-task-panel');
    const macTitlebarRow = screen.getByTestId('mac-sidebar-titlebar-row');
    expect(expandedRail.className).toContain('jade-rail');
    expect(expandedRail.className).toContain('w-20');
    expect(taskPanel.className).toContain('bg-background-secondary');
    expect(taskPanel.className).toContain('border-r border-border-muted');
    expect(taskPanel.contains(macTitlebarRow)).toBe(true);

    // Left rail icons show visible labels underneath (任务 / 自动化 / 数据) and hover tooltips
    const tasksBtn = screen.getByTestId('rail-nav-tasks');
    const automationBtn = screen.getByTestId('rail-nav-automation');
    const dataBtn = screen.getByTestId('rail-nav-data');
    expect(tasksBtn.querySelector('.lucide-list-todo')).toBeTruthy();
    expect(tasksBtn.textContent).toMatch(/任务|Tasks/);
    expect(automationBtn.textContent).toMatch(/自动化|Automations/);
    expect(dataBtn.textContent).toMatch(/数据|Data/);
    fireEvent.mouseEnter(tasksBtn);
    expect(screen.getByRole('tooltip').textContent).toMatch(/任务|Tasks/);
    fireEvent.mouseLeave(tasksBtn);
    expect(screen.queryByRole('tooltip')).toBeNull();

    fireEvent.mouseEnter(dataBtn);
    expect(screen.getByRole('tooltip').textContent).toMatch(/数据|Data/);
    fireEvent.mouseLeave(dataBtn);

    // Expanded: new task button lives in the task panel, not duplicated in the top bar
    expect(screen.queryByTestId('mac-task-new-button')).toBeNull();

    // Collapsing completely removes the secondary task panel and shows the top-bar new-task icon button
    fireEvent.click(macToggle);
    expect(useAppStore.getState().sidebarCollapsed).toBe(true);
    expect(screen.queryByTestId('sidebar-task-panel')).toBeNull();
    const macNewBtn = screen.getByTestId('mac-task-new-button');
    expect(toolbarControls.contains(macNewBtn)).toBe(true);
    fireEvent.click(macNewBtn);
    await waitFor(() => {
      expect(useAppStore.getState().activeSessionId).toBeNull();
      expect(useAppStore.getState().mainView).toBe('chat');
    });
    const rail = sidebarEl.querySelector('[data-testid="sidebar-activity-rail"]') as HTMLElement;
    expect(rail).toBeTruthy();
    expect(rail.className).toContain('jade-rail');
    expect(screen.getByTestId('mac-sidebar-rail-drag-row').className).toContain('titlebar-drag');
    expect(screen.getByTestId('rail-personal-settings-trigger').textContent).toContain('RJ');

    // Clicking toggle again while in ChatView re-expands the task panel
    fireEvent.click(screen.getByTestId('mac-task-sidebar-toggle'));
    expect(useAppStore.getState().sidebarCollapsed).toBe(false);
    expect(screen.getByTestId('sidebar-task-panel')).toBeTruthy();

    // Collapse again and verify search button still opens the Search Modal Dialog
    fireEvent.click(screen.getByTestId('mac-task-sidebar-toggle'));
    expect(useAppStore.getState().sidebarCollapsed).toBe(true);
    fireEvent.click(screen.getByTestId('mac-task-search-toggle'));
    const dialogInput = await screen.findByTestId('sidebar-search-dialog-input');
    expect(screen.getByTestId('sidebar-search-dialog')).toBeTruthy();

    // Search for a phrase that ONLY exists inside sess-2's assistant message body
    fireEvent.change(dialogInput, { target: { value: '季度销售异常归因' } });

    await waitFor(() => {
      expect(screen.getByText('周报自动化')).toBeTruthy();
      expect(screen.getByText(/季度销售异常归因/)).toBeTruthy();
    });

    // Pressing Enter jumps to the matched session and closes the search modal
    fireEvent.keyDown(dialogInput, { key: 'Enter' });
    await waitFor(() => {
      expect(useAppStore.getState().activeSessionId).toBe('sess-2');
      expect(screen.queryByTestId('sidebar-search-dialog')).toBeNull();
    });
  });

  it('Windows/Linux: positions task controls above the task list below the system titlebar', async () => {
    vi.spyOn(desktopClient, 'platform').mockReturnValue('win32');

    render(
      <ConfirmDialogProvider>
        <Titlebar />
        <Sidebar />
      </ConfirmDialogProvider>
    );

    const winToggle = screen.getByTestId('win-task-sidebar-toggle');
    const winSearch = screen.getByTestId('win-task-search-toggle');
    const toolbar = screen.getByTestId('win-task-toolbar-controls');
    expect(toolbar.className).toContain('titlebar-no-drag');
    expect(toolbar.contains(winToggle)).toBe(true);
    expect(toolbar.contains(winSearch)).toBe(true);
    expect(screen.queryByTestId('win-task-new-button')).toBeNull();

    fireEvent.click(winToggle);
    const winNewBtn = screen.getByTestId('win-task-new-button');
    expect(toolbar.contains(winNewBtn)).toBe(true);
    fireEvent.click(winNewBtn);
    await waitFor(() => {
      expect(useAppStore.getState().activeSessionId).toBeNull();
    });

    fireEvent.click(winSearch);
    expect(await screen.findByTestId('sidebar-search-dialog')).toBeTruthy();
  });

  it('identifies the configured data service before authorization', async () => {
    useAppStore.setState({
      desktopAuthStatus: {
        authenticated: false,
        dataOnly: true,
        apiOrigin: 'https://data.example:8443',
        updatedAt: 0,
      },
    });
    render(
      <ConfirmDialogProvider>
        <Sidebar />
      </ConfirmDialogProvider>
    );
    const trigger = screen.getByTestId('rail-personal-settings-trigger');
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    fireEvent.click(trigger);
    const menu = await screen.findByTestId('sidebar-personal-menu');
    expect(menu.textContent).toContain('https://data.example:8443');
  });

  it('does not show model credits for a data-only account', async () => {
    useAppStore.setState({
      desktopAuthStatus: { ...useAppStore.getState().desktopAuthStatus, dataOnly: true },
    });
    render(
      <ConfirmDialogProvider>
        <Sidebar />
      </ConfirmDialogProvider>
    );
    const trigger = screen.getByTestId('rail-personal-settings-trigger');
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    fireEvent.click(trigger);
    const menu = await screen.findByTestId('sidebar-personal-menu');
    expect(menu.textContent).toContain('richer ji');
    expect(menu.textContent).not.toMatch(/1,280|AI credits|AI 积分/i);
  });

  it('opens personal settings menu with account info, theme, settings (⌘,), and logout', async () => {
    render(
      <ConfirmDialogProvider>
        <Sidebar />
      </ConfirmDialogProvider>
    );

    const trigger = screen.getByTestId('rail-personal-settings-trigger');
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    fireEvent.click(trigger);

    const menu = await screen.findByTestId('sidebar-personal-menu');
    expect(menu.textContent).toContain('richer ji');
    expect(menu.textContent).toContain('1,280');
    expect(menu.textContent).toContain('⌘,');

    const settingsItem = screen.getByRole('menuitem', { name: /设置|Settings/i });
    fireEvent.click(settingsItem);

    expect(useAppStore.getState().showSettings).toBe(true);
    expect(useAppStore.getState().mainView).toBe('chat');
    expect(screen.queryByTestId('sidebar-task-panel')).toBeNull();
    expect(screen.getByTestId('sidebar-activity-rail')).toBeTruthy();
  });

  it('supports Cmd+, / Ctrl+, for settings and Cmd+K / Ctrl+K for search', () => {
    const base = {
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      repeat: false,
    };
    expect(isOpenSettingsShortcut({ ...base, key: ',', metaKey: true }, true)).toBe(true);
    expect(isOpenSettingsShortcut({ ...base, key: ',', ctrlKey: true }, false)).toBe(true);
    expect(isSearchTasksShortcut({ ...base, key: 'k', metaKey: true }, true)).toBe(true);
    expect(isSearchTasksShortcut({ ...base, key: 'K', ctrlKey: true }, false)).toBe(true);
    expect(isSearchTasksShortcut({ ...base, key: 'k', metaKey: true, shiftKey: true }, true)).toBe(
      false
    );
  });

  it('renders SettingsPanel inside a modal dialog and includes the 技能 tab', () => {
    const onClose = vi.fn();
    render(
      <ConfirmDialogProvider>
        <Dialog open={true} onOpenChange={() => onClose()} ariaLabel="Settings">
          <SettingsPanel onClose={onClose} initialTab="skills" />
        </Dialog>
      </ConfirmDialogProvider>
    );

    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByTestId('settings-modal-panel')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^技能$|^Skills$/i })).toBeTruthy();

    // Switching to General shows the unified page header and grouped section cards
    fireEvent.click(screen.getByRole('button', { name: /^通用$|^General$/i }));
    expect(screen.getByRole('heading', { level: 2, name: /^通用$|^General$/i })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 3, name: /^外观$|^Appearance$/i })).toBeTruthy();

    // Switching to Shortcuts renders its items under the unified page header without duplicating headings
    fireEvent.click(screen.getByRole('button', { name: /^快捷键$|^Shortcuts$/i }));
    expect(
      screen.getAllByRole('heading', { level: 2, name: /^快捷键$|^Shortcuts$/i })
    ).toHaveLength(1);
  });
});
