import { useCallback, useState, useEffect } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Palette,
  Languages,
  UserRound,
  Cable,
  Check,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { authClient } from '../../features/auth/api/auth-client';
import { pad2 } from '../../utils/i18n-format';
import { Select, SelectContent, SelectItem, SelectTrigger } from '../ui/select';
import { SettingsFlushButton, SettingsItemRow, SettingsSection } from './SettingsSectionPrimitives';
import { useAppStore } from '../../store';
import { BrandMark } from '../BrandMark';
import { Switch } from '../ui/switch';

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
    { value: 'light' as const, label: t('general.themeLight') },
    { value: 'dark' as const, label: t('general.themeDark') },
    { value: 'system' as const, label: t('general.themeSystem', 'System') },
  ];

  // Swatch hexes mirror each accent family's --color-accent in globals.css.
  const accentOptions = [
    { value: 'mint' as const, label: t('general.accentMint'), swatch: '#00d5c3' },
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

  const activeAccent =
    accentOptions.find((opt) => opt.value === settings.accentTheme) ?? accentOptions[0];
  const activeLogo =
    logoOptions.find((opt) => opt.value === settings.logoVariant) ?? logoOptions[0];
  const activeLanguage = languages.find((lang) => lang.code === currentLang) ?? languages[0];

  return (
    <div>
      <SettingsSection className="ps-appearance" icon={<Palette />} title={t('general.appearance')}>
        <SettingsItemRow label={t('general.theme')}>
          <div role="radiogroup" aria-label={t('general.theme')}>
            {themeOptions.map((opt) => (
              <button
                key={opt.value}
                role="radio"
                aria-checked={opt.value === activeTheme.value}
                type="button"
                onClick={() => updateSettings({ theme: opt.value })}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </SettingsItemRow>
        <SettingsItemRow label={t('general.logo')}>
          <div className="ps-logo-options" role="radiogroup" aria-label={t('general.logo')}>
            {logoOptions.map((opt) => (
              <label key={opt.value}>
                <input
                  type="radio"
                  name="logoVariant"
                  value={opt.value}
                  aria-label={opt.label}
                  checked={opt.value === activeLogo.value}
                  onChange={() => updateSettings({ logoVariant: opt.value })}
                />
                <BrandMark variant={opt.value} className="pointer-events-none h-7 w-8" />
              </label>
            ))}
          </div>
        </SettingsItemRow>
        <SettingsItemRow label={t('general.accentTheme')} className="ps-accent">
          <div className="flex flex-wrap items-center gap-4">
            {accentOptions.map((opt) => (
              <button
                type="button"
                key={opt.value}
                title={opt.label}
                aria-label={opt.label}
                aria-pressed={activeAccent.value === opt.value}
                onClick={() => updateSettings({ accentTheme: opt.value })}
                className="grid h-[30px] w-[30px] place-items-center rounded-full text-white"
                style={{ backgroundColor: opt.swatch }}
              >
                {activeAccent.value === opt.value && <Check size={16} />}
              </button>
            ))}
            <span>{activeAccent.label}</span>
          </div>
        </SettingsItemRow>
        {typeof window !== 'undefined' && window.electronAPI?.platform === 'darwin' && (
          <SettingsItemRow label={t('general.dock')} className="ps-dock">
            <Switch
              id="keep-dock-icon"
              size="sm"
              checked={settings.keepDockIconOnClose}
              aria-describedby="dock-reopen-hint"
              onCheckedChange={(keepDockIconOnClose) => updateSettings({ keepDockIconOnClose })}
            />
            <div className="min-w-0 text-text-primary">
              <label htmlFor="keep-dock-icon" className="cursor-pointer">
                {t('general.keepDockIconOnClose')}
              </label>
              <p id="dock-reopen-hint" className="text-xs text-text-secondary">
                {t('general.dockReopenHint')}
              </p>
            </div>
          </SettingsItemRow>
        )}
      </SettingsSection>

      <SettingsSection
        icon={<Languages />}
        className="ps-format"
        title={t('general.languageAndFormat')}
      >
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

        <SettingsItemRow label={currentLang === 'zh' ? '时间' : 'Time'}>
          <span className="ps-readonly">{t('general.hour24')}</span>
        </SettingsItemRow>
        <SettingsItemRow label={t('general.dateTime')}>
          <span className="ui-flush-text font-mono tabular-nums text-text-primary">
            {absoluteSample}
          </span>
        </SettingsItemRow>

        <SettingsItemRow label={t('general.numbers')}>
          <span className="ui-flush-text font-mono tabular-nums text-text-primary">
            {numberSample}
          </span>
        </SettingsItemRow>
      </SettingsSection>

      <SettingsSection
        className="ps-account"
        icon={<UserRound />}
        title={t('general.accountAndLogin')}
      >
        <SettingsItemRow label={t('general.loginService')}>
          <span className="ps-readonly min-w-0 flex-1 truncate">{auth.origin || '—'}</span>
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
          <SettingsFlushButton disabled={auth.testing} onClick={() => void testConnection()}>
            <Cable size={16} /> {t('general.testConnection')}
          </SettingsFlushButton>
        </SettingsItemRow>
      </SettingsSection>

      {appVer && (
        <p className="ps-about">
          {t('general.about')} / {t('common.appName')} v{appVer}
        </p>
      )}
    </div>
  );
}
