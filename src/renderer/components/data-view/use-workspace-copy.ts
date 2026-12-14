import { useTranslation } from 'react-i18next';
import copy from './workspace-copy.json';

export function useWorkspaceCopy() {
  const { i18n } = useTranslation();
  return (i18n?.resolvedLanguage ?? i18n?.language ?? 'zh').startsWith('en') ? copy.en : copy.zh;
}
