/**
 * GatewayControlCard — 36px flush service status header bar with start/stop control.
 */

import { useTranslation } from 'react-i18next';
import { Loader2, Power, RadioTower } from 'lucide-react';
import { Badge } from '../ui';
import { SettingsFlushButton } from '../settings/SettingsSectionPrimitives';
import type { GatewayStatus } from './types';

interface Props {
  status: GatewayStatus | null;
  isTogglingGateway: boolean;
  onToggle: () => void;
}

export function GatewayControlCard({ status, isTogglingGateway, onToggle }: Props) {
  const { t } = useTranslation();
  const running = !!status?.running;

  return (
    <div className="flex h-9 items-stretch justify-between border-b border-border-subtle bg-surface-muted/40">
      <div className="flex min-w-0 items-center gap-2 px-3">
        <RadioTower
          className={`h-3.5 w-3.5 shrink-0 ${running ? 'text-success' : 'text-text-muted'}`}
        />
        <span className="truncate text-[12px] font-semibold text-text-primary">
          {t('remote.title')}
        </span>
        <Badge tone={running ? 'success' : 'default'}>
          <span
            className={`h-1.5 w-1.5 rounded-full ${running ? 'bg-success' : 'bg-text-muted/70'}`}
          />
          {running ? t('remote.statusRunning') : t('remote.statusStopped')}
        </Badge>
      </div>
      <SettingsFlushButton
        variant={running ? 'danger' : 'primary'}
        onClick={onToggle}
        disabled={isTogglingGateway}
      >
        {isTogglingGateway ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <Power className="h-3.5 w-3.5" />
        )}
        {running ? t('remote.stopService') : t('remote.startService')}
      </SettingsFlushButton>
    </div>
  );
}
