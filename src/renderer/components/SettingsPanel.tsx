import './settings/personal-settings.css';
import { useWorkspaceTitle } from '../hooks/use-workspace-title';
import { useState, useEffect, useRef, useLayoutEffect } from 'react';
import {
  Cpu,
  Plug,
  Blocks,
  Box,
  Radio,
  Stethoscope,
  SlidersHorizontal,
  FileCog,
  Database,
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
import { SettingsMigration } from './settings/SettingsMigration';
import { SettingsData } from './settings/SettingsData';
import { SettingsGeneral } from './settings/SettingsGeneral';
import { SettingsLogs } from './settings/SettingsLogs';
import { SettingsMemory } from './settings/SettingsMemory';
import { SettingsCloudSpace } from './settings/SettingsCloudSpace';
import { SettingsShortcuts } from './settings/SettingsShortcuts';

const SETTINGS_GROUPS = [
  {
    label: 'settings.groups.preferences',
    tabs: [
      { id: 'general', label: 'settings.general', icon: SlidersHorizontal },
      { id: 'shortcuts', label: 'settings.shortcuts', icon: Keyboard },
    ],
  },
  {
    label: 'settings.groups.assistant',
    tabs: [
      { id: 'api', label: 'settings.apiSettings', icon: Cpu },
      { id: 'memory', label: 'settings.memory', icon: Brain },
      { id: 'skills', label: 'settings.skills', icon: Blocks },
    ],
  },
  {
    label: 'settings.groups.connections',
    tabs: [
      { id: 'cloud-space', label: 'settings.cloudSpace', icon: Cloud },
      { id: 'connectors', label: 'settings.connectors', icon: Plug },
      { id: 'remote', label: 'settings.remote', icon: Radio },
    ],
  },
  {
    label: 'settings.groups.configurationData',
    tabs: [
      { id: 'configuration', label: 'settings.configuration', icon: FileCog },
      { id: 'data', label: 'settings.data', icon: Database },
    ],
  },
  {
    label: 'settings.groups.security',
    tabs: [
      { id: 'sandbox', label: 'settings.sandbox', icon: Box },
      { id: 'logs', label: 'settings.logs', icon: Stethoscope },
    ],
  },
] as const;

const TABS = SETTINGS_GROUPS.map((group) => group.tabs).flat();
export type SettingsTabId = (typeof TABS)[number]['id'];
const LAST_TAB_KEY = 'sophron.settings.lastTab.v1';

function findTab(id: string | null | undefined) {
  return TABS.find((tab) => tab.id === id);
}

function readLastTab() {
  try {
    return findTab(window.localStorage.getItem(LAST_TAB_KEY));
  } catch {
    return undefined;
  }
}

interface SettingsPanelProps {
  // App owns dismissal via the global rail and Escape.
  onClose?: () => void;
  initialTab?: SettingsTabId;
}

export function SettingsPanel({ initialTab }: SettingsPanelProps) {
  const { t } = useTranslation();
  const storeTab = useAppStore((s) => s.settingsTab);
  const setSettingsTab = useAppStore((s) => s.setSettingsTab);
  // Resolve explicit destinations before mounting any remembered page and its side effects.
  const [currentTab, setCurrentTab] = useState(
    () => findTab(storeTab) ?? findTab(initialTab) ?? readLastTab() ?? SETTINGS_GROUPS[0].tabs[0]
  );
  const activeTab = currentTab.id;
  const activeLabel = t(currentTab.label);
  useWorkspaceTitle(activeLabel);
  const activeButton = useRef<HTMLButtonElement>(null);
  const [viewedTabs, setViewedTabs] = useState(() => new Set<SettingsTabId>([activeTab]));

  useEffect(() => {
    if (storeTab === null) return;
    const target = findTab(storeTab);
    if (target) setCurrentTab(target);
    setSettingsTab(null);
  }, [storeTab, setSettingsTab]);

  useLayoutEffect(() => {
    const button = activeButton.current;
    const nav = button?.closest('nav');
    if (!button || !nav) return;
    const reveal = () => button.scrollIntoView({ block: 'nearest' });
    reveal();
    // The workspace can still be resizing when a remembered page opens.
    const observer = new ResizeObserver(reveal);
    observer.observe(nav);
    return () => observer.disconnect();
  }, [activeTab]);

  useEffect(() => {
    setViewedTabs((prev) => (prev.has(activeTab) ? prev : new Set([...prev, activeTab])));
    try {
      window.localStorage.setItem(LAST_TAB_KEY, activeTab);
    } catch {
      // Navigation must work even when local storage is disabled or full.
    }
  }, [activeTab]);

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
        <h1 className="ps-nav-title">{t('settings.title')}</h1>
        <nav
          aria-label={t('settings.title')}
          className="scrollbar-hover min-h-0 flex-1 overflow-y-auto"
        >
          {SETTINGS_GROUPS.map((group) => (
            <div
              key={group.label}
              className="ps-nav-group"
              role="group"
              aria-label={t(group.label)}
            >
              <h2>{t(group.label)}</h2>
              {group.tabs.map((tab) => {
                const label = t(tab.label);
                const selected = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    ref={selected ? activeButton : null}
                    type="button"
                    onClick={() => setCurrentTab(tab)}
                    aria-current={selected ? 'page' : undefined}
                    aria-label={label}
                    title={label}
                  >
                    <tab.icon size={18} strokeWidth={1.7} />
                    <span className="truncate">{label}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
      </aside>
      <div className="ps-main flex min-w-0 flex-1 flex-col overflow-hidden" data-page={activeTab}>
        <h2 className="sr-only">{activeLabel}</h2>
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
          {activeTab === 'configuration' && <SettingsMigration />}
          {activeTab === 'data' && <SettingsData />}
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
