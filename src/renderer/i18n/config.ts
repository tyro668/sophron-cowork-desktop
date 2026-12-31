import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';

import enTranslations from '../../shared/i18n/locales/en.json';
import zhTranslations from '../../shared/i18n/locales/zh.json';

async function initializeI18n(): Promise<void> {
  const api = typeof window === 'undefined' ? undefined : window.electronAPI;
  const saved = api?.getLocale ? await api.getLocale().catch(console.error) : undefined;

  await i18n
    .use(LanguageDetector)
    .use(initReactI18next)
    .init({
      lng: saved || undefined,
      resources: {
        en: { translation: enTranslations },
        zh: { translation: zhTranslations },
      },
      fallbackLng: 'en',
      supportedLngs: ['en', 'zh'],
      interpolation: { escapeValue: false },
      pluralSeparator: '_',
      contextSeparator: '_',
      detection: {
        order: saved === null ? ['localStorage', 'navigator'] : ['navigator'],
        convertDetectedLanguage: (language) => language.split('-')[0].toLowerCase(),
        caches: [],
      },
    });

  if (!api?.setLocale) return;
  const save = (locale: string) => api.setLocale(locale.startsWith('zh') ? 'zh' : 'en');
  // Only an explicit null indicates first use. A failed read must not overwrite the saved choice.
  if (saved === null) {
    try {
      await save(i18n.language);
      window.localStorage.removeItem('i18nextLng');
    } catch (error) {
      console.error(error);
    }
  }
  i18n.on('languageChanged', (locale) => {
    void save(locale).catch(console.error);
  });
}

export const i18nReady = initializeI18n();
export default i18n;
