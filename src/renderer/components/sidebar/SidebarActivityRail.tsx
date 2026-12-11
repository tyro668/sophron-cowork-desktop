import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Clock3, Layers, ListTodo } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { GlassDropdownMenu } from '../GlassDropdownMenu';

export interface SidebarActivityRailProps {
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

  // 展开与收起态均与主画布保持统一 bg-background 底色，并让右侧分割竖线始终贯通到顶部。
  const surfaceClass = 'bg-background-secondary';

  return (
    <div
      data-testid="sidebar-activity-rail"
      className={`flex h-full shrink-0 flex-col border-r border-border-subtle ${surfaceClass} ${isMac ? 'w-[5rem]' : 'w-14'}`}
    >
      {isMac && (
        <div
          data-testid="mac-sidebar-rail-drag-row"
          className={`titlebar-drag h-12 shrink-0 select-none ${surfaceClass}`}
        />
      )}

      <div
        className={`flex min-h-0 flex-1 flex-col items-center justify-between pb-3 pt-2 ${surfaceClass}`}
      >
        <nav
          className="flex w-full flex-col items-center gap-1.5 px-1.5"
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
                className={`group flex w-full flex-col items-center justify-center gap-0.5 rounded-lg px-0.5 py-0.5 transition-colors ${
                  item.isActive
                    ? 'text-text-primary'
                    : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                <span
                  className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
                    item.isActive
                      ? 'bg-primary text-primary-foreground'
                      : 'group-hover:bg-surface-active'
                  }`}
                >
                  <Icon className="h-[18px] w-[18px] flex-shrink-0" />
                </span>
                <span className="max-w-full truncate text-[11px] font-medium leading-[14px]">
                  {item.label}
                </span>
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
              className="pointer-events-none fixed z-[10010] -translate-y-1/2 whitespace-nowrap rounded-full bg-tooltip px-3 py-1 text-[12px] font-medium leading-4 text-tooltip-foreground shadow-card"
            >
              {hoveredTooltip.label}
            </div>,
            document.body
          )
        : null}
    </div>
  );
}
