/**
 * 设置 → 云空间 → 云数据源：导入 / 重新导入 config.yaml、连接 / 断开、自动连接、清除配置与连接状态。
 * 这里只管理连接本身；分组和表的数据源管理在「数据 → 云空间 → 云数据源」。
 */
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { FileUp, Loader2, PlugZap, Unplug } from 'lucide-react';

import { cloudDatasourceClient } from '../../features/cloud-datasource/api/cloud-datasource-client';
import {
  isLiveStatus,
  useCloudDatasource,
} from '../../features/cloud-datasource/hooks/use-cloud-datasource';
import { CLOUD_DATASOURCE_STATUS_TONE } from '../data-view/cloud-datasource/cloud-datasource-preview';
import { Badge, Switch } from '../ui';

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="ui-form-row">
      <span className="ui-form-label items-center">{label}</span>
      <div className="ui-form-value">{children}</div>
    </div>
  );
}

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
      <section className="ui-group ui-form-flush bg-surface">
        <div className="ui-group-title justify-between gap-2">
          <span className="truncate">{t('settings.cloudDatasource')}</span>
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
        {config ? (
          <>
            <Row label={t('cloudDatasource.fields.configFile')}>
              <span className="ui-flush-text truncate">{config.fileName ?? 'config.yaml'}</span>
            </Row>
            <Row label={t('cloudDatasource.fields.agentId')}>
              <span className="ui-flush-text font-mono">{config.agentIdMasked}</span>
            </Row>
            <Row label={t('cloudDatasource.fields.server')}>
              <span className="ui-flush-text truncate font-mono">{serverText}</span>
            </Row>
            <Row label={t('cloudDatasource.fields.token')}>
              <span className="ui-flush-text">
                {config.hasToken
                  ? t('cloudDatasource.tokenSaved')
                  : t('cloudDatasource.tokenMissing')}
              </span>
            </Row>
            <Row label={t('cloudDatasource.fields.autoConnect')}>
              <div className="flex min-h-[35px] items-center px-[10px]">
                <Switch
                  size="sm"
                  checked={state.autoConnect}
                  disabled={busy !== null}
                  onCheckedChange={(v) =>
                    void run('auto', () => cloudDatasourceClient.setAutoConnect(v))
                  }
                />
              </div>
            </Row>
            {state.lastError && (
              <Row label={t('cloudDatasource.fields.lastError')}>
                <span className="ui-flush-text text-error">{state.lastError}</span>
              </Row>
            )}
            <div className="ui-form-row">
              <span className="ui-form-label items-center"></span>
              <div className="ui-form-value !flex-row items-stretch">
                <button
                  type="button"
                  disabled={busy !== null}
                  className="ui-accent-cell min-w-0 flex-1"
                  onClick={() => void run('clear', cloudDatasourceClient.clearConfig)}
                >
                  {t('cloudDatasource.actions.clearConfig')}
                </button>
                <button
                  type="button"
                  disabled={busy !== null}
                  className="ui-accent-cell min-w-0 flex-1 border-l border-border-subtle"
                  onClick={() => void run('import', cloudDatasourceClient.importConfig)}
                >
                  <FileUp className="h-3.5 w-3.5" />
                  {t('cloudDatasource.actions.reimportConfig')}
                </button>
                {live ? (
                  <button
                    type="button"
                    disabled={busy !== null}
                    className="inline-flex min-w-0 flex-1 items-center justify-center gap-1.5 border-l border-border-subtle text-xs font-medium text-error transition-colors hover:bg-error/10 disabled:opacity-50"
                    onClick={() => void run('disconnect', cloudDatasourceClient.disconnect)}
                  >
                    <Unplug className="h-3.5 w-3.5" />
                    {t('cloudDatasource.actions.disconnect')}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy !== null}
                    className="ui-accent-cell min-w-0 flex-1 border-l border-border-subtle"
                    onClick={() => void run('connect', cloudDatasourceClient.connect)}
                  >
                    {busy === 'connect' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <PlugZap className="h-3.5 w-3.5" />
                    )}
                    {t('cloudDatasource.actions.connect')}
                  </button>
                )}
              </div>
            </div>
          </>
        ) : (
          <div className="ui-form-row">
            <span className="ui-form-label items-center">
              {t('cloudDatasource.fields.configFile')}
            </span>
            <div className="ui-form-value !flex-row items-stretch">
              <span className="ui-flush-text min-w-0 flex-1">
                {t('cloudDatasource.notConfigured')}
              </span>
              <button
                type="button"
                disabled={busy !== null}
                data-testid="cloud-datasource-import"
                className="ui-accent-cell w-[140px] flex-shrink-0 border-l border-border-subtle"
                onClick={() => void run('import', cloudDatasourceClient.importConfig)}
              >
                <FileUp className="h-3.5 w-3.5" />
                {t('cloudDatasource.actions.importConfig')}
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
