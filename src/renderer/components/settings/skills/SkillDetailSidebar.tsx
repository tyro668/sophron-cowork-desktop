import { MessageSquare, ListChecks, Check, Plus, Power, PowerOff, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '../../../store';
import type { PluginCatalogItemV2, Skill } from '../../../types';
import { Button } from '../../ui/button';
import {
  formatSkillDate,
  getSkillVisualIcon,
  skillUsageCount,
  type SkillTableItem,
} from './skill-helpers';
import { SkillTypeBadge } from './SkillTablePrimitives';

interface SkillDetailSidebarProps {
  selectedItem: SkillTableItem;
  selectedSkill: Skill | null;
  selectedPlugin: PluginCatalogItemV2 | null;
  selectedPluginInstalled: boolean;
  usageCounts: Record<string, number>;
  pluginActionKey: string | null;
  isLoading: boolean;
  onToggleEnabled: (skill: Skill) => void;
  onSelectedDeleteOrInstall: () => void;
}

export function SkillDetailSidebar({
  selectedItem,
  selectedSkill,
  selectedPlugin,
  selectedPluginInstalled,
  usageCounts,
  pluginActionKey,
  isLoading,
  onToggleEnabled,
  onSelectedDeleteOrInstall,
}: SkillDetailSidebarProps) {
  const { t } = useTranslation();
  const SelectedIcon = getSkillVisualIcon(selectedItem.name, selectedItem.type);

  return (
    <aside className="ps-card ps-skill-detail">
      <div className="scrollbar-hover min-h-0 flex-1 overflow-y-auto">
        <div className="flex items-center gap-4">
          <SelectedIcon className="ps-icon" data-skill={selectedItem.name.toLowerCase()} />
          <h3
            className="min-w-0 flex-1 truncate text-[22px] font-semibold"
            title={selectedItem.name}
          >
            {selectedItem.name}
          </h3>
          <SkillTypeBadge item={selectedItem} />
        </div>
        {selectedItem.tags.length > 0 && (
          <section className="ps-capabilities">
            <h4 className="ps-title">
              <ListChecks size={18} />
              {t('skills.workspace.supportedCapabilities')}
            </h4>
            {selectedItem.tags.map((tag) => (
              <div key={`${selectedItem.id}:${tag}`} className="flex min-h-11 items-center gap-3">
                <Check size={17} className="shrink-0 text-accent" />
                <span className="min-w-0 flex-1 break-words">{tag}</span>
              </div>
            ))}
          </section>
        )}
        <dl className="ps-skill-stats">
          <dt>{t('skills.workspace.recentCallsLabel')}</dt>
          <dd>
            {selectedSkill
              ? t('skills.workspace.recentCallsCount', {
                  count: skillUsageCount(usageCounts, selectedSkill),
                })
              : '—'}
          </dd>
          <dt>{t('skills.workspace.table.updatedAt')}</dt>
          <dd>{formatSkillDate(selectedItem.updatedAt)}</dd>
        </dl>
        <details key={selectedItem.id} open={!selectedItem.tags.length}>
          <summary className="cursor-pointer text-sm text-text-muted">
            {t('skills.workspace.detailsTitle')}
          </summary>
          <p className="my-3 break-words text-sm text-text-secondary">
            {selectedItem.description || t('skills.installSkillsDesc')}
          </p>
          {selectedSkill && (
            <div className="ui-form-row !pr-0">
              <span className="ui-form-label items-center">
                {t('skills.workspace.chatDisplay')}
              </span>
              <div className="ui-form-value !flex-row items-center px-[10px]">
                <span className="inline-flex h-6 items-center gap-1 rounded-md border border-accent/20 bg-accent-muted px-2 text-[12px] text-accent-text">
                  <SelectedIcon className="h-3 w-3" />
                  {t('skills.workspace.usedSkillChip', { name: selectedSkill.name })}
                </span>
              </div>
            </div>
          )}
          <div className="ui-form-row !pr-0">
            <span className="ui-form-label items-center">{t('skills.workspace.source')}</span>
            <div className="ui-form-value">
              <span className="ui-flush-text text-text-secondary">
                {selectedItem.kind === 'plugin'
                  ? t('skills.skillHubSource')
                  : selectedItem.type === 'builtin'
                    ? t('skills.workspace.systemBuiltin')
                    : t('skills.customSkills')}
              </span>
            </div>
          </div>
          {selectedSkill?.path && (
            <div className="ui-form-row !pr-0">
              <span className="ui-form-label items-center">{t('skills.workspace.directory')}</span>
              <div className="ui-form-value" title={selectedSkill.path}>
                <span className="ui-flush-text truncate font-mono text-[11.5px] text-text-secondary">
                  {selectedSkill.path}
                </span>
              </div>
            </div>
          )}
        </details>
      </div>
      {selectedSkill && (
        <div className="ps-skill-buttons flex shrink-0 flex-wrap items-center gap-3">
          <Button
            variant="secondary"
            size="md"
            disabled={isLoading}
            onClick={() => onToggleEnabled(selectedSkill)}
          >
            {selectedSkill.enabled ? (
              <PowerOff className="h-3.5 w-3.5" />
            ) : (
              <Power className="h-3.5 w-3.5" />
            )}
            {selectedSkill.enabled ? t('skills.pluginDisable') : t('skills.pluginEnable')}
          </Button>
          <Button
            variant="primary"
            size="md"
            disabled={!selectedSkill.enabled}
            onClick={() => {
              const store = useAppStore.getState();
              store.setPendingSkillMention(selectedSkill.name);
              store.setMainView('chat');
              store.setActiveSession(null);
              store.setShowSettings(false);
            }}
          >
            <MessageSquare className="h-3.5 w-3.5" />
            {t('skills.workspace.useInChat')}
          </Button>
        </div>
      )}

      {(selectedPlugin || (selectedSkill && selectedSkill.type !== 'builtin')) && (
        <div className="flex items-center justify-end border-t border-border-muted bg-surface px-3.5 py-2.5">
          <button
            type="button"
            onClick={onSelectedDeleteOrInstall}
            disabled={
              (!selectedPlugin && (!selectedSkill || selectedSkill.type === 'builtin')) ||
              selectedPluginInstalled ||
              pluginActionKey !== null ||
              isLoading
            }
            className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-full px-4 text-[12.5px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
              selectedPlugin
                ? 'bg-cta text-cta-foreground shadow-soft hover:bg-cta-hover'
                : 'border border-error/35 bg-surface text-error hover:bg-error/10'
            }`}
          >
            {selectedPlugin ? <Plus className="h-3.5 w-3.5" /> : <Trash2 className="h-3.5 w-3.5" />}
            {selectedPlugin
              ? selectedPluginInstalled
                ? t('skills.pluginInstalled')
                : t('skills.pluginInstall')
              : t('skills.pluginManageUninstall')}
          </button>
        </div>
      )}
    </aside>
  );
}
