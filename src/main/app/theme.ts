import { nativeTheme } from 'electron';
import { configStore, type AppTheme } from '../config/config-store';

export const DARK_BG = '#12151b';
export const LIGHT_BG = '#f4f7f6';

export function getSavedThemePreference(): AppTheme {
  const theme = configStore.get('theme');
  return theme === 'dark' || theme === 'system' ? theme : 'light';
}

export function resolveEffectiveTheme(theme: AppTheme): 'dark' | 'light' {
  if (theme === 'system') {
    return nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
  }
  return theme;
}

export function applyNativeThemePreference(theme: AppTheme): void {
  nativeTheme.themeSource = theme;
}
