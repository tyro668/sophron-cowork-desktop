import { ChevronRight, History, Ellipsis } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  scriptSnapshotKey,
  type ScriptPackageVersion,
} from '../../../shared/automation/script-package';
import { roundIconButtonClass } from '../ui/pill-styles';
import { SCRIPT_SOURCE_KEYS } from './labels';

interface TimelineProps {
  versions: ScriptPackageVersion[];
  notes: Record<string, string>;
  editing: boolean;
  disabled: boolean;
  selected: number | null;
  prompt: string;
  base: number | null;
  onOpen: (version: number) => void;
  onManage: () => void;
  shortTime: (time: number) => string;
}
export function ScriptTimeline({
  versions,
  notes,
  editing,
  disabled,
  selected,
  prompt,
  base,
  onOpen,
  onManage,
  shortTime,
}: TimelineProps) {
  const { t } = useTranslation();
  return (
    <section className="se-card se-history">
      <div className="flex items-center justify-between border-b border-border-muted pb-3">
        <h2 className="se-heading flex items-center gap-2">
          <History className="text-accent" size={18} />
          {t('scripts.editor.history')}
        </h2>
        <button
          type="button"
          className={roundIconButtonClass}
          disabled={disabled || !versions.length}
          aria-label={t('scripts.editor.allVersions')}
          title={t('scripts.editor.allVersions')}
          data-testid="script-versions"
          onClick={onManage}
        >
          <Ellipsis size={17} />
        </button>
      </div>
      <div className="se-track">
        {editing && (
          <div className="se-event" data-active="true">
            <div>
              <b>{t('scripts.editor.current')}</b>
              <span>{t('scripts.editor.editing')}</span>
            </div>
            <p className="truncate">{prompt || t('scripts.editor.ruleLabel')}</p>
            <small>
              {base == null
                ? t('scripts.editor.baseScratch')
                : t('scripts.editor.based', { version: base })}
            </small>
          </div>
        )}
        {versions.map((v) => {
          const text =
            notes[scriptSnapshotKey(v)] || v.rulePrompt || t(SCRIPT_SOURCE_KEYS[v.source]);
          return (
            <button
              type="button"
              key={v.version}
              data-version={v.version}
              className="se-event"
              data-active={!editing && selected === v.version}
              data-status={v.status}
              disabled={disabled}
              aria-current={!editing && selected === v.version ? 'true' : undefined}
              onClick={() => onOpen(v.version)}
            >
              <div>
                <b>v{v.version}</b>
                <span>{t(`scripts.status.${v.status}`)}</span>
                <ChevronRight className="ml-auto text-text-muted" size={15} />
              </div>
              <p className="truncate" title={text}>
                {text}
              </p>
              <small>
                {shortTime(v.updatedAt)}
                {v.baseVersion && v.baseVersion !== v.version
                  ? ` · ${t('scripts.editor.based', { version: v.baseVersion })}`
                  : null}
              </small>
            </button>
          );
        })}
      </div>
    </section>
  );
}
