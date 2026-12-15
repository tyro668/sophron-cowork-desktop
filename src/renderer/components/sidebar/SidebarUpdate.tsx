import { restartBlocked } from '../../utils/leave-guard';
import { useEffect, useRef, useState } from 'react';
import { ArrowUpCircle, CheckCircle2, Download, Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { AppUpdateState } from '../../types';
import { updateClient } from '../../features/update/api/update-client';
import { Button, Dialog, DialogTitle, DialogDescription, DialogFooter } from '../ui';

export function SidebarUpdate({
  showTooltip,
  hideTooltip,
}: {
  showTooltip: (target: HTMLElement, label: string) => void;
  hideTooltip: () => void;
}) {
  const { t } = useTranslation();
  const [state, setState] = useState<AppUpdateState | null>(null);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const working = useRef(false);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    if (!updateClient.isAvailable()) return;
    let initial = true;
    const off = updateClient.onState((next) => {
      initial = false;
      setState(next);
    });
    void updateClient
      .getState()
      .then((next) => {
        if (initial) setState(next);
      })
      .catch(() => undefined);
    return () => {
      initial = false;
      off?.();
    };
  }, []);
  if (!state?.availableVersion || ['idle', 'unsupported', 'not-available'].includes(state.status))
    return null;
  const ready = state.status === 'downloaded';
  const busy = ['downloading', 'checking', 'installing'].includes(state.status);
  const error = failed || state.status === 'error';
  const title = t('appUpdate.title', { version: state.availableVersion });
  const Icon = busy ? Loader2 : ready ? CheckCircle2 : ArrowUpCircle;
  // Only an explicit gesture starts a download. Neither startup checks nor state
  // broadcasts can authorize a restart. Recheck work created during the download.
  const action = async () => {
    if (busy || working.current) return;
    working.current = true;
    setFailed(false);
    setPending(true);
    setOpen(false);
    try {
      let result = state;
      if (!ready) result = await updateClient.checkAndInstall();
      if (result.installer && result.status === 'downloaded') {
        const editing =
          restartBlocked() ||
          document.querySelector(
            '[role="alertdialog"], [role="dialog"]:not([aria-labelledby="update-title"])'
          );
        result = editing ? { ...result, error: 'busy' } : await updateClient.installDownloaded();
      }
      setState(result);
      if (result.status === 'error' || result.error) setOpen(true);
    } catch {
      setFailed(true);
      setOpen(true);
    } finally {
      working.current = false;
      setPending(false);
    }
  };
  function description(update: AppUpdateState) {
    if (update.error === 'open') return t('appUpdate.openError');
    if (update.error === 'busy') return t('appUpdate.busy');
    if (error) return t('appUpdate.error');
    if (update.status === 'installing') return t('appUpdate.installing');
    if (busy) return t('appUpdate.progress');
    return update.installer ? t('appUpdate.info') : t('appUpdate.custom');
  }
  const hint = !busy && state.installer ? `${title} · ${t('appUpdate.oneClick')}` : title;
  const downloadLabel = error
    ? t('appUpdate.retry')
    : state.installer
      ? t('appUpdate.download')
      : t('appUpdate.label');
  return (
    <>
      <button
        type="button"
        data-testid="rail-update"
        aria-label={hint}
        onClick={() => {
          hideTooltip();
          if (busy || pending || !state.installer) setOpen(true);
          else void action();
        }}
        onMouseEnter={(e) => showTooltip(e.currentTarget, hint)}
        onMouseLeave={hideTooltip}
        onFocus={(e) => showTooltip(e.currentTarget, hint)}
        onBlur={hideTooltip}
        className="jade-update flex flex-col items-center justify-center rounded-xl focus-visible:outline focus-visible:outline-2"
      >
        <span className="relative grid place-items-center rounded-full">
          <Icon size={19} aria-hidden className={busy ? 'animate-spin' : undefined} />
          {!busy && <i className="absolute right-0.5 top-0.5 size-1.5 rounded-full bg-current" />}
        </span>
        <span>
          {busy && state.percent != null ? `${Math.floor(state.percent)}%` : t('appUpdate.label')}
        </span>
      </button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        ariaLabelledBy="update-title"
        ariaDescribedBy="update-info"
      >
        <div className="flex items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-accent-muted text-accent-text">
            <Icon size={22} aria-hidden className={busy ? 'animate-spin' : undefined} />
          </span>
          <div>
            <DialogTitle id="update-title">{title}</DialogTitle>
            <p className="mt-0.5 text-xs text-text-muted">
              {t('appUpdate.current', { version: state.currentVersion })}
              {state.installer &&
                ` · GitHub Releases · ${state.installer === 'AppImage' ? 'AppImage' : state.installer.toUpperCase()}`}
            </p>
          </div>
        </div>
        <DialogDescription id="update-info" aria-live="polite">
          {description(state)}
        </DialogDescription>
        {state.status === 'downloading' && (
          <div className="flex items-center gap-3 text-xs tabular-nums text-text-secondary">
            <div
              className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-active"
              role="progressbar"
              aria-label={t('appUpdate.download')}
              aria-valuenow={state.percent ?? undefined}
            >
              <div
                className={`h-full rounded-full bg-accent transition-all ${state.percent == null ? 'animate-pulse' : ''}`}
                style={{ width: `${state.percent ?? 100}%` }}
              />
            </div>
            {state.percent != null
              ? `${Math.floor(state.percent)}%`
              : `${Math.floor((state.transferred ?? 0) / 1048576)} MB`}
          </div>
        )}
        <DialogFooter>
          <Button onClick={() => setOpen(false)}>
            {state.status === 'downloading' ? t('appUpdate.background') : t('appUpdate.later')}
          </Button>
          {!busy && (
            <Button variant="primary" disabled={pending} onClick={() => void action()}>
              {!ready && <Download size={15} aria-hidden />}
              {ready ? t('appUpdate.restart') : downloadLabel}
            </Button>
          )}
        </DialogFooter>
      </Dialog>
    </>
  );
}
