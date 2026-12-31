// @vitest-environment happy-dom
import i18next from 'i18next';
import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  i18next.off('languageChanged');
  window.localStorage.clear();
  vi.unstubAllGlobals();
  vi.resetModules();
});

async function start(getLocale: () => Promise<'zh' | 'en' | null>) {
  const setLocale = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('electronAPI', { getLocale, setLocale });
  const { default: i18n, i18nReady } = await import('../../src/renderer/i18n/config');
  await i18nReady;
  return { i18n, setLocale };
}

it('moves the existing language into settings before the first render', async () => {
  window.localStorage.setItem('i18nextLng', 'zh-CN');
  const { i18n, setLocale } = await start(async () => null);
  expect(i18n.resolvedLanguage).toBe('zh');
  expect(setLocale).toHaveBeenCalledWith('zh');
  expect(window.localStorage.getItem('i18nextLng')).toBeNull();
  await i18n.changeLanguage('en');
  expect(setLocale).toHaveBeenLastCalledWith('en');
  expect(window.localStorage.getItem('i18nextLng')).toBeNull();
});

it('prefers the saved language without writing it back on every launch', async () => {
  window.localStorage.setItem('i18nextLng', 'en');
  const { i18n, setLocale } = await start(async () => 'zh');
  expect(i18n.resolvedLanguage).toBe('zh');
  expect(setLocale).not.toHaveBeenCalled();
});
