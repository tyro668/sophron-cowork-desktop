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
    <section aria-label={t('remote.channelListTitle')} className="space-y-1.5 bg-surface p-2.5">
      {channels.map((channel) => {
        const state = getChannelState(channel);
        const configured = channel.configured;
        return (
          <div
            key={channel.type}
            className="flex min-h-[48px] items-center justify-between gap-3 rounded-xl px-3 py-2 transition-colors hover:bg-surface-hover"
          >
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-border-subtle bg-surface-muted">
                <ChannelBrandIcon type={channel.type} className="h-4 w-4" />
              </span>
              <h3 className="shrink-0 text-[13px] font-medium text-text-primary">{channel.name}</h3>
              {configured && (
                <span
                  className={`inline-flex shrink-0 items-center gap-1 text-[11.5px] ${
                    state === 'error' ? 'text-error' : 'text-text-secondary'
                  }`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${CHANNEL_STATE_DOT_CLASS[state]}`} />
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
              <SettingsFlushButton variant="primary" onClick={() => onSelect(channel.type)}>
                {t('remote.configureChannel')}
              </SettingsFlushButton>
            )}
          </div>
        );
      })}
    </section>
  );
}
