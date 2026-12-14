import { ChatToScriptDialog } from './components/chat-script/ChatToScriptDialog';
import { Suspense, lazy, useEffect, useRef, useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useWatchLmbpCatalog } from './features/config/lmbp-catalog';
import { useAppStore } from './store';
import {
  useActiveSessionId,
  useSettings,
  useSystemDarkMode,
  useSettingsState,
  useMainView,
  useConfigModalState,
  useGlobalNotice,
  useSandboxSetupState,
  useSandboxSyncStatus,
  usePendingDialogs,
} from './store/selectors';
import { useIPC } from './hooks/useIPC';
import { useWindowSize } from './hooks/useWindowSize';
import { Sidebar } from './components/Sidebar';
import { WelcomeView } from './components/WelcomeView';
import { PermissionDialog } from './components/PermissionDialog';
import { SudoPasswordDialog } from './components/SudoPasswordDialog';
import { Titlebar } from './components/Titlebar';
import { SandboxSetupDialog } from './components/SandboxSetupDialog';
import { SandboxSyncToast } from './components/SandboxSyncToast';
import { GlobalNoticeToast } from './components/GlobalNoticeToast';
import { PanelErrorBoundary } from './components/PanelErrorBoundary';
import { ConfirmDialogProvider } from './components/ConfirmDialog';
import { WorkspaceRoute } from './hooks/use-workspace-title';
import type { AppConfig } from './types';
import type { GlobalNoticeAction } from './store';

const ChatView = lazy(() =>
  import('./components/ChatView').then((module) => ({ default: module.ChatView }))
);
const ContextPanel = lazy(() =>
  import('./components/ContextPanel').then((module) => ({ default: module.ContextPanel }))
);
const ConfigModal = lazy(() =>
  import('./components/ConfigModal').then((module) => ({ default: module.ConfigModal }))
);
const SettingsPanel = lazy(() =>
  import('./components/SettingsPanel').then((module) => ({ default: module.SettingsPanel }))
);
const DataView = lazy(() =>
  import('./components/DataView').then((module) => ({ default: module.DataView }))
);
const CloudSpaceView = lazy(() =>
  import('./components/CloudSpaceView').then((module) => ({ default: module.CloudSpaceView }))
);
const SkillsView = lazy(() =>
  import('./components/SkillsView').then((module) => ({ default: module.SkillsView }))
);
const ScriptPackageWorkbench = lazy(() =>
  import('./components/scripts/script-package-workbench').then((module) => ({
    default: module.ScriptPackageWorkbench,
  }))
);
const AutomationView = lazy(() =>
  import('./components/AutomationView').then((module) => ({ default: module.AutomationView }))
);

function MainPanelFallback() {
  return <div className="app-main-panel h-full min-h-0 flex-1" />;
}

function ContextPanelFallback() {
  return (
    <div
      className="hidden w-80 shrink-0 border-l border-border-subtle bg-background xl:block"
      aria-hidden="true"
    />
  );
}

type KeepAliveMainRouteId = 'chat' | 'data' | 'cloud-space' | 'skills' | 'automation';
type MainPanelRouteId = KeepAliveMainRouteId;
type ActiveMainRouteId = MainPanelRouteId | 'welcome';

const isMacPlatform = typeof window !== 'undefined' && window.electronAPI?.platform === 'darwin';

const KEEP_ALIVE_MAIN_ROUTES = new Set<KeepAliveMainRouteId>([
  'chat',
  'data',
  'cloud-space',
  'skills',
  'automation',
]);

function isKeepAliveMainRoute(routeId: ActiveMainRouteId): routeId is KeepAliveMainRouteId {
  return KEEP_ALIVE_MAIN_ROUTES.has(routeId as KeepAliveMainRouteId);
}

function App() {
  const { t } = useTranslation();
  // --- Store state via selectors (each subscription is minimally scoped) ---
  const activeSessionId = useActiveSessionId();
  const settings = useSettings();
  const systemDarkMode = useSystemDarkMode();
  const { showSettings } = useSettingsState();
  const mainView = useMainView();
  const { showConfigModal, isConfigured, appConfig } = useConfigModalState();
  useWatchLmbpCatalog(
    Boolean(
      appConfig?.configSets?.some((set) => set.provider === 'lmbp') ||
      appConfig?.provider === 'lmbp'
    )
  );
  const globalNotice = useGlobalNotice();
  const { progress: sandboxSetupProgress, isComplete: isSandboxSetupComplete } =
    useSandboxSetupState();
  const sandboxSyncStatus = useSandboxSyncStatus();
  const { pendingPermission, pendingSudoPassword } = usePendingDialogs();

  // Actions are still pulled directly from the store
  const setShowConfigModal = useAppStore((s) => s.setShowConfigModal);
  const setIsConfigured = useAppStore((s) => s.setIsConfigured);
  const setAppConfig = useAppStore((s) => s.setAppConfig);
  const clearGlobalNotice = useAppStore((s) => s.clearGlobalNotice);
  const newTaskNonce = useAppStore((s) => s.newTaskNonce);
  const setSandboxSetupComplete = useAppStore((s) => s.setSandboxSetupComplete);
  const setShowSettings = useAppStore((s) => s.setShowSettings);
  useEffect(() => {
    if (!showSettings) return;
    const close = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        !event.defaultPrevented &&
        !document.querySelector(
          '[role="alertdialog"], [role="dialog"], [role="menu"], [role="listbox"]'
        )
      )
        setShowSettings(false);
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [showSettings, setShowSettings]);
  const setContextPanelCollapsed = useAppStore((s) => s.setContextPanelCollapsed);
  const scriptEditor = useAppStore((s) => s.scriptEditor);
  const closeScriptEditor = useAppStore((s) => s.closeScriptEditor);

  const { listSessions, isElectron } = useIPC();
  const { width } = useWindowSize();
  const initialized = useRef(false);
  const [mountedMainRouteIds, setMountedMainRouteIds] = useState<Set<KeepAliveMainRouteId>>(
    () => new Set()
  );

  useEffect(() => {
    // Only run once on mount
    if (initialized.current) return;
    initialized.current = true;

    if (isElectron) {
      listSessions();
    }
  }, [isElectron, listSessions]);

  useEffect(() => {
    document.title = t('common.appName');
  }, [t]);

  // Apply theme to document root
  useEffect(() => {
    const effectiveTheme =
      settings.theme === 'system' ? (systemDarkMode ? 'dark' : 'light') : settings.theme;

    if (effectiveTheme === 'light') {
      document.documentElement.classList.add('light');
    } else {
      document.documentElement.classList.remove('light');
    }
  }, [settings.theme, systemDarkMode]);

  // Apply accent color family — mint is the stylesheet default (no attribute); lavender/lake/orange/rose set data-accent-theme
  useEffect(() => {
    const accent = settings.accentTheme;
    if (accent && accent !== 'mint') {
      document.documentElement.setAttribute('data-accent-theme', accent);
    } else {
      document.documentElement.removeAttribute('data-accent-theme');
    }
  }, [settings.accentTheme]);

  useEffect(() => {
    setContextPanelCollapsed(width < 1100);
  }, [width, setContextPanelCollapsed]);

  // Handle config save
  const handleConfigSave = useCallback(
    async (newConfig: Partial<AppConfig>) => {
      if (!isElectron) {
        return;
      }

      const result = await window.electronAPI.config.save(newConfig);
      if (result.success) {
        setIsConfigured(Boolean(result.config?.isConfigured));
        setAppConfig(result.config);
      }
    },
    [isElectron, setIsConfigured, setAppConfig]
  );

  // Handle config modal close
  const handleConfigClose = useCallback(() => {
    setShowConfigModal(false);
  }, [setShowConfigModal]);

  // Handle sandbox setup complete
  const handleSandboxSetupComplete = useCallback(() => {
    setSandboxSetupComplete(true);
  }, [setSandboxSetupComplete]);

  const handleGlobalNoticeAction = useCallback(
    (action: GlobalNoticeAction) => {
      if (action === 'open_api_settings') {
        setShowConfigModal(true);
      }
      clearGlobalNotice();
    },
    [clearGlobalNotice, setShowConfigModal]
  );

  // Determine if we should show the sandbox setup dialog
  // Show if there's progress and setup is not complete
  const showSandboxSetup = sandboxSetupProgress && !isSandboxSetupComplete;
  const activeMainRouteId: ActiveMainRouteId =
    mainView === 'chat' ? (activeSessionId ? 'chat' : 'welcome') : mainView;

  // The script editor page belongs to the view it was opened from; leaving it closes it.
  const scriptEditorRouteRef = useRef<string | null>(null);
  useEffect(() => {
    if (!scriptEditor) {
      scriptEditorRouteRef.current = null;
      return;
    }
    if (scriptEditorRouteRef.current === null) scriptEditorRouteRef.current = activeMainRouteId;
    else if (scriptEditorRouteRef.current !== activeMainRouteId) closeScriptEditor();
  }, [activeMainRouteId, scriptEditor, closeScriptEditor]);

  useEffect(() => {
    if (!isKeepAliveMainRoute(activeMainRouteId)) return;

    setMountedMainRouteIds((current) => {
      if (current.has(activeMainRouteId)) return current;
      return new Set([...current, activeMainRouteId]);
    });
  }, [activeMainRouteId]);

  const mainPanelRoutes = [
    {
      id: 'skills' as MainPanelRouteId,
      name: 'SkillsView',
      resetKey: 'skills',
      mounted: activeMainRouteId === 'skills' || mountedMainRouteIds.has('skills'),
      element: <SkillsView />,
    },
    {
      id: 'automation' as MainPanelRouteId,
      name: 'AutomationView',
      resetKey: 'automation',
      mounted: activeMainRouteId === 'automation' || mountedMainRouteIds.has('automation'),
      element: <AutomationView isActive={activeMainRouteId === 'automation'} />,
    },
    {
      id: 'chat' as MainPanelRouteId,
      name: 'ChatView',
      resetKey: activeSessionId || 'chat',
      mounted:
        !!activeSessionId && (activeMainRouteId === 'chat' || mountedMainRouteIds.has('chat')),
      element: (
        <ChatView
          contextPanel={
            <PanelErrorBoundary
              name="ContextPanel"
              resetKey={activeSessionId || 'context'}
              fallback={<ContextPanelFallback />}
            >
              <Suspense fallback={<ContextPanelFallback />}>
                <ContextPanel />
              </Suspense>
            </PanelErrorBoundary>
          }
        />
      ),
    },
    {
      id: 'data' as MainPanelRouteId,
      name: 'DataView',
      resetKey: 'data',
      mounted: activeMainRouteId === 'data' || mountedMainRouteIds.has('data'),
      element: <DataView />,
    },
    {
      id: 'cloud-space' as MainPanelRouteId,
      name: 'CloudSpaceView',
      resetKey: 'cloud-space',
      mounted: activeMainRouteId === 'cloud-space' || mountedMainRouteIds.has('cloud-space'),
      element: <CloudSpaceView />,
    },
  ];

  return (
    <ConfirmDialogProvider>
      <div className="h-full w-full min-h-0 flex flex-col overflow-hidden bg-background text-text-primary">
        {/* Windows / Linux: the titlebar (drag region + window controls) reserves a full-width
            row above both the sidebar and the main column. macOS keeps its overlay strip. */}
        {!isMacPlatform && <Titlebar />}
        <div className="flex-1 w-full min-h-0 flex">
          {/* Sidebar - flush to the window edge; its top row is the macOS drag zone */}
          <PanelErrorBoundary name="Sidebar" fallback={<div className="w-0" />}>
            <Sidebar />
          </PanelErrorBoundary>

          {/* Right column: slim drag strip over the main area + content row */}
          <div className="relative flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
            {isMacPlatform && <Titlebar />}

            <div className="flex-1 min-h-0 flex overflow-hidden">
              {/* Main Content Area */}
              <main className="app-main-panel relative flex-1 min-h-0 min-w-0 flex flex-col overflow-hidden">
                {showSettings && (
                  <div className="absolute inset-0 z-30 flex bg-background">
                    <PanelErrorBoundary name="SettingsPanel" fallback={<MainPanelFallback />}>
                      <Suspense fallback={<MainPanelFallback />}>
                        <WorkspaceRoute.Provider value="settings">
                          <SettingsPanel onClose={() => setShowSettings(false)} />
                        </WorkspaceRoute.Provider>
                      </Suspense>
                    </PanelErrorBoundary>
                  </div>
                )}
                <div hidden={showSettings} className={showSettings ? 'hidden' : 'contents'}>
                  {/* Keep the originating page mounted, but remove its native window drag
                      regions while the editor covers it. A higher z-index alone cannot do that. */}
                  {mainPanelRoutes
                    .filter((route) => route.mounted)
                    .map((route) => (
                      <div
                        key={route.id}
                        className={
                          !scriptEditor && activeMainRouteId === route.id
                            ? 'flex h-full min-h-0 w-full'
                            : 'hidden'
                        }
                      >
                        <PanelErrorBoundary
                          name={route.name}
                          resetKey={route.resetKey}
                          fallback={<MainPanelFallback />}
                        >
                          <Suspense fallback={<MainPanelFallback />}>
                            <WorkspaceRoute.Provider value={route.id}>
                              {route.element}
                            </WorkspaceRoute.Provider>
                          </Suspense>
                        </PanelErrorBoundary>
                      </div>
                    ))}

                  {activeMainRouteId === 'welcome' && <WelcomeView key={newTaskNonce} />}
                  {scriptEditor && (
                    <div className="app-main-panel titlebar-no-drag absolute inset-0 z-20 flex min-h-0">
                      <PanelErrorBoundary
                        name="ScriptPackageWorkbench"
                        resetKey={String(scriptEditor.nonce)}
                        fallback={<MainPanelFallback />}
                      >
                        <Suspense fallback={<MainPanelFallback />}>
                          <ScriptPackageWorkbench
                            key={scriptEditor.nonce}
                            target={scriptEditor}
                            onClose={closeScriptEditor}
                          />
                        </Suspense>
                      </PanelErrorBoundary>
                    </div>
                  )}
                  <ChatToScriptDialog />
                </div>
              </main>
            </div>
          </div>
        </div>

        {/* Permission Dialog */}
        {pendingPermission && (
          <PermissionDialog key={pendingPermission.toolUseId} permission={pendingPermission} />
        )}

        {/* Sudo Password Dialog */}
        {pendingSudoPassword && <SudoPasswordDialog request={pendingSudoPassword} />}

        {/* Config Modal */}
        <PanelErrorBoundary name="ConfigModal" fallback={null}>
          <Suspense fallback={null}>
            <ConfigModal
              isOpen={showConfigModal}
              onClose={handleConfigClose}
              onSave={handleConfigSave}
              initialConfig={appConfig}
              isFirstRun={!isConfigured}
            />
          </Suspense>
        </PanelErrorBoundary>

        {/* Sandbox Setup Dialog */}
        {showSandboxSetup && (
          <SandboxSetupDialog
            progress={sandboxSetupProgress}
            onComplete={handleSandboxSetupComplete}
          />
        )}

        {/* Sandbox Sync Toast */}
        <SandboxSyncToast status={sandboxSyncStatus} />

        <GlobalNoticeToast
          notice={globalNotice}
          onDismiss={clearGlobalNotice}
          onAction={handleGlobalNoticeAction}
        />
      </div>
    </ConfirmDialogProvider>
  );
}

export default App;
