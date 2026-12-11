import { Loader2, Save } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { SettingsCardFooter, SettingsFlushButton } from '../settings/SettingsSectionPrimitives';
import { AdvancedConfigStep } from './AdvancedConfigStep';

interface RemoteGlobalSettingsSectionProps {
  defaultWorkingDirectory: string;
  gatewayPort: number;
  autoApproveSafeTools: boolean;
  isSaving: boolean;
  onWorkingDirectoryChange: (value: string) => void;
  onGatewayPortChange: (value: number) => void;
  onAutoApproveChange: (value: boolean) => void;
  onSave: () => void;
}

export function RemoteGlobalSettingsSection({
  defaultWorkingDirectory,
  gatewayPort,
  autoApproveSafeTools,
  isSaving,
  onWorkingDirectoryChange,
  onGatewayPortChange,
  onAutoApproveChange,
  onSave,
}: RemoteGlobalSettingsSectionProps) {
  const { t } = useTranslation();

  return (
    <section
      id="remote-panel-global"
      role="tabpanel"
      aria-labelledby="remote-nav-tab-global"
      className="ui-form-flush mx-3 mt-3 rounded-2xl bg-surface-muted pb-1.5 bg-surface"
    >
      <AdvancedConfigStep
        defaultWorkingDirectory={defaultWorkingDirectory}
        gatewayPort={gatewayPort}
        autoApproveSafeTools={autoApproveSafeTools}
        onWorkingDirectoryChange={onWorkingDirectoryChange}
        onGatewayPortChange={onGatewayPortChange}
        onAutoApproveChange={onAutoApproveChange}
      />

      <SettingsCardFooter>
        <SettingsFlushButton variant="primary" onClick={onSave} disabled={isSaving}>
          {isSaving ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Save className="h-3.5 w-3.5" />
          )}
          {t('remote.saveGlobalSettings')}
        </SettingsFlushButton>
      </SettingsCardFooter>
    </section>
  );
}
