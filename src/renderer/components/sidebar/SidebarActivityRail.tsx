import type { ReactNode } from 'react';
import { Clock3, Layers, MessageSquare } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { GlassDropdownMenu } from '../GlassDropdownMenu';

export interface SidebarActivityRailProps {
  isMac: boolean;
  hasSeamlessTopHeader?: boolean;
  isTasksActive: boolean;
  isAutomationActive: boolean;
  isDataActive: boolean;
  authenticated: boolean;
  isDisconnected: boolean;
  isLogoutBusy: boolean;
  isConfigured: boolean;
  personalMenuOpen: boolean;
  personalMenu: ReactNode;
  renderAuthAvatar: (containerClassName: string, iconClassName: string) => ReactNode;
  onTasksClick: () => void;
  onAutomationClick: () => void;
  onDataClick: () => void;
  onPersonalMenuOpenChange: (open: boolean) => void;
}

export function SidebarActivityRail({
  isMac,
  hasSeamlessTopHeader = false,
  isTasksActive,
  isAutomationActive,
  isDataActive,
  authenticated,
  isDisconnected,
  isLogoutBusy,
  isConfigured,
  personalMenuOpen,
  personalMenu,
  renderAuthAvatar,
  onTasksClick,
  onAutomationClick,
  onDataClick,
  onPersonalMenuOpenChange,
}: SidebarActivityRailProps) {
  const { t } = useTranslation();

  const navItems = [
    {
      id: 'tasks',
      testId: 'rail-nav-tasks',
      label: t('mainNav.tasks'),
      icon: MessageSquare,
      isActive: isTasksActive,
      onClick: onTasksClick,
    },
    {
      id: 'automation',
      testId: 'rail-nav-automation',
      label: t('mainNav.automation'),
      icon: Clock3,
      isActive: isAutomationActive,
      onClick: onAutomationClick,
    },
    {
      id: 'data',
      testId: 'rail-nav-data',
      label: t('mainNav.data'),
      icon: Layers,
      isActive: isDataActive,
      onClick: onDataClick,
    },
  ];

  return (
    <div
      data-testid="sidebar-activity-rail"
      className={`flex h-full shrink-0 flex-col bg-background-secondary ${
        isMac ? 'w-[5rem]' : 'w-14'
      }`}
    >
      {/* macOS 顶部 48px 与窗口顶栏同为 bg-background-secondary，无横向截断线 */}
      {isMac && (
        <div
          data-testid="mac-sidebar-rail-drag-row"
          className={`titlebar-drag h-12 shrink-0 select-none bg-background-secondary ${
            hasSeamlessTopHeader ? '' : 'border-r border-border-subtle'
          }`}
        />
      )}

      <div className="flex min-h-0 flex-1 flex-col items-center justify-between border-r border-border-subtle bg-background-secondary pb-3 pt-2">
        <nav className="flex flex-col items-center gap-1.5 px-2" aria-label={t('mainNav.label')}>
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={item.testId}
                onClick={item.onClick}
                title={item.label}
                aria-label={item.label}
                aria-current={item.isActive ? 'page' : undefined}
                className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors ${
                  item.isActive
                    ? 'bg-accent-muted text-accent'
                    : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary'
                }`}
              >
                <Icon className="h-4 w-4 flex-shrink-0" />
              </button>
            );
          })}
        </nav>

        <div className="flex flex-col items-center px-2">
          <GlassDropdownMenu
            open={personalMenuOpen}
            onOpenChange={onPersonalMenuOpenChange}
            align="start"
            side="top"
            sideOffset={8}
            contentClassName="p-1"
            trigger={
              <button
                type="button"
                data-testid="rail-personal-settings-trigger"
                disabled={isLogoutBusy}
                title={t('sidebar.personalSettings')}
                aria-label={t('sidebar.personalSettings')}
                className="relative flex h-9 w-9 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary data-[state=open]:bg-surface-active data-[state=open]:text-text-primary disabled:cursor-wait disabled:opacity-70"
              >
                {renderAuthAvatar('h-7 w-7', 'h-3.5 w-3.5')}
                {authenticated && isDisconnected ? (
                  <span
                    aria-hidden="true"
                    className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-warning"
                  />
                ) : !authenticated && !isConfigured ? (
                  <span
                    aria-hidden="true"
                    className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-accent"
                  />
                ) : null}
              </button>
            }
          >
            {personalMenu}
          </GlassDropdownMenu>
        </div>
      </div>
    </div>
  );
}
