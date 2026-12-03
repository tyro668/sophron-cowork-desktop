import { useState, useEffect } from 'react';
import {
  X,
  Settings,
  Plug,
  Package,
  Shield,
  Wifi,
  AlertCircle,
  Globe,
  Keyboard,
  BrainCircuit,
  Cloud,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useWindowSize } from '../hooks/useWindowSize';
import { RemoteControlPanel } from './RemoteControlPanel';
import { useAppStore } from '../store';
import { SettingsAPI } from './settings/SettingsAPI';
import { SettingsSandbox } from './settings/SettingsSandbox';
import { SettingsConnectors } from './settings/SettingsConnectors';
import { SettingsSkills } from './settings/SettingsSkills';
import { SettingsGeneral } from './settings/SettingsGeneral';
import { SettingsLogs } from './settings/SettingsLogs';
import { SettingsMemory } from './settings/SettingsMemory';
import { SettingsCloudSpace } from './settings/SettingsCloudSpace';
import { SettingsShortcuts } from './settings/SettingsShortcuts';

export type SettingsTabId =
  | 'api'
  | 'connectors'
  | 'skills'
  | 'memory'
  | 'cloud-space'
  | 'remote'
  | 'sandbox'
  | 'logs'
  | 'general'
  | 'shortcuts';

interface SettingsPanelProps {
  onClose: () => void;
  initialTab?: SettingsTabId;
}

type TabId = SettingsTabId;

const VALID_TABS = new Set<TabId>([
  'api',
  'connectors',
  'skills',
  'memory',
  'cloud-space',
  'remote',
  'sandbox',
  'logs',
  'general',
  'shortcuts',
]);

export function SettingsPanel({ onClose, initialTab = 'api' }: SettingsPanelProps) {
  const { t } = useTranslation();
  const { width } = useWindowSize();
  const compactSidebar = width < 760;
  // Read settingsTab from store at mount time so external navigation (nav-server)
  // takes effect even before this component mounts.
  const storeTab = useAppStore((s) => s.settingsTab);
  const setSettingsTab = useAppStore((s) => s.setSettingsTab);
  const resolvedInitial =
    storeTab && VALID_TABS.has(storeTab as TabId) ? (storeTab as TabId) : initialTab;

  const [activeTab, setActiveTab] = useState<TabId>(resolvedInitial);
  // Track which tabs have been viewed at least once (for lazy loading)
  const [viewedTabs, setViewedTabs] = useState<Set<TabId>>(new Set([resolvedInitial]));

  // Consume the store signal and apply tab in one effect
  useEffect(() => {
    if (storeTab && VALID_TABS.has(storeTab as TabId)) {
      setActiveTab(storeTab as TabId);
      setSettingsTab(null);
    }
  }, [storeTab, setSettingsTab]);

  // Mark tab as viewed when it becomes active
  useEffect(() => {
    setViewedTabs((prev) => (prev.has(activeTab) ? prev : new Set([...prev, activeTab])));
  }, [activeTab]);

  const tabs: Array<{
    id: TabId;
    label: string;
    description: string;
    icon: typeof Settings;
    group: string;
  }> = [
    {
      id: 'api' as TabId,
      group: 'models',
      label: t('settings.apiSettings'),
      description: t('settings.apiSettingsDesc'),
      icon: Settings,
    },
    {
      id: 'connectors' as TabId,
      group: 'models',
      label: t('settings.connectors'),
      description: t('settings.connectorsDesc'),
      icon: Plug,
    },
    {
      id: 'skills' as TabId,
      group: 'models',
      label: t('settings.skills'),
      description: t('settings.skillsDesc'),
      icon: Package,
    },
    {
      id: 'memory' as TabId,
      group: 'data',
      label: t('settings.memory'),
      description: t('settings.memoryDesc'),
      icon: BrainCircuit,
    },
    {
      id: 'cloud-space' as TabId,
      group: 'data',
      label: t('settings.cloudSpace', 'Cloud Space'),
      description: t('settings.cloudSpaceDesc'),
      icon: Cloud,
    },
    {
      id: 'remote' as TabId,
      group: 'collab',
      label: t('settings.remote'),
      description: t('settings.remoteDesc'),
      icon: Wifi,
    },
    {
      id: 'sandbox' as TabId,
      group: 'app',
      label: t('settings.sandbox'),
      description: t('settings.sandboxDesc'),
      icon: Shield,
    },
    {
      id: 'logs' as TabId,
      group: 'app',
      label: t('settings.logs'),
      description: t('settings.logsDesc'),
      icon: AlertCircle,
    },
    {
      id: 'general' as TabId,
      group: 'app',
      label: t('settings.general'),
      description: t('settings.generalDesc'),
      icon: Globe,
    },
    {
      id: 'shortcuts' as TabId,
      group: 'app',
      label: t('settings.shortcuts'),
      description: t('settings.shortcutList.description'),
      icon: Keyboard,
    },
  ];
  const tabGroups = [
    { id: 'models', label: t('settings.groups.models') },
    { id: 'data', label: t('settings.groups.data') },
    { id: 'collab', label: t('settings.groups.collab') },
    { id: 'app', label: t('settings.groups.app') },
  ];

  const activeTabMeta = tabs.find((tab) => tab.id === activeTab) ?? tabs[0];
  const isWorkspaceTab =
    activeTab === 'api' ||
    activeTab === 'connectors' ||
    activeTab === 'skills' ||
    activeTab === 'memory';

  return (
    <div
      data-testid="settings-modal-panel"
      className="flex h-full w-full overflow-hidden bg-background"
    >
      {/* 左侧分组导航栏（顶部标题直接内嵌，组间以细分隔线区分） */}
      <aside
        className={`${compactSidebar ? 'w-14' : 'w-52 lg:w-56'} flex flex-shrink-0 flex-col border-r border-border-subtle bg-background-secondary`}
      >
        {!compactSidebar && (
          <div className="flex shrink-0 items-center px-4 pb-2.5 pt-5">
            <h2 className="text-[15px] font-semibold leading-snug text-text-primary">
              {t('settings.title')}
            </h2>
          </div>
        )}

        <nav
          aria-label={t('settings.title')}
          className={`min-h-0 flex-1 overflow-y-auto ${compactSidebar ? 'space-y-1 p-1.5 pt-3' : 'px-2.5 pb-4'}`}
        >
          {tabGroups.map((group, groupIndex) => (
            <div key={group.id}>
              {groupIndex > 0 && (
                <div
                  aria-hidden="true"
                  className={
                    compactSidebar
                      ? 'my-1.5 border-t border-border-subtle'
                      : 'mx-1.5 my-2.5 border-t border-border-subtle'
                  }
                />
              )}
              {!compactSidebar && (
                <div className="px-2.5 pb-1.5 pt-1 text-[11.5px] font-medium text-text-muted">
                  {group.label}
                </div>
              )}
              <div className="space-y-0.5">
                {tabs
                  .filter((tab) => tab.group === group.id)
                  .map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      aria-current={activeTab === tab.id ? 'page' : undefined}
                      title={compactSidebar ? tab.label : undefined}
                      className={`flex w-full items-center rounded-lg text-left transition-colors ${
                        compactSidebar ? 'h-9 justify-center p-0' : 'h-9 gap-2.5 px-2.5'
                      } ${
                        activeTab === tab.id
                          ? 'bg-accent-muted font-medium text-accent'
                          : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary'
                      }`}
                    >
                      <tab.icon className="h-4 w-4 flex-shrink-0" />
                      {!compactSidebar && (
                        <span className="min-w-0 flex-1 truncate text-[13px]">{tab.label}</span>
                      )}
                    </button>
                  ))}
              </div>
            </div>
          ))}
        </nav>
      </aside>

      {/* 右侧内容区（右上角固定关闭按钮 + 统一页头） */}
      <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-background">
        <button
          type="button"
          onClick={onClose}
          aria-label={t('common.close')}
          className="absolute right-4 top-3.5 z-20 flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary"
        >
          <X className="h-4 w-4" />
        </button>

        {/* 全高工作台型设置页：模型配置、MCP 连接器、技能、记忆 */}
        <div
          className={
            isWorkspaceTab ? 'flex min-h-0 flex-1 flex-col overflow-hidden' : 'hidden'
          }
          hidden={!isWorkspaceTab}
        >
          {isWorkspaceTab && (
            <header className="shrink-0 px-6 pb-4 pr-14 pt-6">
              <h2 className="text-[20px] font-semibold leading-tight tracking-tight text-text-primary">
                {activeTabMeta.label}
              </h2>
              <p className="mt-1 text-[13px] leading-5 text-text-muted">
                {activeTabMeta.description}
              </p>
            </header>
          )}

          <div className="min-h-0 flex-1 px-6 pb-6">
            <div className={activeTab === 'api' ? 'h-full' : 'hidden'}>
              {viewedTabs.has('api') && <SettingsAPI />}
            </div>
            <div className={activeTab === 'connectors' ? 'h-full' : 'hidden'}>
              {viewedTabs.has('connectors') && (
                <SettingsConnectors isActive={activeTab === 'connectors'} />
              )}
            </div>
            <div
              className={
                activeTab === 'skills'
                  ? 'flex h-full min-h-0 flex-col overflow-hidden rounded-lg border border-border-subtle bg-surface'
                  : 'hidden'
              }
            >
              {viewedTabs.has('skills') && <SettingsSkills isActive={activeTab === 'skills'} />}
            </div>
            <div className={activeTab === 'memory' ? 'h-full' : 'hidden'}>
              {viewedTabs.has('memory') && <SettingsMemory />}
            </div>
          </div>
        </div>

        {/* 列表分组型设置页：通用、云空间、远程控制、沙盒、日志、快捷键 */}
        <div
          className={
            isWorkspaceTab
              ? 'hidden'
              : 'settings-content flex-1 overflow-y-auto overflow-x-hidden px-6 pb-8 pt-6 lg:px-10'
          }
          hidden={isWorkspaceTab}
        >
          <div
            className={`mx-auto w-full min-w-0 ${
              activeTab === 'remote' ? 'max-w-[860px]' : 'max-w-[760px]'
            }`}
          >
            {!isWorkspaceTab && (
              <header className="mb-6 pr-10">
                <h2 className="text-[20px] font-semibold leading-tight tracking-tight text-text-primary">
                  {activeTabMeta.label}
                </h2>
                <p className="mt-1 text-[13px] leading-5 text-text-muted">
                  {activeTabMeta.description}
                </p>
              </header>
            )}

            <div className={activeTab === 'cloud-space' ? '' : 'hidden'}>
              {viewedTabs.has('cloud-space') && <SettingsCloudSpace />}
            </div>
            <div className={activeTab === 'remote' ? '' : 'hidden'}>
              {viewedTabs.has('remote') && (
                <RemoteControlPanel isActive={activeTab === 'remote'} />
              )}
            </div>
            <div className={activeTab === 'sandbox' ? '' : 'hidden'}>
              {viewedTabs.has('sandbox') && <SettingsSandbox />}
            </div>
            <div className={activeTab === 'logs' ? '' : 'hidden'}>
              {viewedTabs.has('logs') && <SettingsLogs isActive={activeTab === 'logs'} />}
            </div>
            <div className={activeTab === 'general' ? '' : 'hidden'}>
              {viewedTabs.has('general') && <SettingsGeneral />}
            </div>
            <div className={activeTab === 'shortcuts' ? '' : 'hidden'}>
              {viewedTabs.has('shortcuts') && <SettingsShortcuts />}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
