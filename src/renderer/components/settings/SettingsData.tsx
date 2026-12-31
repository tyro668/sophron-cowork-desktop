import { useEffect, useState } from 'react';
import { Database, FolderOpen } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { dataClient } from '../../features/data/api/data-client';
import { SettingsFlushButton, SettingsSection } from './SettingsSectionPrimitives';

export function SettingsData() {
  const { t } = useTranslation();
  const [path, setPath] = useState<string>();
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<'pathFailed' | 'openFailed'>();

  useEffect(() => {
    let active = true;
    async function loadPath() {
      try {
        const currentPath = await dataClient.getDuckDbPath();
        if (active) setPath(currentPath);
      } catch {
        if (active) setError('pathFailed');
      }
    }
    void loadPath();
    return () => {
      active = false;
    };
  }, []);

  async function showInFolder() {
    setOpening(true);
    setError(undefined);
    try {
      if (!(await dataClient.showDuckDbInFolder())) setError('openFailed');
    } catch {
      setError('openFailed');
    } finally {
      setOpening(false);
    }
  }

  return (
    <SettingsSection title={t('settings.duckDb.path')} icon={<Database />}>
      <div className="flex items-center gap-3 pt-1">
        <p
          className="min-w-0 flex-1 select-text truncate text-ui-body leading-relaxed text-text-secondary"
          dir="ltr"
          title={path}
        >
          {path}
        </p>
        <SettingsFlushButton
          onClick={() => void showInFolder()}
          disabled={!path || opening}
          aria-busy={opening}
        >
          <FolderOpen size={15} />
          {t('settings.duckDb.open')}
        </SettingsFlushButton>
      </div>
      {error && (
        <p role="alert" className="pt-2 text-ui-body text-error">
          {t('settings.duckDb.' + error)}
        </p>
      )}
    </SettingsSection>
  );
}
