import {
  CircleDollarSign,
  Loader2,
  LogIn,
  LogOut,
  Monitor,
  Moon,
  Settings,
  Sun,
  User,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { GlassMenuItem, GlassMenuSeparator, GlassMenuSub } from '../GlassDropdownMenu';

export type ThemeMode = 'light' | 'dark' | 'system';

export interface SidebarAuthAvatarProps {
  authenticated: boolean;
  isAuthBusy: boolean;
  canUseAuthAvatar: boolean;
  authAvatarUrl: string;
  authDisplayName?: string;
  containerClassName: string;
  iconClassName: string;
  onAvatarError: (avatarUrl: string) => void;
}

function getAvatarInitials(displayName?: string): string {
  const trimmed = displayName?.trim();
  if (!trimmed) return '';
  const parts = trimmed.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
  }
  const firstCodePoint = Array.from(trimmed)[0] ?? '';
  if (/^[a-zA-Z0-9]$/.test(firstCodePoint)) {
    return trimmed.slice(0, 2).toUpperCase();
  }
  return firstCodePoint;
}

export function SidebarAuthAvatar({
  authenticated,
  isAuthBusy,
  canUseAuthAvatar,
  authAvatarUrl,
  authDisplayName,
  containerClassName,
  iconClassName,
  onAvatarError,
}: SidebarAuthAvatarProps) {
  const { t } = useTranslation();
  const initials = authenticated ? getAvatarInitials(authDisplayName) : '';

  return (
    <span
      className={`flex flex-shrink-0 items-center justify-center overflow-hidden rounded-full border border-border-muted bg-surface-active text-text-secondary ${containerClassName}`}
    >
      {isAuthBusy ? (
        <Loader2 className={`${iconClassName} animate-spin`} />
      ) : canUseAuthAvatar ? (
        <img
          src={authAvatarUrl}
          alt={t('sidebar.accountAvatar')}
          className="h-full w-full object-cover"
          onError={() => onAvatarError(authAvatarUrl)}
        />
      ) : authenticated && initials ? (
        <span className="select-none text-[11px] font-semibold leading-none tracking-tight text-text-secondary">
          {initials}
        </span>
      ) : (
        <User className={iconClassName} />
      )}
    </span>
  );
}

export interface SidebarPersonalMenuProps {
  isMac: boolean;
  authenticated: boolean;
  isAuthBusy: boolean;
  isLoginBusy: boolean;
  isLogoutBusy: boolean;
  isConfigured: boolean;
  theme: ThemeMode;
  canUseAuthAvatar: boolean;
  authAvatarUrl: string;
  authDisplayName: string;
  authSecondaryText: string;
  authCreditsLabel?: string;
  authCreditsText: string;
  onAvatarError: (avatarUrl: string) => void;
  onLoginEntryClick: () => void;
  onSelectTheme: (theme: ThemeMode) => void;
  onOpenSettings: () => void;
  onLogout: () => void;
}

export function SidebarPersonalMenu({
  isMac,
  authenticated,
  isAuthBusy,
  isLoginBusy,
  isLogoutBusy,
  isConfigured,
  theme,
  canUseAuthAvatar,
  authAvatarUrl,
  authDisplayName,
  authSecondaryText,
  authCreditsLabel,
  authCreditsText,
  onAvatarError,
  onLoginEntryClick,
  onSelectTheme,
  onOpenSettings,
  onLogout,
}: SidebarPersonalMenuProps) {
  const { t } = useTranslation();
  const ThemeTriggerIcon = theme === 'dark' ? Moon : theme === 'light' ? Sun : Monitor;

  return (
    <div className="w-60" data-testid="sidebar-personal-menu">
      {authenticated ? (
        <>
          <div className="flex items-center gap-2.5 px-3 py-2.5">
            <SidebarAuthAvatar
              authenticated={authenticated}
              isAuthBusy={isAuthBusy}
              canUseAuthAvatar={canUseAuthAvatar}
              authAvatarUrl={authAvatarUrl}
              authDisplayName={authDisplayName}
              containerClassName="h-8 w-8"
              iconClassName="h-4 w-4"
              onAvatarError={onAvatarError}
            />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-semibold leading-4 text-text-primary">
                {authDisplayName || t('sidebar.loggedIn')}
              </div>
              <div className="mt-0.5 truncate text-[11.5px] leading-4 text-text-muted">
                {authSecondaryText}
              </div>
            </div>
          </div>
          {authCreditsLabel && (
            <div className="flex items-center justify-between gap-3 border-t border-border-subtle bg-surface-muted/60 px-3 py-1.5 text-[12px]">
              <span className="flex min-w-0 items-center gap-2 font-medium text-text-secondary">
                <CircleDollarSign className="h-3.5 w-3.5 flex-shrink-0 text-accent" />
                <span className="truncate">{authCreditsLabel}</span>
              </span>
              <span className="flex-shrink-0 font-semibold tabular-nums text-text-primary">
                {authCreditsText}
              </span>
            </div>
          )}
        </>
      ) : (
        <GlassMenuItem
          disabled={isAuthBusy && !isLoginBusy}
          icon={
            isLoginBusy ? (
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
            ) : (
              <LogIn className="h-4 w-4 shrink-0" />
            )
          }
          description={<span title={authSecondaryText}>{authSecondaryText}</span>}
          onSelect={onLoginEntryClick}
        >
          {isLoginBusy ? t('sidebar.cancelLogin') : t('sidebar.login')}
        </GlassMenuItem>
      )}

      <GlassMenuSeparator />

      <GlassMenuSub
        icon={<ThemeTriggerIcon className="h-4 w-4 shrink-0" />}
        label={t('sidebar.themeToggle')}
        contentClassName="w-40"
      >
        {(
          [
            ['light', t('general.themeLight'), Sun],
            ['dark', t('general.themeDark'), Moon],
            ['system', t('general.themeSystem'), Monitor],
          ] as const
        ).map(([value, label, Icon]) => (
          <GlassMenuItem
            key={value}
            icon={<Icon className="h-3.5 w-3.5 shrink-0" />}
            selected={theme === value}
            onSelect={() => onSelectTheme(value)}
          >
            {label}
          </GlassMenuItem>
        ))}
      </GlassMenuSub>

      <GlassMenuItem icon={<Settings className="h-4 w-4 shrink-0" />} onSelect={onOpenSettings}>
        <span className="flex w-full items-center justify-between gap-3">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate">{t('sidebar.settings')}</span>
            {!isConfigured && (
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 flex-shrink-0 rounded-full bg-accent"
              />
            )}
          </span>
          <span className="flex-shrink-0 text-[11.5px] font-normal text-text-muted">
            {isMac ? '⌘,' : 'Ctrl+,'}
          </span>
        </span>
      </GlassMenuItem>

      {authenticated && (
        <>
          <GlassMenuSeparator />
          <GlassMenuItem
            danger
            disabled={isLogoutBusy}
            icon={<LogOut className="h-4 w-4 shrink-0" />}
            onSelect={onLogout}
          >
            {t('sidebar.logout')}
          </GlassMenuItem>
        </>
      )}
    </div>
  );
}
