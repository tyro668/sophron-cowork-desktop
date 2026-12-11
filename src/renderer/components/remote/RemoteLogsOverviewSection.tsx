import { useTranslation } from 'react-i18next';
import { ChannelBrandIcon } from './ChannelBrandIcon';
import { CHANNEL_STATE_DOT_CLASS, getChannelState } from './channel-state';
import type { RemoteChannelViewModel } from './types';

interface RemoteLogsOverviewSectionProps {
  channels: RemoteChannelViewModel[];
}

export function RemoteLogsOverviewSection({ channels }: RemoteLogsOverviewSectionProps) {
  const { t } = useTranslation();

  return (
    <section
      id="remote-panel-logs"
      role="tabpanel"
      aria-labelledby="remote-nav-tab-logs"
      className="border-b border-border-subtle bg-surface"
    >
      <div className="ui-group-title">{t('remote.runtimeOverview')}</div>

      <div className="divide-y divide-border-subtle">
        {channels.map((channel) => {
          const channelState = getChannelState(channel);
          return (
            <div
              key={channel.type}
              className="flex h-9 items-center justify-between gap-3 px-3 transition-colors hover:bg-surface-hover/50"
            >
              <div className="flex items-center gap-2 text-[12.5px] font-medium text-text-primary">
                <ChannelBrandIcon type={channel.type} className="h-4 w-4" />
                {channel.name}
              </div>
              <span className="inline-flex items-center gap-1.5 text-[12px] text-text-muted">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${CHANNEL_STATE_DOT_CLASS[channelState]}`}
                />
                <span>{t(`remote.channelState.${channelState}`)}</span>
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
