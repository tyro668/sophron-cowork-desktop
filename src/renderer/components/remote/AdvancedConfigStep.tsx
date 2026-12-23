/**
 * AdvancedConfigStep — settings rows for gateway port, working directory, and auto-approve settings
 */

import { useTranslation } from 'react-i18next';
import { Switch } from '../ui';
import { SettingsItemRow } from '../settings/SettingsSectionPrimitives';

interface Props {
  defaultWorkingDirectory: string;
  gatewayPort: string;
  portValid: boolean;
  autoApproveSafeTools: boolean;
  onWorkingDirectoryChange: (value: string) => void;
  onGatewayPortChange: (value: string) => void;
  onAutoApproveChange: (value: boolean) => void;
}

export function AdvancedConfigStep({
  defaultWorkingDirectory,
  gatewayPort,
  portValid,
  autoApproveSafeTools,
  onWorkingDirectoryChange,
  onGatewayPortChange,
  onAutoApproveChange,
}: Props) {
  const { t } = useTranslation();

  return (
    <>
      <SettingsItemRow label={t('remote.defaultWorkingDirectory')} htmlFor="remote-working-dir">
        <input
          id="remote-working-dir"
          type="text"
          value={defaultWorkingDirectory}
          onChange={(e) => onWorkingDirectoryChange(e.target.value)}
          className="font-mono text-text-primary placeholder:font-sans placeholder:text-text-muted focus:bg-surface-hover/40 focus:outline-none"
          placeholder={t('remote.defaultWorkingDirectoryPlaceholder')}
        />
      </SettingsItemRow>

      <SettingsItemRow label={t('remote.gatewayPort')} htmlFor="remote-gateway-port">
        <input
          id="remote-gateway-port"
          type="number"
          min={1}
          max={65535}
          step={1}
          aria-invalid={!portValid}
          aria-describedby={!portValid ? 'remote-port-error' : undefined}
          value={gatewayPort}
          onChange={(e) => onGatewayPortChange(e.target.value)}
          className="font-mono tabular-nums text-text-primary placeholder:text-text-muted focus:bg-surface-hover/40 focus:outline-none"
          placeholder="18789"
        />
        {!portValid && (
          <span id="remote-port-error" role="alert" className="text-xs text-error">
            {t('remote.invalidGatewayPort')}
          </span>
        )}
      </SettingsItemRow>

      <SettingsItemRow label={t('remote.autoApproveSafeTools')}>
        <div className="flex min-h-[35px] flex-1 items-center px-3">
          <Switch
            size="sm"
            checked={autoApproveSafeTools}
            onCheckedChange={onAutoApproveChange}
            aria-label={t('remote.autoApproveSafeTools')}
          />
        </div>
      </SettingsItemRow>
    </>
  );
}
