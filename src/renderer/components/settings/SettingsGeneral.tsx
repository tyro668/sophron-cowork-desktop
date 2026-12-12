import { useCallback, useState, useEffect } from 'react';
import { AlertTriangle, CheckCircle2, Monitor, Moon, Sun } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { authClient } from '../../features/auth/api/auth-client';
import { pad2 } from '../../utils/i18n-format';
import { Select, SelectContent, SelectItem, SelectTrigger } from '../ui/select';
import { SettingsFlushButton, SettingsItemRow, SettingsSection } from './SettingsSectionPrimitives';
import { useAppStore } from '../../store';
import { BrandMark } from '../BrandMark';

export function SettingsGeneral() {
  const { i18n, t } = useTranslation();
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const currentLang = i18n.language.startsWith('zh') ? 'zh' : 'en';
  const [appVer, setAppVer] = useState('');
  useEffect(() => {
    try {
      const v = window.electronAPI?.getVersion?.();
      if (v instanceof Promise) v.then(setAppVer);
      else if (v) setAppVer(v);
    } catch {
      /* ignore */
    }
  }, []);

  const languages = [
    { code: 'zh', nativeName: '简体中文' },
    { code: 'en', nativeName: 'English' },
  ];

  const [auth, setAuth] = useState<{
    origin?: string;
    status?: 'connected' | 'disconnected';
    testing: boolean;
  }>({ testing: false });
  const testConnection = useCallback(async () => {
    if (!authClient.isAvailable()) return;
    setAuth((current) => ({ ...current, testing: true }));
    try {
      const status = await authClient.getStatus();
      setAuth({ origin: status.apiOrigin, status: status.connectionStatus, testing: false });
    } catch {
      setAuth((current) => ({ ...current, status: 'disconnected', testing: false }));
    }
  }, []);
  useEffect(() => {
    void testConnection();
  }, [testConnection]);

  const sampleDate = new Date();
  const absoluteSample = `${sampleDate.getFullYear()}-${pad2(sampleDate.getMonth() + 1)}-${pad2(
    sampleDate.getDate()
  )} ${pad2(sampleDate.getHours())}:${pad2(sampleDate.getMinutes())}`;
  const numberSample = new Intl.NumberFormat(currentLang === 'zh' ? 'zh-CN' : 'en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(1857304.85);

  const themeOptions = [
    { value: 'light' as const, label: t('general.themeLight'), icon: Sun },
    { value: 'dark' as const, label: t('general.themeDark'), icon: Moon },
    { value: 'system' as const, label: t('general.themeSystem', 'System'), icon: Monitor },
  ];

  // Swatch hexes mirror each accent family's --color-accent in globals.css.
  const accentOptions = [
    { value: 'mint' as const, label: t('general.accentMint'), swatch: '#198758' },
    { value: 'lake' as const, label: t('general.accentLake'), swatch: '#1978a8' },
    { value: 'lavender' as const, label: t('general.accentLavender'), swatch: '#6c4ce0' },
    { value: 'orange' as const, label: t('general.accentOrange'), swatch: '#ba5810' },
    { value: 'rose' as const, label: t('general.accentRose'), swatch: '#c73866' },
  ];
  const logoOptions = [
    { value: 'mark' as const, label: t('general.logoMark') },
    { value: 'fold' as const, label: t('general.logoFold') },
  ];

  const activeTheme = themeOptions.find((opt) => opt.value === settings.theme) ?? themeOptions[0];
  const ActiveThemeIcon = activeTheme.icon;
  const activeAccent =
    accentOptions.find((opt) => opt.value === settings.accentTheme) ?? accentOptions[0];
  const activeLogo =
    logoOptions.find((opt) => opt.value === settings.logoVariant) ?? logoOptions[0];
  const activeLanguage = languages.find((lang) => lang.code === currentLang) ?? languages[0];

  return (
    <div>
      <SettingsSection title={t('general.appearance')}>
        <SettingsItemRow label={t('general.theme')}>
          <Select
            value={settings.theme}
            onValueChange={(value) =>
              updateSettings({ theme: value as (typeof themeOptions)[number]['value'] })
            }
          >
            <SelectTrigger aria-label={t('general.theme')} className="focus-visible:ring-0">
              <span className="inline-flex min-w-0 items-center gap-2">
                <ActiveThemeIcon className="h-3.5 w-3.5 shrink-0 text-text-muted" />
                <span className="truncate">{activeTheme.label}</span>
              </span>
            </SelectTrigger>
            <SelectContent sideOffset={2}>
              {themeOptions.map((opt) => {
                const Icon = opt.icon;
                return (
                  <SelectItem key={opt.value} value={opt.value}>
                    <span className="inline-flex items-center gap-2">
                      <Icon className="h-3.5 w-3.5 shrink-0 text-text-muted" />
                      <span>{opt.label}</span>
                    </span>
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
        </SettingsItemRow>

        <SettingsItemRow label={t('general.accentTheme')}>
          <Select
            value={settings.accentTheme}
            onValueChange={(value) =>
              updateSettings({ accentTheme: value as (typeof accentOptions)[number]['value'] })
            }
          >
            <SelectTrigger aria-label={t('general.accentTheme')} className="focus-visible:ring-0">
              <span className="inline-flex min-w-0 items-center gap-2">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: activeAccent.swatch }}
                />
                <span className="truncate">{activeAccent.label}</span>
              </span>
            </SelectTrigger>
            <SelectContent sideOffset={2}>
              {accentOptions.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  <span className="inline-flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: opt.swatch }}
                    />
                    <span>{opt.label}</span>
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingsItemRow>

        <SettingsItemRow label={t('general.logo')}>
          <Select
            value={settings.logoVariant}
            onValueChange={(value) =>
              updateSettings({ logoVariant: value as (typeof logoOptions)[number]['value'] })
            }
          >
            <SelectTrigger aria-label={t('general.logo')} className="focus-visible:ring-0">
              <span className="inline-flex min-w-0 items-center gap-2">
                <BrandMark variant={activeLogo.value} className="h-4 w-4 shrink-0" />
                <span className="truncate">{activeLogo.label}</span>
              </span>
            </SelectTrigger>
            <SelectContent sideOffset={2}>
              {logoOptions.map((opt) => (
                <SelectItem key={opt.value} value={opt.value}>
                  <span className="inline-flex items-center gap-2">
                    <BrandMark variant={opt.value} className="h-4 w-4 shrink-0" />
                    <span>{opt.label}</span>
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingsItemRow>
      </SettingsSection>

      <SettingsSection title={t('general.languageAndFormat')}>
        <SettingsItemRow label={t('general.language')}>
          <Select value={currentLang} onValueChange={(code) => void i18n.changeLanguage(code)}>
            <SelectTrigger aria-label={t('general.language')} className="focus-visible:ring-0">
              <span className="truncate">{activeLanguage.nativeName}</span>
            </SelectTrigger>
            <SelectContent sideOffset={2}>
              {languages.map((lang) => (
                <SelectItem key={lang.code} value={lang.code}>
                  {lang.nativeName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingsItemRow>

        <SettingsItemRow label={t('general.dateTime')}>
          <span className="ui-flush-text font-mono tabular-nums text-text-primary">
            {absoluteSample}
          </span>
          <span className="flex shrink-0 items-center px-3 text-[11.5px] text-text-muted">
            {t('general.hour24')}
          </span>
        </SettingsItemRow>

        <SettingsItemRow label={t('general.numbers')}>
          <span className="ui-flush-text font-mono tabular-nums text-text-primary">
            {numberSample}
          </span>
        </SettingsItemRow>
      </SettingsSection>

      <SettingsSection title={t('general.accountAndLogin')}>
        <SettingsItemRow label={t('general.loginService')}>
          <span className="ui-flush-text min-w-0 flex-1 truncate font-mono text-text-secondary">
            {auth.origin || '—'}
          </span>
          {auth.status && !auth.testing && (
            <span
              className={`flex shrink-0 items-center gap-1 px-2.5 text-[11.5px] font-medium ${
                auth.status === 'connected' ? 'text-success' : 'text-warning'
              }`}
            >
              {auth.status === 'connected' ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              )}
              {auth.status === 'connected'
                ? t('general.loginServiceReachable')
                : t('general.loginServiceUnreachable')}
            </span>
          )}
          <SettingsFlushButton
            variant="accent"
            disabled={auth.testing}
            onClick={() => void testConnection()}
          >
            {t('general.testConnection')}
          </SettingsFlushButton>
        </SettingsItemRow>
      </SettingsSection>

      {appVer && (
        <SettingsSection title={t('general.about')}>
          <SettingsItemRow label={t('general.version')}>
            <span className="ui-flush-text font-mono tabular-nums text-text-primary">
              {t('common.appName')} v{appVer}
            </span>
          </SettingsItemRow>
        </SettingsSection>
      )}
    </div>
  );
}
