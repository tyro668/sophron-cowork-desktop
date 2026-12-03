import { logsClient } from '../../features/logs/api/logs-client';
import { formatIpcError } from '../../utils/ipc-error';
import { useState, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, Loader2, Save, FolderOpen, Trash2, Copy } from 'lucide-react';
import { formatAppDateTime } from '../../utils/i18n-format';
import { showToast } from '../../utils/toast';
import { Button, Switch } from '../ui';
import { useConfirmDialog } from '../ConfirmDialog';
import { SettingsItemRow, SettingsSection } from './SettingsSectionPrimitives';

const isElectron = typeof window !== 'undefined' && window.electronAPI !== undefined;

export function SettingsLogs({ isActive }: { isActive: boolean }) {
  const { t } = useTranslation();
  const { confirmDelete } = useConfirmDialog();
  const [logFiles, setLogFiles] = useState<
    Array<{ name: string; path: string; size: number; mtime: Date }>
  >([]);
  const [isLoading, setIsLoading] = useState(false);
  const [logsDirectory, setLogsDirectory] = useState('');
  const [devLogsEnabled, setDevLogsEnabled] = useState(true);

  const loadLogs = useCallback(async () => {
    try {
      const [files, dir] = await Promise.all([logsClient.getAll(), logsClient.getDirectory()]);
      setLogFiles(files || []);
      setLogsDirectory(dir || '');
    } catch (err) {
      console.error('Failed to load logs:', err);
    }
  }, []);

  const loadDevLogsStatus = useCallback(async () => {
    try {
      const result = await logsClient.isEnabled();
      if (result.success && typeof result.enabled === 'boolean') {
        setDevLogsEnabled(result.enabled);
      }
    } catch (err) {
      console.error('Failed to load dev logs status:', err);
    }
  }, []);

  useEffect(() => {
    if (!isElectron || !isActive) {
      return;
    }
    void loadLogs();
    void loadDevLogsStatus();
    const interval = setInterval(() => {
      void loadLogs();
    }, 3000);
    return () => clearInterval(interval);
  }, [isActive, loadDevLogsStatus, loadLogs]);

  async function handleToggleDevLogs() {
    setIsLoading(true);
    try {
      const newEnabled = !devLogsEnabled;
      const result = await logsClient.setEnabled(newEnabled);
      if (result.success) {
        setDevLogsEnabled(newEnabled);
        showToast('success', newEnabled ? t('logs.devLogsEnabled') : t('logs.devLogsDisabled'));
      } else {
        showToast('error', result.error || t('logs.toggleFailed'));
      }
    } catch (err) {
      showToast('error', formatIpcError(err, t('logs.toggleFailed')));
    } finally {
      setIsLoading(false);
    }
  }

  async function handleExport() {
    setIsLoading(true);
    try {
      const result = await logsClient.export();
      if (result.success) {
        showToast('success', t('logs.exportSuccess', { path: result.path }));
      } else {
        showToast('error', result.error || t('logs.exportFailed'));
      }
    } catch (err) {
      showToast('error', formatIpcError(err, t('logs.exportFailed')));
    } finally {
      setIsLoading(false);
    }
  }

  async function handleOpen() {
    setIsLoading(true);
    try {
      await logsClient.open();
    } catch (err) {
      showToast('error', formatIpcError(err, t('logs.exportFailed')));
    } finally {
      setIsLoading(false);
    }
  }

  async function handleClear() {
    const confirmed = await confirmDelete({
      title: t('logs.clearLogs'),
      message: t('logs.clearConfirm'),
    });
    if (!confirmed) return;

    setIsLoading(true);
    try {
      const result = await logsClient.clear();
      if (result.success) {
        showToast('success', t('logs.clearSuccess', { count: result.deletedCount }));
        await loadLogs();
      } else {
        showToast('error', result.error || t('logs.clearFailed'));
      }
    } catch (err) {
      showToast('error', formatIpcError(err, t('logs.clearFailed')));
    } finally {
      setIsLoading(false);
    }
  }

  function formatFileSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  function formatDate(date: Date): string {
    return formatAppDateTime(date);
  }

  const totalSize = logFiles.reduce((sum, file) => sum + file.size, 0);

  return (
    <div className="space-y-6">
      {/* Developer Logs Toggle & Summary */}
      <SettingsSection>
        <SettingsItemRow
          label={t('logs.enableDevLogs')}
          description={t('logs.enableDevLogsDesc')}
        >
          <Switch
            checked={devLogsEnabled}
            onCheckedChange={handleToggleDevLogs}
            disabled={isLoading}
            aria-label={t('logs.enableDevLogs')}
          />
        </SettingsItemRow>
        <SettingsItemRow label={t('logs.logFiles')} description={t('logs.inventoryDescription')}>
          <span className="font-mono text-[12.5px] font-medium tabular-nums text-text-primary">
            {logFiles.length}
          </span>
          <span className="text-xs text-text-muted">·</span>
          <span className="font-mono text-[12.5px] tabular-nums text-text-secondary">
            {formatFileSize(totalSize)}
          </span>
        </SettingsItemRow>
        {logsDirectory && (
          <SettingsItemRow label={t('logs.logsDirectory')}>
            <button
              type="button"
              className="max-w-[260px] cursor-pointer truncate border-none bg-transparent p-0 text-left font-mono text-[12px] text-text-secondary hover:text-accent hover:underline"
              onClick={() => logsClient.open()}
              title={t('logs.openFolder')}
            >
              {logsDirectory}
            </button>
            <button
              type="button"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-surface-hover hover:text-text-primary"
              onClick={() => navigator.clipboard.writeText(logsDirectory)}
              aria-label={t('common.copy')}
              title={t('common.copy')}
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
          </SettingsItemRow>
        )}
      </SettingsSection>

      {/* Log Files List */}
      <SettingsSection title={t('logs.logFiles')} description={t('logs.recentDescription')}>
        {logFiles.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-8 text-center text-text-muted">
            <AlertCircle className="mb-2 h-6 w-6 opacity-50" />
            <p className="text-[12.5px]">{t('logs.noLogFiles')}</p>
          </div>
        ) : (
          <div className="max-h-64 divide-y divide-border-subtle overflow-y-auto">
            {logFiles.map((file) => (
              <div
                key={file.path}
                className="flex items-center justify-between gap-3 px-4 py-2.5"
              >
                <span className="min-w-0 truncate font-mono text-[12.5px] text-text-primary">
                  {file.name}
                </span>
                <span className="shrink-0 font-mono text-[12px] tabular-nums text-text-muted">
                  {formatFileSize(file.size)} · {formatDate(file.mtime)}
                </span>
              </div>
            ))}
          </div>
        )}
      </SettingsSection>

      {/* Action Buttons */}
      <SettingsSection title={t('logs.actionsTitle')}>
        <SettingsItemRow
          label={t('logs.actionsTitle')}
          description={t('logs.actionsDescription')}
        >
          <Button
            variant="primary"
            size="sm"
            onClick={handleExport}
            disabled={isLoading}
          >
            {isLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            {t('logs.exportZip')}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={handleOpen}
            disabled={isLoading}
          >
            <FolderOpen className="h-3.5 w-3.5" />
            {t('logs.openFolder')}
          </Button>
          <Button
            variant="danger-outline"
            size="sm"
            onClick={handleClear}
            disabled={isLoading || logFiles.length === 0}
          >
            <Trash2 className="h-3.5 w-3.5" />
            {t('logs.clearAll')}
          </Button>
        </SettingsItemRow>
      </SettingsSection>

      {/* Help Text */}
      <div className="space-y-1 px-0.5 text-xs text-text-muted">
        <p>{t('logs.helpText1')}</p>
        <p>{t('logs.helpText2')}</p>
      </div>
    </div>
  );
}
