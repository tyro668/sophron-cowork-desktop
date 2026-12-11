import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, CheckCircle, Copy, Link2, Loader2, RefreshCw, Unlink } from 'lucide-react';
import type { ProviderModelInfo } from '../../../shared/contracts';
import { getLmbpModelOptions } from '../../../shared/model-display';
import {
  refreshLmbpCatalog,
  useLmbpCatalog,
  useWatchLmbpCatalog,
} from '../../features/config/lmbp-catalog';
import { configClient } from '../../features/config/api/config-client';
import { formatIpcError } from '../../utils/ipc-error';
import { InlineBanner, cn, pillAccentClass, pillGhostClass, pillSecondaryClass } from '../ui';

interface Props {
  onModels: (models: ProviderModelInfo[]) => void;
  selectedModel: string;
}

const PAIRING_CODE_PATTERN = /^[A-Z0-9]{4}[- ]?[A-Z0-9]{4}$/;

export function LmbpPairing({ onModels, selectedModel }: Props) {
  const { t } = useTranslation();
  useWatchLmbpCatalog(true);
  const status = useLmbpCatalog((state) => state.status);
  const error = useLmbpCatalog((state) => state.error);
  const selectedModelId = useLmbpCatalog((state) => state.displayIds[selectedModel]);
  const loadError = error ? formatIpcError(error, t('api.lmbp.loadFailed')) : '';

  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [pairingOpen, setPairingOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const copiedTimer = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    onModels(getLmbpModelOptions(status?.models ?? []));
    if (status?.devices.some((device) => device.online)) {
      setNotice((current) => (current === 'api.lmbp.approved' ? '' : current));
    }
  }, [onModels, status]);

  useEffect(() => () => clearTimeout(copiedTimer.current), []);

  async function runAction(action: () => Promise<void>, message?: string) {
    setBusy(true);
    setActionError('');
    setNotice('');
    try {
      await action();
      if (message) setNotice(message);
      await refreshLmbpCatalog();
    } catch (error) {
      setActionError(formatIpcError(error, t('api.lmbp.actionFailed')));
    } finally {
      setBusy(false);
    }
  }

  const handleCopyLink = () => {
    if (!status) return;
    void runAction(async () => {
      await navigator.clipboard.writeText(status.link);
      setCopied(true);
      clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(false), 1800);
    });
  };

  const canApprove = !busy && PAIRING_CODE_PATTERN.test(code.trim());
  const handleApprove = () => {
    if (!canApprove) return;
    void runAction(async () => {
      await configClient.approveLmbpPairing(code.trim());
      setCode('');
      setPairingOpen(false);
    }, 'api.lmbp.approved');
  };

  const hasPairedDevices = Boolean(status && status.devices.length > 0);
  const showPairingForm = Boolean(status && (!hasPairedDevices || pairingOpen));
  const selected = status?.models.find((item) => item.routeId === selectedModel);
  const online = status?.devices.some((device) => device.online);

  return (
    <>
      {!status && !loadError && (
        <div className="ui-form-row">
          <span className="ui-form-label items-center whitespace-nowrap">
            {t('api.lmbp.pairedDevice')}
          </span>
          <div className="ui-form-value !p-0">
            <span className="ui-flush-text gap-1.5">
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-text-muted" />
              <span>{t('common.loading')}</span>
            </span>
          </div>
        </div>
      )}

      {status &&
        status.devices.map((device, index) => (
          <div key={device.id} className="ui-form-row">
            <span className="ui-form-label items-center whitespace-nowrap">
              {index === 0 ? t('api.lmbp.pairedDevice') : ''}
            </span>
            <div className="ui-form-value !flex-row items-center gap-2 !p-0">
              <span className="ui-flush-text min-w-0 flex-1 gap-2" title={device.id}>
                {device.online ? (
                  <CheckCircle className="h-3.5 w-3.5 shrink-0 text-success" />
                ) : (
                  <Link2 className="h-3.5 w-3.5 shrink-0 text-text-muted" />
                )}
                <span className="min-w-0 truncate text-[12.5px] text-text-primary">
                  {device.name || device.id}
                </span>
                <span
                  className={`shrink-0 text-[12px] ${
                    device.online ? 'text-success' : 'text-text-muted'
                  }`}
                >
                  {t(device.online ? 'api.lmbp.online' : 'api.lmbp.offline')}
                </span>
              </span>

              {index === 0 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setActionError('');
                    setNotice('');
                    setPairingOpen((open) => !open);
                  }}
                  className={cn(pillSecondaryClass, 'h-8 shrink-0 px-3 text-xs')}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  {t(pairingOpen ? 'common.cancel' : 'api.lmbp.repair')}
                </button>
              )}

              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void runAction(async () => {
                    await configClient.revokeLmbpDevice(device.id);
                    setPairingOpen(false);
                  })
                }
                className={cn(
                  pillGhostClass,
                  'h-8 shrink-0 px-3 text-xs text-error hover:bg-error/10 hover:text-error'
                )}
              >
                <Unlink className="h-3.5 w-3.5" />
                {t('api.lmbp.revoke')}
              </button>
            </div>
          </div>
        ))}

      {showPairingForm && status && (
        <>
          <div className="ui-form-row">
            <span className="ui-form-label items-center whitespace-nowrap">
              {t('api.lmbp.link')}
            </span>
            <div className="ui-form-value !flex-row items-center gap-2 !p-0">
              <input
                type="text"
                aria-label={t('api.lmbp.link')}
                className="h-9 min-w-0 flex-1 rounded-xl border border-border-muted bg-surface px-3 font-mono text-[12px] text-text-secondary outline-none focus:border-accent focus:ring-2 focus:ring-accent/20"
                value={status.link}
                readOnly
                onFocus={(event) => event.target.select()}
              />
              <button
                type="button"
                disabled={busy}
                onClick={handleCopyLink}
                className={cn(pillSecondaryClass, 'shrink-0 px-3.5 text-xs')}
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-success" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {t(copied ? 'api.lmbp.copiedShort' : 'api.lmbp.copy')}
              </button>
            </div>
          </div>

          <div className="ui-form-row">
            <span className="ui-form-label items-center whitespace-nowrap">
              {t('api.lmbp.codeLabel')}
            </span>
            <div className="ui-form-value !flex-row items-center gap-2 !p-0">
              <input
                type="text"
                aria-label={t('api.lmbp.code')}
                className="h-9 min-w-0 flex-1 rounded-xl border border-border-muted bg-surface px-3 font-mono text-[12.5px] text-text-primary outline-none placeholder:font-sans placeholder:text-text-muted focus:border-accent focus:ring-2 focus:ring-accent/20"
                placeholder={t('api.lmbp.codePlaceholder')}
                value={code}
                maxLength={9}
                autoCapitalize="characters"
                spellCheck={false}
                onChange={(event) => setCode(event.target.value.toUpperCase())}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    handleApprove();
                  }
                }}
              />
              <button
                type="button"
                disabled={!canApprove}
                onClick={handleApprove}
                className={cn(pillAccentClass, 'shrink-0 px-3.5 text-xs')}
              >
                {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {t('api.lmbp.approve')}
              </button>
            </div>
          </div>

          <div className="mx-4 my-1.5 rounded-xl bg-surface-muted px-3 py-2 text-[12px] leading-5 text-text-secondary">
            {t('api.lmbp.instructions')}
          </div>
        </>
      )}

      {status &&
        ((online && !status.models.length) ||
          (selectedModel && !selected) ||
          (selected && !selected.capabilities?.includes('tools'))) && (
          <div className="space-y-1 px-4 py-2 text-[12px] leading-5 text-text-secondary">
            {online && !status.models.length && <p>{t('api.lmbp.noAuthorizedModels')}</p>}
            {selectedModel && !selected && (
              <p className="break-all text-warning">
                {selectedModelId
                  ? t('api.lmbp.unavailableModel', { model: selectedModelId })
                  : t('api.lmbp.savedModelOffline')}
              </p>
            )}
            {selected && !selected.capabilities?.includes('tools') && (
              <p>{t('api.lmbp.textOnly')}</p>
            )}
          </div>
        )}

      {notice && (
        <p role="status" className="px-4 py-1.5 text-[12px] text-success">
          {t(notice)}
        </p>
      )}

      {(loadError || actionError) && (
        <div className="px-4 py-2">
          <InlineBanner title={actionError || loadError} />
        </div>
      )}
    </>
  );
}
