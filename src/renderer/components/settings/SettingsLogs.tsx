import { logsClient } from '../../features/logs/api/logs-client';
import { formatIpcError } from '../../utils/ipc-error';
import { useState, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Loader2,
  Settings2,
  Files,
  FileText,
  Download,
  FolderOpen,
  Trash2,
  Copy,
} from 'lucide-react';
import { formatAppDateTime } from '../../utils/i18n-format';
import { showToast } from '../../utils/toast';
import { Switch } from '../ui';
import { useConfirmDialog } from '../ConfirmDialog';
import { SettingsFlushButton, SettingsItemRow, SettingsSection } from './SettingsSectionPrimitives';

const isElectron = typeof window !== 'undefined' && window.electronAPI !== undefined;

export function SettingsLogs({ isActive }: { isActive: boolean }) {
  const { t, i18n } = useTranslation();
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
      } else if (!result.canceled) {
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
      const result = await logsClient.open();
      if (!result.success) showToast('error', result.error || t('logs.openFailed'));
    } catch (err) {
      showToast('error', formatIpcError(err, t('logs.openFailed')));
    } finally {
      setIsLoading(false);
    }
  }

  async function handleCopyDirectory() {
    try {
      await navigator.clipboard.writeText(logsDirectory);
      showToast('success', t('logs.copiedDirectory'));
    } catch {
      showToast('error', t('logs.copyFailed'));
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
      } else if (result.failedCount) {
        showToast(
          'error',
          t('logs.clearIncomplete', { deleted: result.deletedCount, failed: result.failedCount })
        );
      } else {
        showToast('error', result.error || t('logs.clearFailed'));
      }
      await loadLogs();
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
    <div>
      <SettingsSection
        icon={<Settings2 />}
        className="ps-log-settings"
        title={i18n?.language?.startsWith('zh') ? '日志设置' : 'Log settings'}
      >
        <SettingsItemRow label={t('logs.enableDevLogs')}>
          <div className="flex min-h-[35px] flex-1 items-center justify-end px-2">
            <Switch
              size="sm"
              checked={devLogsEnabled}
              onCheckedChange={handleToggleDevLogs}
              disabled={isLoading}
              aria-label={t('logs.enableDevLogs')}
            />
          </div>
        </SettingsItemRow>
      </SettingsSection>

      <SettingsSection
        title={t('logs.logFiles')}
        icon={<Files />}
        className="ps-log-files"
        action={
          <>
            <SettingsFlushButton onClick={handleOpen} disabled={isLoading}>
              <FolderOpen className="h-3.5 w-3.5" />
              {t('logs.openFolder')}
            </SettingsFlushButton>
            <SettingsFlushButton variant="primary" onClick={handleExport} disabled={isLoading}>
              {isLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              {t('logs.exportZip')}
            </SettingsFlushButton>
          </>
        }
      >
        {logFiles.length === 0 ? (
          <div className="flex h-9 items-center px-3 text-[12px] text-text-muted">
            {t('logs.noLogFiles')}
          </div>
        ) : (
          <div className="ps-log-list">
            {logFiles.map((file) => (
              <div key={file.path} className="flex items-center gap-5">
                <FileText className="ps-icon" />
                <span className="min-w-0 flex-1 truncate" title={file.name}>
                  {file.name}
                </span>
                <span className="shrink-0 text-sm tabular-nums text-text-muted">
                  {formatFileSize(file.size)} · {formatDate(file.mtime)}
                </span>
              </div>
            ))}
          </div>
        )}
        <div className="ps-log-actions">
          <SettingsFlushButton
            variant="danger"
            onClick={handleClear}
            disabled={isLoading || logFiles.length === 0}
          >
            <Trash2 className="h-3.5 w-3.5" />
            {t('logs.clearAll')}
          </SettingsFlushButton>
          <details>
            <summary className="cursor-pointer text-sm text-text-muted">
              {logFiles.length} · {formatFileSize(totalSize)}
            </summary>
            {logsDirectory && (
              <SettingsItemRow label={t('logs.logsDirectory')}>
                <button
                  type="button"
                  className="ui-flush-text min-w-0 flex-1 cursor-pointer truncate text-left font-mono text-text-secondary hover:bg-surface-hover hover:text-accent"
                  onClick={handleOpen}
                  disabled={isLoading}
                  title={t('logs.openFolder')}
                >
                  {logsDirectory}
                </button>
                <SettingsFlushButton
                  className="w-9 px-0"
                  onClick={handleCopyDirectory}
                  aria-label={t('common.copy')}
                  title={t('common.copy')}
                >
                  <Copy className="h-3.5 w-3.5" />
                </SettingsFlushButton>
              </SettingsItemRow>
            )}
          </details>
        </div>
      </SettingsSection>
    </div>
  );
}
