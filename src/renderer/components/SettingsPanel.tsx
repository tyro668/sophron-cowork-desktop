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

  useEffect(() => {
    if (storeTab && VALID_TABS.has(storeTab as TabId)) {
      setActiveTab(storeTab as TabId);
      setSettingsTab(null);
    }
  }, [storeTab, setSettingsTab]);

  useEffect(() => {
    setViewedTabs((prev) => (prev.has(activeTab) ? prev : new Set([...prev, activeTab])));
  }, [activeTab]);

  const tabs: Array<{
    id: TabId;
    label: string;
    icon: typeof Settings;
    group: string;
  }> = [
    {
      id: 'api' as TabId,
      group: 'models',
      label: t('settings.apiSettings'),
      icon: Settings,
    },
    {
      id: 'connectors' as TabId,
      group: 'models',
      label: t('settings.connectors'),
      icon: Plug,
    },
    {
      id: 'skills' as TabId,
      group: 'models',
      label: t('settings.skills'),
      icon: Package,
    },
    {
      id: 'memory' as TabId,
      group: 'data',
      label: t('settings.memory'),
      icon: BrainCircuit,
    },
    {
      id: 'cloud-space' as TabId,
      group: 'data',
      label: t('settings.cloudSpace', 'Cloud Space'),
      icon: Cloud,
    },
    {
      id: 'remote' as TabId,
      group: 'collab',
      label: t('settings.remote'),
      icon: Wifi,
    },
    {
      id: 'sandbox' as TabId,
      group: 'app',
      label: t('settings.sandbox'),
      icon: Shield,
    },
    {
      id: 'logs' as TabId,
      group: 'app',
      label: t('settings.logs'),
      icon: AlertCircle,
    },
    {
      id: 'general' as TabId,
      group: 'app',
      label: t('settings.general'),
      icon: Globe,
    },
    {
      id: 'shortcuts' as TabId,
      group: 'app',
      label: t('settings.shortcuts'),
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
    activeTab === 'memory' ||
    activeTab === 'remote';

  return (
    <div
      data-testid="settings-modal-panel"
      className="flex h-full w-full overflow-hidden bg-surface"
    >
      {/* 左侧分组导航栏：与右侧共享 48px 顶栏基线，导航项贴边 36px 行高 */}
      <aside
        className={`${compactSidebar ? 'w-12' : 'w-48 lg:w-52'} flex flex-shrink-0 flex-col border-r border-border-subtle bg-background`}
      >
        <div className="flex h-12 shrink-0 items-center border-b border-border-subtle px-3">
          {!compactSidebar && (
            <span className="truncate text-[13.5px] font-semibold text-text-primary">
              {t('settings.title')}
            </span>
          )}
        </div>

        <nav aria-label={t('settings.title')} className="min-h-0 flex-1 overflow-y-auto">
          {tabGroups.map((group, groupIndex) => (
            <div key={group.id}>
              {!compactSidebar && (
                <div
                  className={`flex h-9 items-center px-3 text-[11px] font-medium text-text-muted ${
                    groupIndex > 0 ? 'border-t border-border-subtle' : ''
                  }`}
                >
                  {group.label}
                </div>
              )}
              {compactSidebar && groupIndex > 0 && (
                <div aria-hidden="true" className="border-t border-border-subtle" />
              )}
              <div>
                {tabs
                  .filter((tab) => tab.group === group.id)
                  .map((tab) => {
                    const active = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveTab(tab.id)}
                        aria-current={active ? 'page' : undefined}
                        title={compactSidebar ? tab.label : undefined}
                        className={`flex h-9 w-full items-center rounded-none text-left transition-colors ${
                          compactSidebar ? 'justify-center px-0' : 'gap-2.5 px-3'
                        } ${
                          active
                            ? 'bg-accent-muted font-medium text-accent shadow-[inset_2px_0_0_var(--color-accent)]'
                            : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary'
                        }`}
                      >
                        <tab.icon className="h-3.5 w-3.5 flex-shrink-0" />
                        {!compactSidebar && (
                          <span className="min-w-0 flex-1 truncate text-[12.5px]">{tab.label}</span>
                        )}
                      </button>
                    );
                  })}
              </div>
            </div>
          ))}
        </nav>
      </aside>

      {/* 右侧内容区：48px 贴边标题栏 + 贴边无卡片内容画布 */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-surface">
        <header className="flex h-12 shrink-0 items-stretch justify-between border-b border-border-subtle bg-surface">
          <h2 className="flex min-w-0 flex-1 items-center truncate px-4 text-[14px] font-semibold text-text-primary">
            {activeTabMeta.label}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="inline-flex h-full w-12 shrink-0 items-center justify-center rounded-none border-l border-border-subtle text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* 全高工作台型设置页：模型配置、MCP 连接器、技能、记忆、远程控制 */}
        <div
          className={
            isWorkspaceTab ? 'flex min-h-0 flex-1 flex-col overflow-hidden' : 'hidden'
          }
          hidden={!isWorkspaceTab}
        >
          <div className={activeTab === 'api' ? 'h-full min-h-0 flex-1' : 'hidden'}>
            {viewedTabs.has('api') && <SettingsAPI />}
          </div>
          <div className={activeTab === 'connectors' ? 'h-full min-h-0 flex-1' : 'hidden'}>
            {viewedTabs.has('connectors') && (
              <SettingsConnectors isActive={activeTab === 'connectors'} />
            )}
          </div>
          <div
            className={
              activeTab === 'skills'
                ? 'flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-surface'
                : 'hidden'
            }
          >
            {viewedTabs.has('skills') && <SettingsSkills isActive={activeTab === 'skills'} />}
          </div>
          <div className={activeTab === 'memory' ? 'h-full min-h-0 flex-1' : 'hidden'}>
            {viewedTabs.has('memory') && <SettingsMemory />}
          </div>
          <div className={activeTab === 'remote' ? 'h-full min-h-0 flex-1 overflow-y-auto' : 'hidden'}>
            {viewedTabs.has('remote') && <RemoteControlPanel isActive={activeTab === 'remote'} />}
          </div>
        </div>

        {/* 贴边平铺配置页：通用、云空间、沙盒、日志、快捷键 */}
        <div
          className={
            isWorkspaceTab
              ? 'hidden'
              : 'ui-config-flush min-h-0 flex-1 overflow-y-auto overflow-x-hidden bg-surface'
          }
          hidden={isWorkspaceTab}
        >
          <div className={activeTab === 'cloud-space' ? '' : 'hidden'}>
            {viewedTabs.has('cloud-space') && <SettingsCloudSpace />}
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
  );
}
