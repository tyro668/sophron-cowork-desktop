/**
 * AdvancedConfigStep — settings rows for gateway port, working directory, and auto-approve settings
 */

import { useTranslation } from 'react-i18next';
import { Input, Switch } from '../ui';
import { SettingsItemRow } from '../settings/SettingsSectionPrimitives';

interface Props {
  defaultWorkingDirectory: string;
  gatewayPort: number;
  autoApproveSafeTools: boolean;
  onWorkingDirectoryChange: (value: string) => void;
  onGatewayPortChange: (value: number) => void;
  onAutoApproveChange: (value: boolean) => void;
}

export function AdvancedConfigStep({
  defaultWorkingDirectory,
  gatewayPort,
  autoApproveSafeTools,
  onWorkingDirectoryChange,
  onGatewayPortChange,
  onAutoApproveChange,
}: Props) {
  const { t } = useTranslation();

  return (
    <>
      <SettingsItemRow
        label={t('remote.defaultWorkingDirectory')}
        htmlFor="remote-working-dir"
      >
        <Input
          id="remote-working-dir"
          type="text"
          value={defaultWorkingDirectory}
          onChange={(e) => onWorkingDirectoryChange(e.target.value)}
          className="w-full font-mono text-[12.5px] sm:w-80"
          placeholder={t('remote.defaultWorkingDirectoryPlaceholder')}
        />
      </SettingsItemRow>

      <SettingsItemRow label={t('remote.gatewayPort')} htmlFor="remote-gateway-port">
        <Input
          id="remote-gateway-port"
          type="number"
          value={gatewayPort}
          onChange={(e) => onGatewayPortChange(parseInt(e.target.value) || 18789)}
          className="w-full font-mono text-[12.5px] tabular-nums sm:w-36"
          placeholder="18789"
        />
      </SettingsItemRow>

      <SettingsItemRow
        label={t('remote.autoApproveSafeTools')}
        description={t('remote.autoApproveSafeToolsDesc')}
      >
        <Switch
          size="sm"
          checked={autoApproveSafeTools}
          onCheckedChange={onAutoApproveChange}
          aria-label={t('remote.autoApproveSafeTools')}
        />
      </SettingsItemRow>
    </>
  );
}
