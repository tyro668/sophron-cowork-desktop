import { useState } from 'react';
import { Check, Copy, FolderOpen, AlertCircle } from 'lucide-react';
import { dataClient } from '../../features/data/api/data-client';
import { useWorkspaceCopy } from './use-workspace-copy';

export function SourcePath({ path }: { path: string }) {
  return <PathActions key={path} path={path} />;
}
function PathActions({ path }: { path: string }) {
  const copy = useWorkspaceCopy();
  const [status, setStatus] = useState<'copied' | 'copyFailed' | 'folderFailed'>();
  return (
    <div className="dw-source-path">
      <span title={path} dir="ltr" className="select-text">
        {path}
      </span>
      <button
        type="button"
        title={copy.copy}
        aria-label={copy.copy}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(path);
            setStatus('copied');
          } catch {
            setStatus('copyFailed');
          }
        }}
      >
        {status === 'copied' ? (
          <Check size={16} />
        ) : status === 'copyFailed' ? (
          <AlertCircle size={16} className="text-error" />
        ) : (
          <Copy size={16} />
        )}
      </button>
      <button
        type="button"
        title={copy.folder}
        aria-label={copy.folder}
        onClick={async () => {
          try {
            setStatus((await dataClient.showItemInFolder(path)) ? undefined : 'folderFailed');
          } catch {
            setStatus('folderFailed');
          }
        }}
      >
        {status === 'folderFailed' ? (
          <AlertCircle size={16} className="text-error" />
        ) : (
          <FolderOpen size={16} />
        )}
      </button>
    </div>
  );
}
