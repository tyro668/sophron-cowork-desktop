import { Cloud, KeyRound, Loader2, LogIn, RefreshCw, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../ui/button';
import { pillPrimaryClass, pillSecondaryClass } from '../../ui/pill-styles';

interface AnalysisSpaceUnconnectedStateProps {
  serverUnavailable: boolean;
  catalogError?: string | null;
  retryingConnection: boolean;
  loadingCatalog: boolean;
  loginBusy: boolean;
  onRetryConnection: () => void;
  onLogin: () => void;
  onOpenSettings: () => void;
}

export function AnalysisSpaceUnconnectedState({
  serverUnavailable,
  catalogError,
  retryingConnection,
  loadingCatalog,
  loginBusy,
  onRetryConnection,
  onLogin,
  onOpenSettings,
}: AnalysisSpaceUnconnectedStateProps) {
  const { t } = useTranslation();

  if (serverUnavailable) {
    return (
      <div className="grid min-h-0 flex-1 place-items-center px-6 py-5">
        <div className="flex flex-col items-center gap-4 text-center">
          <Cloud className="h-8 w-8 text-text-muted" />
          <p role="alert" className="text-sm text-text-secondary">
            {catalogError || t('analysisSpace.serverUnavailable')}
          </p>
          <button className={pillSecondaryClass} onClick={onOpenSettings}>
            {t('analysisSpace.cloudSettings')}
          </button>
          <Button onClick={onRetryConnection} disabled={retryingConnection || loadingCatalog}>
            <RefreshCw className="mr-1.5 h-4 w-4" />
            {t('analysisSpace.retryConnection')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="grid min-h-0 flex-1 place-items-center overflow-y-auto bg-background-secondary px-6 py-5">
      <div className="flex w-full max-w-[380px] flex-col items-center rounded-2xl border border-border-muted bg-surface p-7 text-center shadow-card">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-muted text-accent">
          <Cloud className="h-5 w-5" />
        </div>

        <h3 className="mt-4 text-[16px] font-semibold leading-tight text-text-primary">
          {t('analysisSpace.connectTitle')}
        </h3>
        <p className="mt-1.5 text-[13px] leading-6 text-text-secondary">
          {t('analysisSpace.connectDescription')}
        </p>

        <div className="mt-6 flex w-full flex-col gap-2.5">
          <button
            type="button"
            onClick={onLogin}
            disabled={loginBusy}
            className={`${pillPrimaryClass} w-full`}
          >
            {loginBusy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <LogIn className="h-4 w-4" />
            )}
            {t('analysisSpace.startConnect')}
          </button>
          <button type="button" onClick={onOpenSettings} className={`${pillSecondaryClass} w-full`}>
            <KeyRound className="h-4 w-4" />
            {t('analysisSpace.configureApiKey')}
          </button>
        </div>

        <div className="mt-4 flex items-center gap-1.5 text-[12px] text-text-secondary">
          <ShieldCheck className="h-3.5 w-3.5 flex-shrink-0 text-accent" />
          <span>{t('analysisSpace.privacyHint')}</span>
        </div>
      </div>
    </div>
  );
}
