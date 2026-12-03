import { useCallback, useState, useEffect } from 'react';
import { AlertTriangle, CheckCircle2, Monitor, Moon, Sun } from 'lucide-react';
import { Button } from '../ui/button';
import { formatTimestamp } from '../data-view/shared';
import { useTranslation } from 'react-i18next';
import { authClient } from '../../features/auth/api/auth-client';
import { pad2 } from '../../utils/i18n-format';
import { SettingsItemRow, SettingsSection } from './SettingsSectionPrimitives';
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

  // Login service is read-only here (resolved by the main process); the test
  // button only re-queries auth status.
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

  const now = Date.now();
  const sampleDate = new Date(now);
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
    { value: 'mint' as const, label: t('general.accentMint'), swatch: '#2f8f63' },
    { value: 'lake' as const, label: t('general.accentLake'), swatch: '#2f9fd1' },
    { value: 'lavender' as const, label: t('general.accentLavender'), swatch: '#7656e8' },
    { value: 'orange' as const, label: t('general.accentOrange'), swatch: '#e47b2e' },
    { value: 'rose' as const, label: t('general.accentRose'), swatch: '#d94d78' },
  ];
  const logoOptions = [
    { value: 'mark' as const, label: t('general.logoMark') },
    { value: 'fold' as const, label: t('general.logoFold') },
  ];

  const authStatusHint =
    auth.status && !auth.testing ? (
      auth.status === 'connected' ? (
        <span className="inline-flex items-center gap-1.5 text-success">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          {t('general.loginServiceReachable')}
        </span>
      ) : (
        <span className="inline-flex items-center gap-1.5 text-warning">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          {t('general.loginServiceUnreachable')}
        </span>
      )
    ) : undefined;

  return (
    <div className="space-y-6">
      <SettingsSection title={t('general.appearance')}>
        <SettingsItemRow label={t('general.theme')}>
          <div className="inline-flex rounded-lg bg-surface-muted p-0.5">
            {themeOptions.map((opt) => {
              const active = settings.theme === opt.value;
              const Icon = opt.icon;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => updateSettings({ theme: opt.value })}
                  className={`inline-flex h-7 items-center gap-1.5 rounded-md px-3 text-[12.5px] font-medium transition-colors ${active ? 'bg-surface text-accent-text shadow-soft ring-1 ring-accent/25' : 'text-text-secondary hover:text-text-primary'}`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {opt.label}
                </button>
              );
            })}
          </div>
        </SettingsItemRow>

        <SettingsItemRow label={t('general.accentTheme')}>
          <div
            role="radiogroup"
            aria-label={t('general.accentTheme')}
            className="flex flex-wrap justify-end gap-1.5"
          >
            {accentOptions.map((opt) => {
              const active = settings.accentTheme === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => updateSettings({ accentTheme: opt.value })}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[12.5px] font-medium transition-colors ${active ? 'border-accent/40 bg-accent-muted text-accent-text' : 'border-border-muted bg-surface text-text-secondary hover:border-accent/40 hover:text-text-primary'}`}
                >
                  <span
                    className="h-2.5 w-2.5 flex-shrink-0 rounded-full"
                    style={{ backgroundColor: opt.swatch }}
                  />
                  {opt.label}
                </button>
              );
            })}
          </div>
        </SettingsItemRow>

        <SettingsItemRow label={t('general.logo')} description={t('general.logoFollowsAccent')}>
          <div
            role="radiogroup"
            aria-label={t('general.logo')}
            className="flex flex-wrap items-center justify-end gap-2"
          >
            {logoOptions.map((opt) => {
              const active = settings.logoVariant === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => updateSettings({ logoVariant: opt.value })}
                  className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-[12.5px] font-medium transition-colors ${active ? 'border-accent/40 bg-accent-muted text-accent-text' : 'border-border-muted bg-surface text-text-secondary hover:border-accent/40 hover:text-text-primary'}`}
                >
                  <BrandMark variant={opt.value} className="h-5 w-5" />
                  {opt.label}
                </button>
              );
            })}
          </div>
        </SettingsItemRow>
      </SettingsSection>

      <SettingsSection title={t('general.languageAndFormat')}>
        <SettingsItemRow label={t('general.language')}>
          <div className="inline-flex rounded-lg bg-surface-muted p-0.5">
            {languages.map((lang) => {
              const active = currentLang === lang.code;
              return (
                <button
                  key={lang.code}
                  type="button"
                  onClick={() => i18n.changeLanguage(lang.code)}
                  className={`inline-flex h-7 items-center gap-1.5 rounded-md px-3 text-[12.5px] font-medium transition-colors ${active ? 'bg-surface text-accent-text shadow-soft ring-1 ring-accent/25' : 'text-text-secondary hover:text-text-primary'}`}
                >
                  {lang.nativeName}
                </button>
              );
            })}
          </div>
        </SettingsItemRow>

        <SettingsItemRow
          label={t('general.dateTime')}
          description={`${formatTimestamp(now, t)} · ${t('general.hour24')}`}
        >
          <span className="font-mono text-[12.5px] tabular-nums text-text-primary">
            {absoluteSample}
          </span>
        </SettingsItemRow>

        <SettingsItemRow label={t('general.numbers')} description={t('general.numberFormatHint')}>
          <span className="font-mono text-[12.5px] tabular-nums text-text-primary">
            {numberSample}
          </span>
        </SettingsItemRow>
      </SettingsSection>

      <SettingsSection title={t('general.accountAndLogin')}>
        <SettingsItemRow label={t('general.loginService')} description={authStatusHint}>
          <span className="max-w-[240px] truncate font-mono text-[12.5px] text-text-secondary">
            {auth.origin || '—'}
          </span>
          <Button
            variant="secondary"
            size="sm"
            disabled={auth.testing}
            onClick={() => void testConnection()}
          >
            {t('general.testConnection')}
          </Button>
        </SettingsItemRow>
      </SettingsSection>

      {appVer && (
        <p className="px-0.5 text-xs text-text-muted">
          {t('common.appName')} v{appVer}
        </p>
      )}
    </div>
  );
}
