import i18n from '../../i18n/config';
import { useAppStore } from '../../store';
import type { SandboxSetupProgress } from '../../types';
import { getSandboxSetupDisplayText } from '../../utils/sandbox-i18n';
import { showToast } from '../../utils/toast';

export function isSandboxSetupRunning(progress: SandboxSetupProgress | null) {
  return !!progress && !['ready', 'skipped', 'error'].includes(progress.phase);
}

/** Runs at the IPC boundary, independent of the current screen or its mount lifetime. */
export function handleSandboxProgress(progress: SandboxSetupProgress) {
  const store = useAppStore.getState();
  if (store.appConfig?.sandboxEnabled === false) return;
  const previous = store.sandboxSetupProgress;
  store.setSandboxSetupProgress(progress);
  if (isSandboxSetupRunning(progress) || previous?.phase === progress.phase) return;

  if (progress.phase === 'ready') {
    showToast('success', i18n.t('sandbox.setupComplete'));
    return;
  }
  // Linux normally runs natively; missing WSL / Lima after a check is different.
  if (progress.phase === 'skipped' && !isSandboxSetupRunning(previous)) return;
  showToast(
    progress.phase === 'error' ? 'error' : 'warning',
    getSandboxSetupDisplayText(i18n.t.bind(i18n), progress).message,
    {
      actionLabel: i18n.t('settings.sandbox'),
      onAction: () => {
        store.setSettingsTab('sandbox');
        store.setShowSettings(true);
      },
    }
  );
}
