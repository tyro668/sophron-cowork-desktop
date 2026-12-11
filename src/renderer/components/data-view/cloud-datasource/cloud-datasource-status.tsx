/**
 * 云数据源状态徽标、设置入口与运行日志弹窗。
 */
import { useCallback, useMemo, type KeyboardEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';

import type { CloudDatasourceState, CloudDatasourceStatus } from '../../../../shared/contracts';
import { isCloudDatasourceBadgeClickable } from '../../../../shared/contracts';
import { useAppStore } from '../../../store';
import { Badge, Dialog, DialogBody, DialogTitle, cn, type BadgeTone } from '../../ui';
import { pillSecondaryClass } from '../../ui/pill-styles';
import { formatDateTime } from '../shared';

export const CLOUD_SPACE_SETTINGS_TAB = 'cloud-space';

const REMOTE_ENV_KEYS = [
  'baseUrl',
  'rowcountTimout',
  'contentTimout',
  's3InternalCooldownTime',
  'tableHeartbeatInterval',
  'maxSyncExcelSize',
  'maxColSize',
];

function FormRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="ui-form-row">
      <span className="ui-form-label items-center">{label}</span>
      <div className="ui-form-value">{children}</div>
    </div>
  );
}

/** 标题后的状态徽标：已连接绿、连接中黄、未连接灰、连接失败红，对齐分析空间 Badge 样式。 */
export function datasourceStatusBadge(state: CloudDatasourceState): {
  tone: BadgeTone;
  labelKey: string;
} {
  const status: CloudDatasourceStatus = state.status;
  if (status === 'connected') return { tone: 'success', labelKey: 'connected' };
  if (status === 'connecting') return { tone: 'warning', labelKey: 'connecting' };
  if (status === 'reconnecting') return { tone: 'warning', labelKey: 'reconnecting' };
  if (state.lastError || status === 'offline') {
    return { tone: 'error', labelKey: state.lastError ? 'failed' : 'offline' };
  }
  return { tone: 'default', labelKey: 'idle' };
}

export function CloudDatasourceStatusBadge({
  state,
  connecting = false,
  onClick,
}: {
  state: CloudDatasourceState;
  connecting?: boolean;
  onClick: () => void;
}) {
  const { t } = useTranslation();
  const badge = datasourceStatusBadge(
    connecting && state.status !== 'connected'
      ? { ...state, status: 'connecting', lastError: null }
      : state
  );
  const inFlight = connecting || state.status === 'connecting' || state.status === 'reconnecting';
  const clickable = !inFlight && isCloudDatasourceBadgeClickable(state);
  const title = clickable
    ? t('cloudDatasource.actions.clickToConnect')
    : state.status === 'connected'
      ? t('cloudDatasource.status.connected')
      : (state.lastError ?? undefined);

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!clickable) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      event.stopPropagation();
      onClick();
    }
  };

  return (
    <Badge
      tone={badge.tone}
      data-testid="cloud-datasource-status"
      data-clickable={clickable ? 'true' : 'false'}
      role={clickable ? 'button' : undefined}
      tabIndex={clickable ? 0 : undefined}
      aria-disabled={!clickable}
      title={title}
      onClick={
        clickable
          ? (event) => {
              event.stopPropagation();
              onClick();
            }
          : undefined
      }
      onKeyDown={onKeyDown}
      className={cn(clickable ? 'cursor-pointer' : 'cursor-default')}
    >
      {inFlight && <Loader2 className="h-3 w-3 animate-spin" />}
      {t(`cloudDatasource.status.${badge.labelKey}`)}
    </Badge>
  );
}

/** 打开「设置 → 云空间」。 */
export function useOpenCloudSpaceSettings() {
  const setSettingsTab = useAppStore((s) => s.setSettingsTab);
  const setShowSettings = useAppStore((s) => s.setShowSettings);
  return useCallback(() => {
    setSettingsTab(CLOUD_SPACE_SETTINGS_TAB);
    setShowSettings(true);
  }, [setSettingsTab, setShowSettings]);
}

export function CloudDatasourceLogDialog({
  open,
  state,
  onOpenChange,
}: {
  open: boolean;
  state: CloudDatasourceState;
  onOpenChange: (open: boolean) => void;
}) {
  const { t, i18n } = useTranslation();
  const remoteEnvEntries = useMemo(
    () =>
      state.remoteEnv
        ? REMOTE_ENV_KEYS.filter((k) => state.remoteEnv?.[k] !== undefined).map(
            (k) => [k, String(state.remoteEnv?.[k])] as const
          )
        : [],
    [state.remoteEnv]
  );

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      className="w-[min(640px,92vw)] gap-0 overflow-hidden rounded-[20px] border border-border bg-surface p-0 shadow-elevated"
      ariaLabel={t('cloudDatasource.actions.activityLog')}
    >
      <div className="flex h-14 flex-shrink-0 items-center border-b border-border-subtle bg-surface px-6">
        <DialogTitle className="text-[15px]">
          {t('cloudDatasource.actions.activityLog')}
        </DialogTitle>
      </div>
      <DialogBody
        className="ui-dialog-pad max-h-[70vh] space-y-3 overflow-auto bg-background-secondary p-4"
        data-testid="cloud-datasource-runtime"
      >
        <section className="ui-group ui-form-flush bg-surface">
          <h4 className="ui-group-title">{t('cloudDatasource.sections.status')}</h4>
          <FormRow label={t('cloudDatasource.fields.agentId')}>
            <span className="ui-flush-text font-mono">{state.config?.agentIdMasked}</span>
          </FormRow>
          <FormRow label={t('cloudDatasource.fields.connectedAt')}>
            <span className="ui-flush-text">
              {state.connectedAt ? formatDateTime(state.connectedAt) : t('cloudDatasource.none')}
            </span>
          </FormRow>
          <FormRow label={t('cloudDatasource.fields.remoteEnv')}>
            {remoteEnvEntries.length > 0 ? (
              <div className="grid min-h-[35px] grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 px-[10px] py-1 font-mono text-[12px]">
                {remoteEnvEntries.map(([k, v]) => (
                  <div key={k} className="contents">
                    <span className="text-text-muted">{k}</span>
                    <span className="truncate">{v}</span>
                  </div>
                ))}
              </div>
            ) : (
              <span className="ui-flush-text text-text-muted">{t('cloudDatasource.none')}</span>
            )}
          </FormRow>
          <FormRow label={t('cloudDatasource.fields.lastError')}>
            <span className={`ui-flush-text ${state.lastError ? 'text-error' : 'text-text-muted'}`}>
              {state.lastError ?? t('cloudDatasource.none')}
            </span>
          </FormRow>
        </section>
        <section
          className="ui-group ui-form-flush bg-surface"
          data-testid="cloud-datasource-activity"
        >
          <h4 className="ui-group-title">{t('cloudDatasource.sections.activity')}</h4>
          {state.activities.length === 0 ? (
            <div className="flex h-10 items-center px-3 text-[13px] text-text-muted">
              {t('cloudDatasource.emptyActivity')}
            </div>
          ) : (
            <ul className="max-h-60 overflow-y-auto font-mono text-[12px]">
              {state.activities.map((a, i) => (
                <li
                  key={`${a.at}-${i}`}
                  className="flex h-8 items-center gap-3 border-b border-border-subtle px-3 last:border-b-0"
                >
                  <span className="w-[72px] flex-shrink-0 text-text-muted">
                    {new Date(a.at).toLocaleTimeString(i18n.language, { hour12: false })}
                  </span>
                  <span
                    className={
                      a.type === 'error'
                        ? 'w-16 flex-shrink-0 text-error'
                        : 'w-16 flex-shrink-0 text-text-secondary'
                    }
                  >
                    {a.type}
                  </span>
                  <span className="flex-shrink-0 text-text-primary">{a.event}</span>
                  <span className="min-w-0 truncate text-text-muted" title={a.detail}>
                    {[a.tableName, a.detail].filter(Boolean).join(' · ')}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </DialogBody>
      <div className="flex flex-shrink-0 items-center justify-end border-t border-border-subtle bg-surface px-6 py-3.5">
        <button type="button" onClick={() => onOpenChange(false)} className={pillSecondaryClass}>
          {t('cloudDatasource.actions.close')}
        </button>
      </div>
    </Dialog>
  );
}
