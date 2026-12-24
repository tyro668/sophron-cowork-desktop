import { configClient } from '../../features/config/api/config-client';
import { formatIpcError } from '../../utils/ipc-error';
import { useCallback, useEffect, useState, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle, KeyRound, Loader2, LogIn, LogOut, RefreshCw } from 'lucide-react';
import type { CodexAuthStatus, CodexLoginPromptPayload } from '../../types';
import { showToast } from '../../utils/toast';

type BusyAction = 'login' | 'import' | 'logout' | null;

export function CodexAuthCard() {
  const { t } = useTranslation();
  const [status, setStatus] = useState<CodexAuthStatus | null>(null);
  const [busy, setBusy] = useState<BusyAction>(null);
  const [error, setError] = useState('');
  const [prompt, setPrompt] = useState<CodexLoginPromptPayload | null>(null);
  const [manualCode, setManualCode] = useState('');

  // A late initial read must not replace the result of an explicit action.
  const statusEpoch = useRef(0);
  const acceptingPrompt = useRef(false);
  const refresh = useCallback(async () => {
    const epoch = ++statusEpoch.current;
    try {
      const current = await configClient.codexAuthStatus();
      if (epoch === statusEpoch.current) setStatus(current);
    } catch {
      if (epoch === statusEpoch.current) setStatus(null);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const api = window.electronAPI?.config;
    if (!api?.onCodexLoginPrompt) return;
    return api.onCodexLoginPrompt((payload) => {
      if (!acceptingPrompt.current) return;
      setPrompt(payload);
      setManualCode('');
    });
  }, []);

  useEffect(() => {
    if (error) {
      showToast('error', error);
      setError('');
    }
  }, [error]);

  const handleLogin = useCallback(async () => {
    statusEpoch.current++;
    acceptingPrompt.current = true;
    setBusy('login');
    setError('');
    try {
      const result = await configClient.codexLogin();
      setStatus(result.status);
      if (!result.success) {
        setError(result.error || t('api.codexLoginFailed'));
      }
    } catch (err) {
      setError(formatIpcError(err, String(err)));
    } finally {
      setBusy(null);
      acceptingPrompt.current = false;
      setManualCode('');
      setPrompt(null);
    }
  }, [t]);

  const handleImport = useCallback(async () => {
    statusEpoch.current++;
    setBusy('import');
    setError('');
    try {
      const result = await configClient.codexImportCli();
      setStatus(result.status);
      if (!result.success) {
        setError(result.error || t('api.codexCliNotFound'));
      }
    } catch (err) {
      setError(formatIpcError(err, String(err)));
    } finally {
      setBusy(null);
    }
  }, [t]);

  const handleLogout = useCallback(async () => {
    statusEpoch.current++;
    setBusy('logout');
    setError('');
    try {
      const result = await configClient.codexLogout();
      setStatus(result.status);
      if (!result.success) {
        setError(result.error || t('api.codexLoginFailed'));
      }
    } catch (err) {
      setError(formatIpcError(err, String(err)));
    } finally {
      setBusy(null);
    }
  }, [t]);

  const submitManualCode = useCallback(() => {
    if (!prompt) return;
    void configClient.codexSubmitLoginCode({
      requestId: prompt.requestId,
      code: manualCode.trim(),
    });
    setPrompt(null);
  }, [prompt, manualCode]);

  const connected = status?.connected === true;
  const statusText = !status
    ? t('common.loading')
    : connected
      ? status.source === 'codex-cli'
        ? t('api.codexConnectedCli')
        : t('api.codexConnectedApp')
      : t('api.codexNotConnected');

  return (
    <>
      <div className="ui-form-row">
        <span className="ui-form-label items-center whitespace-nowrap">
          {t('api.codexAuthTitle')}
        </span>
        <div className="ui-form-value !flex-row items-center gap-2">
          <span
            className={`ui-flush-text min-w-0 flex-1 gap-1.5 ${connected ? '!text-success' : ''}`}
          >
            {connected ? (
              <CheckCircle className="h-3.5 w-3.5 shrink-0 text-success" />
            ) : (
              <KeyRound className="h-3.5 w-3.5 shrink-0 text-text-secondary" />
            )}
            <span className="truncate">{statusText}</span>
          </span>

          {connected ? (
            <button
              type="button"
              onClick={() => void handleLogout()}
              disabled={busy !== null}
              className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-full border border-error/35 bg-surface px-3.5 text-xs font-medium text-error transition-colors hover:bg-error/10 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy === 'logout' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <LogOut className="h-3.5 w-3.5" />
              )}
              {t('api.codexLogout')}
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => void handleImport()}
                disabled={busy !== null}
                title={t('api.codexRedetect')}
                className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-full border border-border bg-surface px-3.5 text-xs font-medium text-text-primary transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy === 'import' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                {t('api.codexRedetect')}
              </button>
              <button
                type="button"
                onClick={() => void handleLogin()}
                disabled={busy !== null}
                className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-full bg-cta px-3.5 text-xs font-medium text-cta-foreground shadow-soft transition-colors hover:bg-cta-hover disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy === 'login' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <LogIn className="h-3.5 w-3.5" />
                )}
                {busy === 'login' ? t('api.codexLoggingIn') : t('api.codexLogin')}
              </button>
            </>
          )}
        </div>
      </div>

      {prompt && (
        <div className="ui-form-row">
          <span
            className="ui-form-label items-center whitespace-nowrap"
            title={t('api.codexManualCodeLabel')}
          >
            {t('api.codexManualCodeTitle')}
          </span>
          <div className="ui-form-value !flex-row items-center gap-2">
            <input
              type="text"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder={t('api.codexManualCodePlaceholder')}
              aria-label={t('api.codexManualCodeLabel')}
              className="min-w-0 flex-1 text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
            />
            <button
              type="button"
              onClick={submitManualCode}
              disabled={!manualCode.trim()}
              className="inline-flex h-8 shrink-0 items-center justify-center rounded-full bg-cta px-3.5 text-xs font-medium text-cta-foreground shadow-soft transition-colors hover:bg-cta-hover disabled:cursor-not-allowed disabled:opacity-45"
            >
              {t('api.codexManualCodeSubmit')}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
