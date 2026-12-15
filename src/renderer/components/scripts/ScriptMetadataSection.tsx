import {
  ArrowUpRight,
  CircleCheck,
  Folder,
  FolderOpen,
  MessageSquare,
  FileCode2,
  CodeXml,
  Sparkles,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type {
  ScriptPackageSummary,
  ScriptRuntime,
} from '../../../shared/automation/script-package';

import { formatDisplayPath } from '../data-view/shared';
import { pillAccentClass } from '../ui/pill-styles';
import { SecretsEditor } from '../secrets/secrets-ui';

interface ScriptOriginInfo {
  sessionId: string;
  sessionTitle: string;
  turn: number;
}

interface ScriptMetadataSectionProps {
  packageId?: string;
  summary: ScriptPackageSummary | null;
  secretsKey: number;
  generating: boolean;
  origin?: ScriptOriginInfo | null;
  originSessionExists: boolean;
  runtimeLabel: (runtime: ScriptRuntime) => string;
  onOpenFolder: () => void;
  onOpenOriginSession: (sessionId: string) => void;
}

export function ScriptMetadataSection({
  packageId,
  summary,
  secretsKey,
  generating,
  origin,
  originSessionExists,
  runtimeLabel,
  onOpenFolder,
  onOpenOriginSession,
}: ScriptMetadataSectionProps) {
  const { t } = useTranslation();

  const path = summary?.dir ? formatDisplayPath(summary.dir) : t('scripts.editor.folderPending');
  return (
    <section className="se-meta se-card">
      <div className="se-banner">
        <h2 className="se-heading">{t('schedule.script.package')}</h2>
        <button
          type="button"
          disabled={!packageId}
          onClick={onOpenFolder}
          className="mt-2 flex items-center gap-1.5 text-xs font-medium text-accent hover:underline disabled:opacity-50"
        >
          <FolderOpen size={15} />
          {t('scripts.editor.openFolder')}
          <ArrowUpRight size={13} />
        </button>
        <div className="se-folder" aria-hidden="true">
          <CodeXml size={22} />
          <Sparkles size={15} />
        </div>
      </div>
      <dl>
        <div>
          <dt>{t('scripts.editor.entryFile')}</dt>
          <dd>
            <FileCode2 size={15} />
            <span className="truncate" title={summary?.entry}>
              {summary?.entry || '—'}
            </span>
          </dd>
        </div>
        <div>
          <dt>{t('scripts.editor.environment')}</dt>
          <dd>{summary ? summary.runtimeVersion || runtimeLabel(summary.runtime) : '—'}</dd>
        </div>
        <div>
          <dt>{t('scripts.editor.dependencies')}</dt>
          <dd>
            {!summary ? (
              '—'
            ) : summary.depsReady ? (
              <span className="inline-flex items-center gap-2 text-success">
                <CircleCheck size={14} />
                {t('scripts.editor.ready')}
              </span>
            ) : (
              t('schedule.script.depsOnFirstRun')
            )}
          </dd>
        </div>
        <div className="se-secrets">
          <dt>{t('secrets.label')}</dt>
          <dd>
            <SecretsEditor
              kind="script"
              ownerId={packageId}
              refreshKey={secretsKey}
              disabled={generating}
            />
          </dd>
        </div>
      </dl>
      <div className="se-path">
        <span className="flex items-center gap-2 text-text-muted">
          <Folder size={14} />
          {t('scripts.editor.path')}
        </span>
        <div dir="rtl" title={summary?.dir} className="mt-2 select-text truncate text-left">
          <bdi dir="ltr">{path}</bdi>
        </div>
      </div>
      {origin && (
        <div className="se-path" data-testid="script-origin">
          <div className="flex items-center gap-2">
            <MessageSquare size={15} />
            <span className="truncate">
              {originSessionExists
                ? t('chatScript.sourceValue', { title: origin.sessionTitle, turn: origin.turn })
                : t('chatScript.sourceDeleted', { title: origin.sessionTitle })}
            </span>
          </div>
          <button
            type="button"
            disabled={!originSessionExists}
            onClick={() => onOpenOriginSession(origin.sessionId)}
            data-testid="script-origin-open"
            className={`${pillAccentClass} mt-2 text-xs`}
          >
            {t('chatScript.openConversation')}
          </button>
        </div>
      )}
    </section>
  );
}
