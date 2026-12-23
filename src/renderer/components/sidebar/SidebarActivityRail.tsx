import { SidebarUpdate } from './SidebarUpdate';
import { BrandMark } from '../BrandMark';
import { useAppStore } from '../../store';
import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Clock3, Layers, ListTodo, Settings2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { GlassDropdownMenu } from '../GlassDropdownMenu';
import { darkPillTooltipClass } from '../ui';

export interface SidebarActivityRailProps {
  settingsActive: boolean;
  onSettingsClick: () => void;
  isMac: boolean;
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

interface RailTooltipState {
  label: string;
  top: number;
  left: number;
}

export function SidebarActivityRail({
  settingsActive,
  onSettingsClick,
  isMac,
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
  const [hoveredTooltip, setHoveredTooltip] = useState<RailTooltipState | null>(null);

  useEffect(() => {
    if (personalMenuOpen) {
      setHoveredTooltip(null);
    }
  }, [personalMenuOpen]);

  const showTooltip = (element: HTMLElement, label: string) => {
    const rect = element.getBoundingClientRect();
    setHoveredTooltip({
      label,
      top: rect.top + rect.height / 2,
      left: rect.right + 8,
    });
  };

  const hideTooltip = () => setHoveredTooltip(null);

  const navItems = [
    {
      id: 'tasks',
      testId: 'rail-nav-tasks',
      label: t('mainNav.tasks'),
      icon: ListTodo,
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

  const logo = useAppStore((s) => s.settings.logoVariant);

  return (
    <div
      data-testid="sidebar-activity-rail"
      className={`jade-rail flex w-20 shrink-0 flex-col ${isMac ? 'h-full' : '-mt-16'}`}
    >
      {isMac ? (
        <div
          data-testid="mac-sidebar-rail-drag-row"
          className="titlebar-drag h-12 shrink-0 select-none"
        />
      ) : (
        <div className="titlebar-drag flex h-[78px] shrink-0 items-center justify-center">
          <div className="jade-rail-logo grid size-11 place-items-center rounded-[13px]">
            <BrandMark variant={logo} label={t('common.appLogoAlt')} className="size-[33px]" />
          </div>
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col items-center justify-between">
        <nav
          className="flex w-full flex-col items-center gap-3 px-1.5"
          aria-label={t('mainNav.label')}
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={item.testId}
                onClick={() => {
                  hideTooltip();
                  item.onClick();
                }}
                onMouseEnter={(event) => showTooltip(event.currentTarget, item.label)}
                onMouseLeave={hideTooltip}
                onFocus={(event) => showTooltip(event.currentTarget, item.label)}
                onBlur={hideTooltip}
                aria-label={item.label}
                aria-current={item.isActive ? 'page' : undefined}
                className={`group flex w-full flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 transition-colors ${
                  item.isActive ? 'text-accent' : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                <span
                  className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
                    item.isActive
                      ? 'bg-accent text-accent-foreground shadow-soft'
                      : 'group-hover:bg-surface-hover'
                  }`}
                >
                  <Icon className="h-4 w-4 flex-shrink-0" />
                </span>
                <span className="max-w-full truncate text-[11px] font-medium leading-[14px]">
                  {item.label}
                </span>
              </button>
            );
          })}
        </nav>

        <div className="jade-rail-foot flex flex-col items-center px-2">
          <SidebarUpdate showTooltip={showTooltip} hideTooltip={hideTooltip} />
          <button
            data-testid="rail-settings"
            className="jade-settings flex flex-col items-center"
            type="button"
            aria-label={t('settings.title')}
            aria-current={settingsActive ? 'page' : undefined}
            onClick={onSettingsClick}
          >
            <span className="grid place-items-center rounded-full">
              <Settings2 size={17} />
            </span>
            <span>{t('settings.title')}</span>
          </button>
          <div className="my-[21px] h-px w-11 bg-white/15" />

          <GlassDropdownMenu
            open={personalMenuOpen}
            onOpenChange={(open) => {
              if (!open || !isLogoutBusy) onPersonalMenuOpenChange(open);
            }}
            align="start"
            side="top"
            sideOffset={8}
            trigger={
              <button
                type="button"
                data-testid="rail-personal-settings-trigger"
                disabled={isLogoutBusy}
                onMouseEnter={(event) => {
                  if (!personalMenuOpen) {
                    showTooltip(event.currentTarget, t('sidebar.personalSettings'));
                  }
                }}
                onMouseLeave={hideTooltip}
                onFocus={(event) => {
                  if (!personalMenuOpen) {
                    showTooltip(event.currentTarget, t('sidebar.personalSettings'));
                  }
                }}
                onBlur={hideTooltip}
                aria-label={t('sidebar.personalSettings')}
                className="relative flex h-9 w-9 items-center justify-center rounded-full text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary data-[state=open]:bg-surface-active data-[state=open]:text-text-primary disabled:cursor-wait disabled:opacity-70"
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

      {hoveredTooltip && typeof document !== 'undefined'
        ? createPortal(
            <div
              role="tooltip"
              data-testid="rail-nav-tooltip"
              style={{ top: hoveredTooltip.top, left: hoveredTooltip.left }}
              className={`${darkPillTooltipClass} -translate-y-1/2 z-[10010]`}
            >
              {hoveredTooltip.label}
            </div>,
            document.body
          )
        : null}
    </div>
  );
}
