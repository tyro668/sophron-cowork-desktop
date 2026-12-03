/**
 * 设置 → 云空间 → 云数据源：导入 / 重新导入 config.yaml、连接 / 断开、自动连接、清除配置与连接状态。
 * 这里只管理连接本身；分组和表的数据源管理在「数据 → 云空间 → 云数据源」。
 */
import { useTranslation } from 'react-i18next';
import { FileUp, Loader2, PlugZap, Unplug } from 'lucide-react';

import { cloudDatasourceClient } from '../../features/cloud-datasource/api/cloud-datasource-client';
import {
  isLiveStatus,
  useCloudDatasource,
} from '../../features/cloud-datasource/hooks/use-cloud-datasource';
import { CLOUD_DATASOURCE_STATUS_TONE } from '../data-view/cloud-datasource/cloud-datasource-preview';
import { Badge, Button, Switch } from '../ui';
import {
  SettingsCardFooter,
  SettingsItemRow,
  SettingsSection,
} from './SettingsSectionPrimitives';

export function SettingsCloudDatasource() {
  const { t } = useTranslation();
  const { state, busy, run } = useCloudDatasource();

  if (!state) {
    return (
      <div className="flex min-h-[8rem] items-center justify-center text-xs text-text-muted">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      </div>
    );
  }

  const config = state.config;
  const live = isLiveStatus(state);
  const serverText = config
    ? `${config.protocol}://${config.host}:${config.port}${config.path ?? ''}`
    : '';

  return (
    <div data-testid="settings-cloud-datasource">
      <SettingsSection
        title={t('settings.cloudDatasource')}
        action={
          <Badge
            tone={CLOUD_DATASOURCE_STATUS_TONE[state.status]}
            data-testid="cloud-datasource-status"
          >
            {(state.status === 'connecting' || state.status === 'reconnecting') && (
              <Loader2 className="h-3 w-3 animate-spin" />
            )}
            {t(`cloudDatasource.status.${state.status}`)}
          </Badge>
        }
      >
        {config ? (
          <>
            <SettingsItemRow label={t('cloudDatasource.fields.configFile')}>
              <span className="max-w-[320px] truncate text-[12.5px] text-text-primary">
                {config.fileName ?? 'config.yaml'}
              </span>
            </SettingsItemRow>
            <SettingsItemRow label={t('cloudDatasource.fields.agentId')}>
              <span className="font-mono text-[12.5px] text-text-primary">
                {config.agentIdMasked}
              </span>
            </SettingsItemRow>
            <SettingsItemRow label={t('cloudDatasource.fields.server')}>
              <span className="max-w-[320px] truncate font-mono text-[12.5px] text-text-primary">
                {serverText}
              </span>
            </SettingsItemRow>
            <SettingsItemRow label={t('cloudDatasource.fields.token')}>
              <span className="text-[12.5px] text-text-secondary">
                {config.hasToken
                  ? t('cloudDatasource.tokenSaved')
                  : t('cloudDatasource.tokenMissing')}
              </span>
            </SettingsItemRow>
            <SettingsItemRow label={t('cloudDatasource.fields.autoConnect')}>
              <Switch
                size="sm"
                checked={state.autoConnect}
                disabled={busy !== null}
                aria-label={t('cloudDatasource.fields.autoConnect')}
                onCheckedChange={(v) =>
                  void run('auto', () => cloudDatasourceClient.setAutoConnect(v))
                }
              />
            </SettingsItemRow>
            {state.lastError && (
              <SettingsItemRow label={t('cloudDatasource.fields.lastError')}>
                <span className="max-w-[360px] break-all text-right text-[12px] text-error">
                  {state.lastError}
                </span>
              </SettingsItemRow>
            )}
            <SettingsCardFooter>
              <Button
                variant="ghost"
                size="sm"
                disabled={busy !== null}
                onClick={() => void run('clear', cloudDatasourceClient.clearConfig)}
              >
                {t('cloudDatasource.actions.clearConfig')}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={busy !== null}
                onClick={() => void run('import', cloudDatasourceClient.importConfig)}
              >
                <FileUp className="h-3.5 w-3.5" />
                {t('cloudDatasource.actions.reimportConfig')}
              </Button>
              {live ? (
                <Button
                  variant="danger-outline"
                  size="sm"
                  disabled={busy !== null}
                  onClick={() => void run('disconnect', cloudDatasourceClient.disconnect)}
                >
                  <Unplug className="h-3.5 w-3.5" />
                  {t('cloudDatasource.actions.disconnect')}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  size="sm"
                  disabled={busy !== null}
                  onClick={() => void run('connect', cloudDatasourceClient.connect)}
                >
                  {busy === 'connect' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <PlugZap className="h-3.5 w-3.5" />
                  )}
                  {t('cloudDatasource.actions.connect')}
                </Button>
              )}
            </SettingsCardFooter>
          </>
        ) : (
          <SettingsItemRow
            label={t('cloudDatasource.fields.configFile')}
            description={t('cloudDatasource.notConfigured')}
          >
            <Button
              variant="secondary"
              size="sm"
              disabled={busy !== null}
              data-testid="cloud-datasource-import"
              onClick={() => void run('import', cloudDatasourceClient.importConfig)}
            >
              <FileUp className="h-3.5 w-3.5" />
              {t('cloudDatasource.actions.importConfig')}
            </Button>
          </SettingsItemRow>
        )}
      </SettingsSection>
    </div>
  );
}
