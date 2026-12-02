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

  const tabs: Array<{ id: TabId; label: string; icon: typeof Settings; group: string }> = [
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

  return (
    <div
      data-testid="settings-modal-panel"
      className="flex h-full w-full flex-col overflow-hidden bg-surface"
    >
      <div className="flex h-12 flex-shrink-0 items-center justify-between border-b border-border-subtle bg-surface px-4">
        <h2 className="text-[15px] font-semibold leading-snug text-text-primary">
          {t('settings.title')}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('common.close')}
          className="flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Sidebar */}
        <div
          className={`${compactSidebar ? 'w-14' : 'w-48 lg:w-52'} flex flex-shrink-0 flex-col border-r border-border-subtle bg-background-secondary`}
        >
          <div
            className={`min-h-0 flex-1 overflow-y-auto ${compactSidebar ? 'space-y-1 p-1.5' : ''}`}
          >
            {tabGroups.map((group) => (
              <div key={group.id} className={compactSidebar ? 'space-y-1' : ''}>
                {!compactSidebar && (
                  <div className="flex h-7 items-center border-b border-border-subtle px-3 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                    {group.label}
                  </div>
                )}
                <div
                  className={
                    compactSidebar ? 'space-y-1' : 'border-b border-border-subtle bg-surface'
                  }
                >
                  {tabs
                    .filter((tab) => tab.group === group.id)
                    .map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveTab(tab.id)}
                        title={compactSidebar ? tab.label : undefined}
                        className={`flex w-full items-center ${compactSidebar ? 'justify-center rounded-lg p-2.5' : 'h-9 gap-2.5 border-b border-border-subtle px-3 last:border-b-0'} text-left transition-colors ${
                          activeTab === tab.id
                            ? `font-medium text-accent ${compactSidebar ? 'bg-surface-active' : 'bg-accent-muted shadow-[inset_3px_0_0_var(--color-accent)]'}`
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
          </div>
        </div>

        {/* Content */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-background">
          <div
            className={
              activeTab === 'skills' ? 'flex min-h-0 flex-1 flex-col overflow-hidden' : 'hidden'
            }
          >
            {viewedTabs.has('skills') && <SettingsSkills isActive={activeTab === 'skills'} />}
          </div>

          <div
            className={
              activeTab === 'skills'
                ? 'hidden'
                : 'settings-content flex-1 overflow-y-auto overflow-x-hidden p-3'
            }
          >
            <div className="mx-auto h-full w-full min-w-0 max-w-[1120px]">
              <div className="h-full">
                <div className={activeTab === 'api' ? 'h-full' : 'hidden'}>
                  {viewedTabs.has('api') && <SettingsAPI />}
                </div>
                <div className={activeTab === 'sandbox' ? '' : 'hidden'}>
                  {viewedTabs.has('sandbox') && <SettingsSandbox />}
                </div>
                <div className={activeTab === 'connectors' ? 'h-full' : 'hidden'}>
                  {viewedTabs.has('connectors') && (
                    <SettingsConnectors isActive={activeTab === 'connectors'} />
                  )}
                </div>
                <div className={activeTab === 'memory' ? 'h-full' : 'hidden'}>
                  {viewedTabs.has('memory') && <SettingsMemory />}
                </div>
                <div className={activeTab === 'cloud-space' ? '' : 'hidden'}>
                  {viewedTabs.has('cloud-space') && <SettingsCloudSpace />}
                </div>
                <div className={activeTab === 'remote' ? '' : 'hidden'}>
                  {viewedTabs.has('remote') && (
                    <RemoteControlPanel isActive={activeTab === 'remote'} />
                  )}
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
      </div>
    </div>
  );
}
