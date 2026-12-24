import { Loader2, Save } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { SettingsCardFooter, SettingsFlushButton } from '../settings/SettingsSectionPrimitives';
import { AdvancedConfigStep } from './AdvancedConfigStep';

interface RemoteGlobalSettingsSectionProps {
  defaultWorkingDirectory: string;
  gatewayPort: string;
  portValid: boolean;
  autoApproveSafeTools: boolean;
  isSaving: boolean;
  onWorkingDirectoryChange: (value: string) => void;
  onGatewayPortChange: (value: string) => void;
  onAutoApproveChange: (value: boolean) => void;
  onSave: () => void;
}

export function RemoteGlobalSettingsSection({
  defaultWorkingDirectory,
  gatewayPort,
  portValid,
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
      className="ui-form-flush border-b border-border-subtle bg-surface"
    >
      <AdvancedConfigStep
        defaultWorkingDirectory={defaultWorkingDirectory}
        gatewayPort={gatewayPort}
        portValid={portValid}
        autoApproveSafeTools={autoApproveSafeTools}
        onWorkingDirectoryChange={onWorkingDirectoryChange}
        onGatewayPortChange={onGatewayPortChange}
        onAutoApproveChange={onAutoApproveChange}
      />

      <SettingsCardFooter>
        <SettingsFlushButton variant="primary" onClick={onSave} disabled={isSaving || !portValid}>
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
