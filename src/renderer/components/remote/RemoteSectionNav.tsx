import { Cable, Users, Settings2, ScrollText } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs';
import type { RemoteSection } from './types';

interface Props {
  activeSection: RemoteSection;
  pendingPairings: number;
  onSectionChange: (section: RemoteSection) => void;
}

export function RemoteSectionNav({ activeSection, pendingPairings, onSectionChange }: Props) {
  const { t } = useTranslation();
  const items = [
    { id: 'channels' as const, label: t('remote.navChannels'), icon: Cable },
    { id: 'users' as const, label: t('remote.navUsers'), icon: Users, count: pendingPairings },
    { id: 'global' as const, label: t('remote.navGlobal'), icon: Settings2 },
    { id: 'logs' as const, label: t('remote.navLogs'), icon: ScrollText },
  ];

  return (
    <Tabs value={activeSection} onValueChange={(v) => onSectionChange(v as RemoteSection)}>
      <div className="border-b border-border-subtle bg-surface px-4 py-2">
        <TabsList
          aria-label={t('remote.navigationLabel')}
          className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-full border border-border-muted bg-surface-muted p-1"
        >
          {items.map(({ id, label, icon: Icon, count }) => (
            <TabsTrigger
              key={id}
              value={id}
              id={`remote-nav-tab-${id}`}
              // Panels are lazily mounted — only reference one that exists.
              aria-controls={id === activeSection ? `remote-panel-${id}` : undefined}
              className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium text-text-secondary transition-colors hover:text-text-primary data-[state=active]:bg-accent-muted data-[state=active]:text-accent data-[state=active]:shadow-soft"
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{label}</span>
              {!!count && (
                <span className="min-w-4 rounded-full bg-warning/15 px-1.5 py-0.5 text-center text-[10px] font-semibold leading-none tabular-nums text-warning">
                  {count}
                </span>
              )}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
    </Tabs>
  );
}
