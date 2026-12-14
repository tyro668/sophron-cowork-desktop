import { useAppStore } from '../../store';
import { getSandboxSetupDisplayText } from '../../utils/sandbox-i18n';
import { isSandboxSetupRunning } from '../../features/sandbox/setup-progress';
import { configClient } from '../../features/config/api/config-client';
import { sandboxClient } from '../../features/sandbox/api/sandbox-client';
import { formatIpcError } from '../../utils/ipc-error';
import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  Box,
  Terminal,
  ShieldAlert,
  CheckCircle,
  Settings,
  Loader2,
} from 'lucide-react';
import { renderLocalizedBannerMessage } from './shared';
import type { LocalizedBanner } from './shared';
import { showToast } from '../../utils/toast';
import { Badge, Switch } from '../ui';
import {
  SettingsCardFooter,
  SettingsFlushButton,
  SettingsItemRow,
  SettingsSection,
} from './SettingsSectionPrimitives';

const isElectron = typeof window !== 'undefined' && window.electronAPI !== undefined;

interface SandboxStatus {
  platform: string;
  mode: string;
  initialized: boolean;
  wsl?: {
    available: boolean;
    distro?: string;
    nodeAvailable?: boolean;
    version?: string;
    pythonAvailable?: boolean;
    pythonVersion?: string;
    pipAvailable?: boolean;
    claudeCodeAvailable?: boolean;
  };
  lima?: {
    available: boolean;
    instanceExists?: boolean;
    instanceRunning?: boolean;
    instanceName?: string;
    nodeAvailable?: boolean;
    version?: string;
    pythonAvailable?: boolean;
    pythonVersion?: string;
    pipAvailable?: boolean;
    claudeCodeAvailable?: boolean;
  };
  error?: string;
}

export function SettingsSandbox() {
  const { t, i18n } = useTranslation();
  const zh = i18n?.language?.startsWith('zh');
  const setup = useAppStore((state) => state.sandboxSetupProgress);
  const preparing = isSandboxSetupRunning(setup);
  const setupText = setup && getSandboxSetupDisplayText(t, setup);
  const [sandboxEnabled, setSandboxEnabled] = useState(true);
  const [status, setStatus] = useState<SandboxStatus | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isChecking, setIsChecking] = useState(false);
  const [isInstalling, setIsInstalling] = useState<string | null>(null);
  const [isSavingSandbox, setIsSavingSandbox] = useState(false);
  const [error, setError] = useState<LocalizedBanner | null>(null);
  const [success, setSuccess] = useState<LocalizedBanner | null>(null);
  const [isInitialized, setIsInitialized] = useState(false);

  useEffect(() => {
    if (error) {
      showToast('error', renderLocalizedBannerMessage(error, t));
      setError(null);
    }
  }, [error, t]);

  useEffect(() => {
    if (success) {
      showToast('success', renderLocalizedBannerMessage(success, t));
      setSuccess(null);
    }
  }, [success, t]);

  const platform = window.electronAPI?.platform || 'unknown';
  const isWindows = platform === 'win32';
  const isMac = platform === 'darwin';

  // Never probe the VM while it is starting. Refresh once the active run finishes.
  useEffect(() => {
    if (!isElectron || preparing) {
      setIsLoading(false);
      setIsInitialized(true);
      return;
    }

    let cancelled = false;

    async function initialize() {
      try {
        // Load both config and status in parallel
        const [cfg, s] = await Promise.all([configClient.get(), sandboxClient.getStatus()]);

        if (cancelled) return;

        setSandboxEnabled(cfg.sandboxEnabled !== false);
        setStatus(s);
        setError(null);
      } catch (err) {
        if (cancelled) return;
        console.error('Failed to initialize sandbox tab:', err);
        setError({ text: t('sandbox.failedToLoad') });
      } finally {
        if (!cancelled) {
          setIsLoading(false);
          setIsInitialized(true);
        }
      }
    }

    initialize();

    return () => {
      cancelled = true;
    };
  }, [t, preparing]);

  async function loadStatus() {
    try {
      const s = await sandboxClient.getStatus();
      setStatus(s);
      setError(null);
    } catch (err) {
      console.error('Failed to load sandbox status:', err);
      setError({ text: t('sandbox.failedToLoad') });
    }
  }

  async function handleToggleSandbox(nextEnabled: boolean) {
    if (!isElectron || isSavingSandbox) return;

    const previousEnabled = sandboxEnabled;
    setSandboxEnabled(nextEnabled);
    setIsSavingSandbox(true);
    setError(null);
    setSuccess(null);

    try {
      const result = await configClient.save({ sandboxEnabled: nextEnabled });
      const persistedEnabled = result.config.sandboxEnabled !== false;
      setSandboxEnabled(persistedEnabled);
      // Enabling on desktop delegates progress and the final notice to bootstrap.
      if (persistedEnabled && (isWindows || isMac)) return;
      await loadStatus();
      setSuccess({
        text: persistedEnabled ? t('sandbox.enabledSuccess') : t('sandbox.disabledSuccess'),
      });
      setTimeout(() => setSuccess(null), 3000);
    } catch (err) {
      setSandboxEnabled(previousEnabled);
      setError({ text: formatIpcError(err, t('sandbox.failedToSave')) });
    } finally {
      setIsSavingSandbox(false);
    }
  }

  async function handleCheckStatus() {
    if (isChecking) return; // Prevent double-click

    setIsChecking(true);
    setError(null);
    setSuccess(null);

    try {
      // Fresh check based on platform - this forces a re-check on the backend
      if (isWindows) {
        await sandboxClient.checkWSL();
      } else if (isMac) {
        await sandboxClient.checkLima();
      }

      // Get full status after check
      const fullStatus = await sandboxClient.getStatus();
      setStatus(fullStatus);

      setSuccess({ text: t('sandbox.statusRefreshed') });
      setTimeout(() => setSuccess(null), 3000);
    } catch (err) {
      setError({ text: formatIpcError(err, t('sandbox.checkFailed')) });
    } finally {
      setIsChecking(false);
    }
  }

  async function handleInstallNode() {
    if (!status || isInstalling) return;
    setIsInstalling('node');
    setError(null);
    setSuccess(null);

    try {
      let result = false;
      if (isWindows && status.wsl?.distro) {
        result = await sandboxClient.installNodeInWSL(status.wsl.distro);
      } else if (isMac) {
        result = await sandboxClient.installNodeInLima();
      }

      if (result) {
        setSuccess({ text: t('sandbox.nodeInstalled') });
        // Refresh status after a short delay to allow backend to update
        setTimeout(async () => {
          await loadStatus();
        }, 500);
      } else {
        setError({ text: t('sandbox.nodeInstallFailed') });
      }
      setTimeout(() => setSuccess(null), 3000);
    } catch (err) {
      setError({ text: formatIpcError(err, t('sandbox.nodeInstallFailed')) });
    } finally {
      setIsInstalling(null);
    }
  }

  async function handleInstallPython() {
    if (!status || isInstalling) return;
    setIsInstalling('python');
    setError(null);
    setSuccess(null);

    try {
      let result = false;
      if (isWindows && status.wsl?.distro) {
        result = await sandboxClient.installPythonInWSL(status.wsl.distro);
      } else if (isMac) {
        result = await sandboxClient.installPythonInLima();
      }

      if (result) {
        setSuccess({ text: t('sandbox.pythonInstalled') });
        setTimeout(async () => {
          await loadStatus();
        }, 500);
      } else {
        setError({ text: t('sandbox.pythonInstallFailed') });
      }
      setTimeout(() => setSuccess(null), 3000);
    } catch (err) {
      setError({ text: formatIpcError(err, t('sandbox.pythonInstallFailed')) });
    } finally {
      setIsInstalling(null);
    }
  }

  async function handleRetrySetup() {
    if (isInstalling || preparing) return;
    setIsInstalling('setup');
    setError(null);
    setSuccess(null);

    try {
      const result = await sandboxClient.retrySetup();
      // The global progress listener owns completion notices, even after leaving settings.
      if (!result.success && useAppStore.getState().sandboxSetupProgress?.phase !== 'error') {
        setError({ text: result.error || t('sandbox.setupFailed') });
      }
    } catch (err) {
      setError({ text: formatIpcError(err, t('sandbox.setupFailed')) });
    } finally {
      setIsInstalling(null);
    }
  }

  async function handleStopLima() {
    if (isInstalling) return;
    setIsInstalling('stop');
    setError(null);
    setSuccess(null);

    try {
      const result = await sandboxClient.stopLimaInstance();
      if (result) {
        setSuccess({ text: t('sandbox.limaStopped') });
        setTimeout(async () => {
          await loadStatus();
        }, 500);
      } else {
        setError({ text: t('sandbox.limaStopFailed') });
      }
      setTimeout(() => setSuccess(null), 3000);
    } catch (err) {
      setError({ text: formatIpcError(err, t('sandbox.limaStopFailed')) });
    } finally {
      setIsInstalling(null);
    }
  }

  // Show loading only on initial load
  if (isLoading && !isInitialized) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="w-6 h-6 animate-spin text-accent" />
        <span className="ml-2 text-text-secondary">{t('common.loading')}</span>
      </div>
    );
  }

  const sandboxAvailable = isWindows
    ? status?.wsl?.available
    : isMac
      ? status?.lima?.available
      : false;
  const sandboxReady = isWindows
    ? status?.wsl?.available && status?.wsl?.nodeAvailable
    : isMac
      ? status?.lima?.available && status?.lima?.instanceRunning && status?.lima?.nodeAvailable
      : false;
  const effectiveSandboxReady = sandboxEnabled && sandboxReady;
  const sandboxStatusText = effectiveSandboxReady
    ? t('sandbox.readyStatus')
    : t('sandbox.notReadyStatus');

  return (
    <div>
      <header className="ps-card ps-feature">
        <Box className="ps-icon" />
        <div className="min-w-0 flex-1">
          <h3>{zh ? '在沙盒中执行命令' : t('sandbox.enableSandbox')}</h3>
          <p>
            {zh ? '关闭后，命令直接在宿主机执行。' : 'When off, commands run directly on the host.'}
          </p>
        </div>
        <Switch
          size="sm"
          checked={sandboxEnabled}
          onCheckedChange={handleToggleSandbox}
          disabled={isSavingSandbox || isInstalling !== null}
          aria-label={t('sandbox.enableSandbox')}
        />
      </header>
      <SettingsSection
        className="ps-sandbox-status"
        icon={<ShieldAlert />}
        title={zh ? '当前状态' : t('sandbox.status')}
      >
        {sandboxEnabled && preparing && setup && setupText ? (
          <div role="status" className="space-y-3 text-sm">
            <div className="flex items-center gap-2 font-medium text-text-primary">
              <Loader2 className="h-4 w-4 animate-spin text-accent" aria-hidden="true" />
              <span>{setupText.message}</span>
              {setup.progress !== undefined && (
                <span className="ml-auto tabular-nums">{setup.progress}%</span>
              )}
            </div>
            {setup.progress !== undefined && (
              <div
                className="h-1.5 overflow-hidden rounded-full bg-surface-muted"
                role="progressbar"
                aria-label={t('sandbox.progressLabel')}
                aria-valuenow={setup.progress}
              >
                <div
                  className="h-full rounded-full bg-accent transition-all"
                  style={{ width: `${setup.progress}%` }}
                />
              </div>
            )}
            <p className="text-text-secondary">{t('sandbox.backgroundSetup')}</p>
          </div>
        ) : sandboxEnabled && setup?.phase === 'error' && !sandboxReady ? (
          <div className="flex items-center gap-2 text-sm text-warning" role="status">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {setupText?.message}
          </div>
        ) : sandboxEnabled ? (
          <Badge tone={effectiveSandboxReady ? 'success' : 'warning'}>
            {effectiveSandboxReady ? (
              <CheckCircle className="h-3.5 w-3.5" />
            ) : (
              <AlertCircle className="h-3.5 w-3.5" />
            )}
            <span>{sandboxStatusText}</span>
          </Badge>
        ) : (
          <div className="ps-warning" role="status" aria-label={t('sandbox.disabledStatus')}>
            <Terminal className="ps-icon" />
            <div>
              <h4>{t('sandbox.sandboxDisabledMessage')}</h4>
              <p>
                {zh
                  ? '命令直接在系统上运行。执行前请核对工作目录与命令内容。'
                  : 'Commands run directly on the host. Verify the working directory and command before running.'}
              </p>
            </div>
          </div>
        )}
      </SettingsSection>
      {/* Status Details */}
      {sandboxEnabled && !preparing && (
        <>
          <SettingsSection
            title={t('sandbox.environmentStatus')}
            action={
              <SettingsFlushButton
                variant="accent"
                onClick={handleCheckStatus}
                disabled={isChecking || isInstalling !== null}
              >
                {isChecking ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Settings className="h-3.5 w-3.5" />
                )}
                {t('sandbox.checkStatus')}
              </SettingsFlushButton>
            }
          >
            <SettingsItemRow label={t('sandbox.platform')}>
              <span className="ui-flush-text text-text-primary">
                {isWindows ? 'Windows' : isMac ? 'macOS' : 'Linux'}
              </span>
            </SettingsItemRow>
            <SettingsItemRow label={t('sandbox.mode')}>
              <span className="ui-flush-text text-text-primary">
                {status?.mode === 'wsl'
                  ? 'WSL2'
                  : status?.mode === 'lima'
                    ? 'Lima VM'
                    : t('sandbox.native')}
              </span>
            </SettingsItemRow>
          </SettingsSection>

          {/* WSL Status (Windows) */}
          {isWindows && (
            <SettingsSection title={`WSL2 ${t('sandbox.status')}`}>
              <StatusItem
                label={t('sandbox.wslAvailable')}
                available={status?.wsl?.available || false}
                detail={status?.wsl?.distro}
              />
              <StatusItem
                label="Node.js"
                available={status?.wsl?.nodeAvailable || false}
                detail={status?.wsl?.version}
                action={
                  !status?.wsl?.nodeAvailable && status?.wsl?.available
                    ? {
                        label: t('common.install'),
                        onClick: handleInstallNode,
                        loading: isInstalling === 'node',
                      }
                    : undefined
                }
              />
              <StatusItem
                label="Python"
                available={status?.wsl?.pythonAvailable || false}
                detail={status?.wsl?.pythonVersion}
                optional
                action={
                  !status?.wsl?.pythonAvailable && status?.wsl?.available
                    ? {
                        label: t('common.install'),
                        onClick: handleInstallPython,
                        loading: isInstalling === 'python',
                      }
                    : undefined
                }
              />
              <StatusItem label="pip" available={status?.wsl?.pipAvailable || false} optional />
              {!status?.wsl?.available && (
                <div className="flex min-h-9 items-center justify-between gap-3 border-t border-border-subtle bg-warning/10 px-3 py-2 text-[12px] text-warning">
                  <span className="truncate font-medium">{t('sandbox.wslNotInstalled')}</span>
                  <code className="shrink-0 border border-warning/30 bg-surface px-2 py-0.5 font-mono text-[11.5px] text-text-primary">
                    wsl --install
                  </code>
                </div>
              )}
            </SettingsSection>
          )}

          {/* Lima Status (macOS) */}
          {isMac && (
            <SettingsSection title={`Lima VM ${t('sandbox.status')}`}>
              <StatusItem
                label={t('sandbox.limaAvailable')}
                available={status?.lima?.available || false}
              />
              <StatusItem
                label={t('sandbox.vmCreated')}
                available={status?.lima?.instanceExists || false}
                detail={status?.lima?.instanceName}
              />
              <StatusItem
                label={t('sandbox.vmRunning')}
                available={status?.lima?.instanceRunning || false}
                action={
                  status?.lima?.instanceExists && !status?.lima?.instanceRunning
                    ? {
                        label: t('sandbox.start'),
                        onClick: handleRetrySetup,
                        loading: isInstalling === 'setup',
                      }
                    : status?.lima?.instanceRunning
                      ? {
                          label: t('sandbox.stop'),
                          onClick: handleStopLima,
                          loading: isInstalling === 'stop',
                          variant: 'secondary',
                        }
                      : undefined
                }
              />
              <StatusItem
                label="Node.js"
                available={status?.lima?.nodeAvailable || false}
                detail={status?.lima?.version}
                action={
                  !status?.lima?.nodeAvailable && status?.lima?.instanceRunning
                    ? {
                        label: t('common.install'),
                        onClick: handleInstallNode,
                        loading: isInstalling === 'node',
                      }
                    : undefined
                }
              />
              <StatusItem
                label="Python"
                available={status?.lima?.pythonAvailable || false}
                detail={status?.lima?.pythonVersion}
                optional
                action={
                  !status?.lima?.pythonAvailable && status?.lima?.instanceRunning
                    ? {
                        label: t('common.install'),
                        onClick: handleInstallPython,
                        loading: isInstalling === 'python',
                      }
                    : undefined
                }
              />
              {!status?.lima?.available && (
                <div className="flex min-h-9 items-center justify-between gap-3 border-t border-border-subtle bg-warning/10 px-3 py-2 text-[12px] text-warning">
                  <span className="truncate font-medium">{t('sandbox.limaNotInstalled')}</span>
                  <code className="shrink-0 border border-warning/30 bg-surface px-2 py-0.5 font-mono text-[11.5px] text-text-primary">
                    brew install lima
                  </code>
                </div>
              )}
            </SettingsSection>
          )}
        </>
      )}

      {/* Retry Setup Action */}
      {sandboxEnabled &&
        !preparing &&
        (sandboxAvailable || setup?.phase === 'error') &&
        !sandboxReady && (
          <SettingsCardFooter>
            <SettingsFlushButton
              variant="primary"
              onClick={handleRetrySetup}
              disabled={isInstalling !== null}
            >
              {isInstalling === 'setup' ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {t('sandbox.settingUp')}
                </>
              ) : (
                <>
                  <Settings className="h-3.5 w-3.5" />
                  {t('sandbox.retrySetup')}
                </>
              )}
            </SettingsFlushButton>
          </SettingsCardFooter>
        )}
    </div>
  );
}

function StatusItem({
  label,
  available,
  detail,
  optional,
  action,
}: {
  label: string;
  available: boolean;
  detail?: string;
  optional?: boolean;
  action?: {
    label: string;
    onClick: () => void;
    loading?: boolean;
    variant?: 'primary' | 'secondary';
  };
}) {
  const { t } = useTranslation();
  const metaParts = [detail, optional && !available ? t('common.optional') : undefined].filter(
    Boolean
  );

  return (
    <SettingsItemRow label={label}>
      <div className="flex min-h-[35px] min-w-0 flex-1 items-center gap-2 px-3">
        <Badge tone={available ? 'success' : optional ? 'default' : 'error'}>
          {available ? <CheckCircle className="h-3 w-3" /> : <AlertCircle className="h-3 w-3" />}
          <span>{available ? t('sandbox.available') : t('sandbox.unavailable')}</span>
        </Badge>
        {metaParts.length > 0 && (
          <span className="min-w-0 truncate font-mono text-[11.5px] text-text-muted">
            {metaParts.join(' · ')}
          </span>
        )}
      </div>
      {action && (
        <SettingsFlushButton
          variant={action.variant === 'secondary' ? 'default' : 'accent'}
          onClick={action.onClick}
          disabled={action.loading}
        >
          {action.loading && <Loader2 className="h-3 w-3 animate-spin" />}
          {action.label}
        </SettingsFlushButton>
      )}
    </SettingsItemRow>
  );
}
