import { useTranslation } from 'react-i18next';
import { ChevronRight } from 'lucide-react';
import { ChannelBrandIcon } from './ChannelBrandIcon';
import { CHANNEL_STATE_DOT_CLASS, getChannelState } from './channel-state';
import { SettingsFlushButton } from '../settings/SettingsSectionPrimitives';
import type { RemoteChannelType, RemoteChannelViewModel } from './types';

interface Props {
  channels: RemoteChannelViewModel[];
  onSelect: (channel: RemoteChannelType) => void;
  onManage: (channel: RemoteChannelType) => void;
}

export function ChannelList({ channels, onSelect, onManage }: Props) {
  const { t } = useTranslation();
  return (
    <section
      aria-label={t('remote.channelListTitle')}
      className="divide-y divide-border-subtle border-b border-border-subtle bg-surface"
    >
      {channels.map((channel) => {
        const state = getChannelState(channel);
        const configured = channel.configured;
        return (
          <div
            key={channel.type}
            className="flex h-11 items-stretch justify-between transition-colors hover:bg-surface-hover/50"
          >
            <div className="flex min-w-0 flex-1 items-center gap-2.5 px-3">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center border border-border-subtle bg-surface-muted">
                <ChannelBrandIcon type={channel.type} className="h-4 w-4" />
              </span>
              <h3 className="shrink-0 text-[12.5px] font-medium text-text-primary">
                {channel.name}
              </h3>
              {configured && (
                <span
                  className={`inline-flex shrink-0 items-center gap-1 text-[11.5px] ${
                    state === 'error' ? 'text-error' : 'text-text-muted'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${CHANNEL_STATE_DOT_CLASS[state]}`}
                  />
                  {t(`remote.channelState.${state}`)}
                </span>
              )}
              {channel.error && (
                <span className="min-w-0 truncate text-[11.5px] text-error">{channel.error}</span>
              )}
            </div>

            {configured ? (
              <SettingsFlushButton onClick={() => onManage(channel.type)}>
                {t('remote.manageChannel')}
                <ChevronRight className="h-3.5 w-3.5 text-text-muted" />
              </SettingsFlushButton>
            ) : (
              <SettingsFlushButton variant="accent" onClick={() => onSelect(channel.type)}>
                {t('remote.configureChannel')}
              </SettingsFlushButton>
            )}
          </div>
        );
      })}
    </section>
  );
}
