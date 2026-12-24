import { useEffect, useRef, useState } from 'react';
import { Download, Upload } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  MAX_CLOUD_UPLOAD_BYTES,
  getPersonalAnalysisErrorMessage,
} from '../../../../shared/personal-analysis';
import type { SaveCloudResourceInput, PersonalAnalysisProject } from '../../../../shared/contracts';
import { dataClient } from '../../../features/data/api/data-client';
import { showToast } from '../../../utils/toast';
import {
  Button,
  Dialog,
  DialogBody,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
} from '../../ui';
import type { ListTab } from './helpers';

interface Props {
  connection: Pick<SaveCloudResourceInput, 'apiOrigin' | 'connectionMode'>;
  project: PersonalAnalysisProject | null;
  tab: ListTab;
  download: SaveCloudResourceInput | null;
  onRefresh: (published: boolean) => void;
}

export function CloudTransferActions({ connection, project, tab, download, onRefresh }: Props) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<'save' | 'create' | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const active = useRef(false);
  const pending = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const publishing = tab === 'tables';
  const createLabel = t(publishing ? 'analysisSpace.publishBase' : 'analysisSpace.uploadFile');
  const saveLabel = t(publishing ? 'analysisSpace.exportCsv' : 'analysisSpace.downloadOriginal');
  const extension = file?.name.match(/\.(csv|xlsx?)$/i)?.[0] ?? '';
  const validName =
    name.trim().length > 0 &&
    !/[/\\\p{Cc}]/u.test(name) &&
    (publishing || name.trim().toLowerCase().endsWith(extension.toLowerCase()));

  async function save() {
    if (!download || pending.current) return;
    pending.current = true;
    setBusy('save');
    try {
      const result = await dataClient.saveCloudResource(download);
      if (!result.canceled && active.current)
        showToast(
          'success',
          t('analysisSpace.savedResource', { name: result.name, bytes: result.bytes })
        );
    } catch (cause) {
      if (active.current) showToast('error', getPersonalAnalysisErrorMessage(cause, t));
    } finally {
      pending.current = false;
      setBusy(null);
    }
  }

  function chooseFile(next: File | null) {
    setFile(null);
    setName('');
    setError('');
    if (!next) return;
    if (
      next.size < 2 ||
      next.size > MAX_CLOUD_UPLOAD_BYTES ||
      !(publishing ? /\.csv$/i : /\.(csv|xlsx?)$/i).test(next.name)
    ) {
      setError(t('analysisSpace.invalidUpload'));
      return;
    }
    setFile(next);
    setName(publishing ? next.name.replace(/\.csv$/i, '') : next.name);
  }

  async function create() {
    if (!project || !file || !validName || name.trim().length > 100 || pending.current) return;
    pending.current = true;
    setBusy('create');
    setError('');
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!active.current) return;
      const result = await dataClient.createCloudResource({
        ...connection,
        spaceId: project.spaceId,
        projectId: project.projectId,
        folderId: project.folderId,
        kind: publishing ? 'table' : 'file',
        name: name.trim(),
        bytes,
      });
      if (!active.current) return;
      setOpen(false);
      onRefresh(publishing);
      showToast(
        'success',
        t(publishing ? 'analysisSpace.publishedBase' : 'analysisSpace.uploadedFile', {
          name: result.name,
          version: result.version === undefined ? '' : ` · v${result.version}`,
        })
      );
    } catch (cause) {
      if (!active.current) return;
      // A failed import can already have persisted its own source CSV.
      onRefresh(false);
      setError(getPersonalAnalysisErrorMessage(cause, t));
    } finally {
      pending.current = false;
      setBusy(null);
    }
  }

  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        disabled={!download || !!busy}
        loading={busy === 'save'}
        onClick={() => void save()}
      >
        {!busy && <Download className="h-3.5 w-3.5" />}
        {busy === 'save' ? t('analysisSpace.savingResource') : saveLabel}
      </Button>
      {project && (
        <Button
          variant="secondary"
          size="sm"
          disabled={!!busy || !project.folderId}
          onClick={() => {
            chooseFile(null);
            setOpen(true);
          }}
        >
          <Upload className="h-3.5 w-3.5" />
          {createLabel}
        </Button>
      )}
      {project && (
        <Dialog ariaLabel={createLabel} open={open} busy={!!busy} onOpenChange={setOpen}>
          <DialogHeader>
            <DialogTitle>{createLabel}</DialogTitle>
          </DialogHeader>
          <DialogBody className="space-y-4 py-1">
            <div className="break-words text-ui-body font-medium">
              {t('analysisSpace.transferProject', { project: project.projectName })}
            </div>
            <DialogDescription>
              {t(publishing ? 'analysisSpace.publishHint' : 'analysisSpace.uploadHint')}
            </DialogDescription>
            <label className="block space-y-1.5 text-ui-body">
              <span>{t('analysisSpace.localSource')}</span>
              <Input
                type="file"
                data-autofocus
                accept={publishing ? '.csv' : '.csv,.xlsx,.xls'}
                disabled={!!busy}
                className="h-auto py-2 file:mr-3 file:rounded-full file:bg-surface-active file:px-3 file:py-1 file:text-text-primary"
                onChange={(event) => chooseFile(event.currentTarget.files?.[0] ?? null)}
              />
            </label>
            <label className="block space-y-1.5 text-ui-body">
              <span>
                {t(publishing ? 'analysisSpace.newBaseName' : 'analysisSpace.newDriveName')}
              </span>
              <Input
                value={name}
                disabled={!file || !!busy}
                maxLength={100}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            {file && (!validName || name.trim().length > 100) && (
              <p role="alert" className="text-xs text-error">
                {t('analysisSpace.invalidName')}
              </p>
            )}
            {error && (
              <p role="alert" className="break-words text-ui-body text-error">
                {error}
              </p>
            )}
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" disabled={!!busy} onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              disabled={!file || !validName || name.trim().length > 100}
              loading={busy === 'create'}
              onClick={() => void create()}
            >
              {busy
                ? t(publishing ? 'analysisSpace.publishing' : 'analysisSpace.uploadingFile')
                : createLabel}
            </Button>
          </DialogFooter>
        </Dialog>
      )}
    </>
  );
}
