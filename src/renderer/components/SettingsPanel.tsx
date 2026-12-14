import './settings/personal-settings.css';
import { useWorkspaceTitle } from '../hooks/use-workspace-title';
import { useState, useEffect } from 'react';
import {
  Cpu,
  Plug,
  Blocks,
  Box,
  Radio,
  Stethoscope,
  SlidersHorizontal,
  Keyboard,
  Brain,
  Cloud,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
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
  // App owns dismissal via the global rail and Escape.
  onClose?: () => void;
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

export function SettingsPanel({ initialTab = 'api' }: SettingsPanelProps) {
  const { t, i18n } = useTranslation();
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
    icon: typeof Cpu;
    group: string;
  }> = [
    {
      id: 'api' as TabId,
      group: 'models',
      label: t('settings.apiSettings'),
      icon: Cpu,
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
      icon: Blocks,
    },
    {
      id: 'memory' as TabId,
      group: 'data',
      label: t('settings.memory'),
      icon: Brain,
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
      icon: Radio,
    },
    {
      id: 'sandbox' as TabId,
      group: 'app',
      label: t('settings.sandbox'),
      icon: Box,
    },
    {
      id: 'logs' as TabId,
      group: 'app',
      label: t('settings.logs'),
      icon: Stethoscope,
    },
    {
      id: 'general' as TabId,
      group: 'app',
      label: t('settings.general'),
      icon: SlidersHorizontal,
    },
    {
      id: 'shortcuts' as TabId,
      group: 'app',
      label: t('settings.shortcuts'),
      icon: Keyboard,
    },
  ];
  useWorkspaceTitle(tabs.find((item) => item.id === activeTab)?.label ?? '');
  const tabGroups = [
    { id: 'models', label: t('settings.groups.models') },
    { id: 'data', label: t('settings.groups.data') },
    { id: 'collab', label: t('settings.groups.collab') },
    { id: 'app', label: t('settings.groups.app') },
  ];

  const isWorkspaceTab =
    activeTab === 'api' ||
    activeTab === 'connectors' ||
    activeTab === 'skills' ||
    activeTab === 'memory' ||
    activeTab === 'remote';

  return (
    <div
      data-testid="settings-modal-panel"
      className="personal-settings flex h-full w-full min-h-0 min-w-0 overflow-hidden bg-background-secondary"
    >
      <aside className="ps-nav">
        <h1 className="ps-nav-title">
          {i18n?.language?.startsWith('zh') ? '个人设置' : t('settings.title')}
        </h1>
        <nav
          aria-label={t('settings.title')}
          className="scrollbar-hover min-h-0 flex-1 overflow-y-auto"
        >
          {tabGroups.map((group) => (
            <div key={group.id} className="ps-nav-group">
              <h2>{group.label}</h2>
              {tabs
                .filter((tab) => tab.group === group.id)
                .map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    aria-current={activeTab === tab.id ? 'page' : undefined}
                    aria-label={tab.label}
                    title={tab.label}
                  >
                    <tab.icon size={18} strokeWidth={1.7} />
                    <span className="truncate">{tab.label}</span>
                  </button>
                ))}
            </div>
          ))}
        </nav>
      </aside>
      <div className="ps-main flex min-w-0 flex-1 flex-col overflow-hidden" data-page={activeTab}>
        <h2 className="sr-only">{tabs.find((tab) => tab.id === activeTab)?.label}</h2>
        {/* 全高工作台型设置页：模型配置、MCP 连接器、技能、记忆、远程控制 */}
        <div
          className={isWorkspaceTab ? 'flex min-h-0 flex-1 flex-col overflow-hidden' : 'hidden'}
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
                ? 'flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background-secondary'
                : 'hidden'
            }
          >
            {viewedTabs.has('skills') && <SettingsSkills isActive={activeTab === 'skills'} />}
          </div>
          <div className={activeTab === 'memory' ? 'h-full min-h-0 flex-1' : 'hidden'}>
            {viewedTabs.has('memory') && <SettingsMemory />}
          </div>
          <div
            className={activeTab === 'remote' ? 'h-full min-h-0 flex-1 overflow-y-auto' : 'hidden'}
          >
            {viewedTabs.has('remote') && <RemoteControlPanel isActive={activeTab === 'remote'} />}
          </div>
        </div>

        {/* 圆角卡片式配置页：通用、云空间、沙盒、日志、快捷键 */}
        <div
          className={
            isWorkspaceTab
              ? 'hidden'
              : 'ps-scroll scrollbar-hover min-h-0 flex-1 overflow-y-auto overflow-x-hidden bg-background-secondary'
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
