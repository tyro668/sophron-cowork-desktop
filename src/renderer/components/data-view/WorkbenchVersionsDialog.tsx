import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Dialog } from '../ui/dialog';
import {
  RawTableVersionHistoryPanel,
  type HistoryVersionDiff,
  type HistoryVersionLike,
} from './raw-table-version-history';

interface WorkbenchVersionsDialogProps<V extends HistoryVersionLike> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  versions: V[];
  currentVersion?: V;
  currentVersionId?: string;
  loading: boolean;
  deletingVersionId: string | null;
  publishingVersionId: string | null;
  maxWidthClassName?: string;
  headerTestId?: string;
  onDelete: (version: V) => void;
  onPublish: (version: V) => void;
  sourceOf?: (version: V) => string;
  diffOf?: (version: V, current: V | undefined) => HistoryVersionDiff | null;
  onOpen?: (version: V) => void;
}

export function WorkbenchVersionsDialog<V extends HistoryVersionLike>({
  open,
  onOpenChange,
  versions,
  currentVersion,
  currentVersionId,
  loading,
  deletingVersionId,
  publishingVersionId,
  maxWidthClassName = 'max-w-[840px]',
  headerTestId,
  onDelete,
  onPublish,
  sourceOf,
  diffOf,
  onOpen,
}: WorkbenchVersionsDialogProps<V>) {
  const { t } = useTranslation();

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      ariaLabel={t('data.rawTables.editor.versionHistory')}
      className={`w-full ${maxWidthClassName} gap-0 overflow-hidden !p-0`}
    >
      <div
        className="grid h-10 flex-shrink-0 grid-cols-[minmax(0,1fr)_40px] border-b border-border-subtle bg-surface"
        data-testid={headerTestId}
      >
        <div className="flex min-w-0 items-baseline gap-2 self-center px-3">
          <span className="text-[13.5px] font-semibold text-text-primary">
            {t('data.rawTables.editor.versionHistory')}
          </span>
          {versions.length > 0 ? (
            <span className="text-xs tabular-nums text-text-muted">
              {t('data.rawTables.editor.versionsCount', { count: versions.length })}
            </span>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => onOpenChange(false)}
          className="inline-flex h-full items-center justify-center rounded-none border-l border-border-subtle text-text-muted transition-colors hover:bg-accent-muted hover:text-accent"
          title={t('common.close')}
          aria-label={t('common.close')}
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <RawTableVersionHistoryPanel<V>
        currentVersion={currentVersion}
        currentVersionId={currentVersionId}
        deletingVersionId={deletingVersionId}
        embedded
        loading={loading}
        onDelete={onDelete}
        onPublish={onPublish}
        publishingVersionId={publishingVersionId}
        sourceOf={sourceOf}
        diffOf={diffOf}
        onOpen={onOpen}
        t={t}
        versions={versions}
      />
    </Dialog>
  );
}
