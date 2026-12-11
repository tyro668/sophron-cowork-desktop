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
import { Badge, Switch } from '../ui';
import {
  SettingsCardFooter,
  SettingsFlushButton,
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
          <div className="flex items-center px-3">
            <Badge
              tone={CLOUD_DATASOURCE_STATUS_TONE[state.status]}
              data-testid="cloud-datasource-status"
            >
              {(state.status === 'connecting' || state.status === 'reconnecting') && (
                <Loader2 className="h-3 w-3 animate-spin" />
              )}
              {t(`cloudDatasource.status.${state.status}`)}
            </Badge>
          </div>
        }
      >
        {config ? (
          <>
            <SettingsItemRow label={t('cloudDatasource.fields.configFile')}>
              <span className="ui-flush-text truncate text-text-primary">
                {config.fileName ?? 'config.yaml'}
              </span>
            </SettingsItemRow>
            <SettingsItemRow label={t('cloudDatasource.fields.agentId')}>
              <span className="ui-flush-text font-mono text-text-primary">
                {config.agentIdMasked}
              </span>
            </SettingsItemRow>
            <SettingsItemRow label={t('cloudDatasource.fields.server')}>
              <span className="ui-flush-text truncate font-mono text-text-primary">
                {serverText}
              </span>
            </SettingsItemRow>
            <SettingsItemRow label={t('cloudDatasource.fields.token')}>
              <span className="ui-flush-text text-text-secondary">
                {config.hasToken
                  ? t('cloudDatasource.tokenSaved')
                  : t('cloudDatasource.tokenMissing')}
              </span>
            </SettingsItemRow>
            <SettingsItemRow label={t('cloudDatasource.fields.autoConnect')}>
              <div className="flex min-h-[35px] flex-1 items-center px-3">
                <Switch
                  size="sm"
                  checked={state.autoConnect}
                  disabled={busy !== null}
                  aria-label={t('cloudDatasource.fields.autoConnect')}
                  onCheckedChange={(v) =>
                    void run('auto', () => cloudDatasourceClient.setAutoConnect(v))
                  }
                />
              </div>
            </SettingsItemRow>
            {state.lastError && (
              <SettingsItemRow label={t('cloudDatasource.fields.lastError')}>
                <span className="ui-flush-text break-all text-error">{state.lastError}</span>
              </SettingsItemRow>
            )}
            <SettingsCardFooter>
              <SettingsFlushButton
                disabled={busy !== null}
                onClick={() => void run('clear', cloudDatasourceClient.clearConfig)}
              >
                {t('cloudDatasource.actions.clearConfig')}
              </SettingsFlushButton>
              <SettingsFlushButton
                disabled={busy !== null}
                onClick={() => void run('import', cloudDatasourceClient.importConfig)}
              >
                <FileUp className="h-3.5 w-3.5" />
                {t('cloudDatasource.actions.reimportConfig')}
              </SettingsFlushButton>
              {live ? (
                <SettingsFlushButton
                  variant="danger"
                  disabled={busy !== null}
                  onClick={() => void run('disconnect', cloudDatasourceClient.disconnect)}
                >
                  <Unplug className="h-3.5 w-3.5" />
                  {t('cloudDatasource.actions.disconnect')}
                </SettingsFlushButton>
              ) : (
                <SettingsFlushButton
                  variant="primary"
                  disabled={busy !== null}
                  onClick={() => void run('connect', cloudDatasourceClient.connect)}
                >
                  {busy === 'connect' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <PlugZap className="h-3.5 w-3.5" />
                  )}
                  {t('cloudDatasource.actions.connect')}
                </SettingsFlushButton>
              )}
            </SettingsCardFooter>
          </>
        ) : (
          <SettingsItemRow label={t('cloudDatasource.fields.configFile')}>
            <span className="ui-flush-text min-w-0 flex-1 text-text-muted">
              {t('cloudDatasource.notConfigured')}
            </span>
            <SettingsFlushButton
              variant="accent"
              disabled={busy !== null}
              data-testid="cloud-datasource-import"
              onClick={() => void run('import', cloudDatasourceClient.importConfig)}
            >
              <FileUp className="h-3.5 w-3.5" />
              {t('cloudDatasource.actions.importConfig')}
            </SettingsFlushButton>
          </SettingsItemRow>
        )}
      </SettingsSection>
    </div>
  );
}
