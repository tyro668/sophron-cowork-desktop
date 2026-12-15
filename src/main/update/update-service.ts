import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { app, shell, type BrowserWindow } from 'electron';
import { autoUpdater } from 'electron-updater';
import type { ProgressInfo, UpdateDownloadedEvent } from 'electron-updater';
import type { AppUpdateState } from '../../shared/contracts';
import {
  downloadRelease,
  installerSuffix,
  latestRelease,
  replaceAppImage,
  verifyFile,
  type ReleaseAsset,
} from './github-release';

function usesGitHubReleases(): boolean {
  try {
    return (
      JSON.parse(readFileSync(join(app.getAppPath(), 'package.json'), 'utf8')).githubUpdates ===
      true
    );
  } catch {
    return false;
  }
}

interface UpdateServiceOptions {
  getWindow: () => BrowserWindow | null;
  beforeInstall?: () => Promise<void> | void;
  log: (...args: unknown[]) => void;
  warn: (...args: unknown[]) => void;
  error: (...args: unknown[]) => void;
}

const ALLOWED_CHANNELS = new Set(['stable', 'beta', 'canary']);
const DEFAULT_UPDATE_CHANNEL = 'stable';

export class UpdateService {
  private readonly getWindow: UpdateServiceOptions['getWindow'];
  private readonly beforeInstall: UpdateServiceOptions['beforeInstall'];
  private readonly log: UpdateServiceOptions['log'];
  private readonly warn: UpdateServiceOptions['warn'];
  private readonly error: UpdateServiceOptions['error'];
  private state: AppUpdateState;
  private readonly githubSuffix: string | null;
  private asset: ReleaseAsset | null = null;
  private file?: string;
  private checkingGitHub = false;
  private initialized = false;
  private installing = false;

  constructor(options: UpdateServiceOptions) {
    this.getWindow = options.getWindow;
    this.beforeInstall = options.beforeInstall;
    this.log = options.log;
    this.warn = options.warn;
    this.error = options.error;
    const configured =
      app.isPackaged &&
      (Boolean(process.env.SOPHRON_UPDATE_URL?.trim()) ||
        existsSync(join(process.resourcesPath, 'app-update.yml')));
    this.githubSuffix =
      app.isPackaged && !configured && usesGitHubReleases()
        ? installerSuffix(process.platform, process.arch, Boolean(process.env.APPIMAGE))
        : null;
    const supported = configured || Boolean(this.githubSuffix);
    this.state = {
      status: supported ? 'idle' : 'unsupported',
      currentVersion: app.getVersion(),
      installer: this.githubSuffix?.split('.').pop() as AppUpdateState['installer'],
      availableVersion: null,
      percent: null,
      error: supported
        ? null
        : app.isPackaged
          ? 'No update feed configured for this build.'
          : 'Online updates are only available in packaged builds.',
      checkedAt: null,
    };
  }

  initialize(): void {
    if (this.initialized || this.state.status === 'unsupported') return;
    this.initialized = true;
    if (this.githubSuffix) return;
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = false;
    autoUpdater.allowDowngrade = false;
    autoUpdater.logger = {
      info: (...args: unknown[]) => this.log('[Update]', ...args),
      warn: (...args: unknown[]) => this.warn('[Update]', ...args),
      error: (...args: unknown[]) => this.error('[Update]', ...args),
    };
    this.configureFeedUrl();

    autoUpdater.on('checking-for-update', () => {
      this.setState({ status: 'checking', error: null, percent: null });
    });
    autoUpdater.on('update-available', (info) => {
      this.setState({
        status: 'available',
        availableVersion: info.version,
        error: null,
        checkedAt: Date.now(),
      });
    });
    autoUpdater.on('update-not-available', (info) => {
      this.setState({
        status: 'not-available',
        availableVersion: info.version,
        percent: null,
        error: null,
        checkedAt: Date.now(),
      });
    });
    autoUpdater.on('download-progress', (progress) => this.handleProgress(progress));
    autoUpdater.on('update-downloaded', (event) => {
      void this.installDownloadedUpdate(event);
    });
    autoUpdater.on('error', (err) => {
      this.setState({
        status: 'error',
        error: err instanceof Error ? err.message : String(err),
      });
    });
  }

  getState(): AppUpdateState {
    return { ...this.state };
  }

  isInstalling(): boolean {
    return this.installing;
  }

  async checkForUpdate(): Promise<AppUpdateState> {
    if (this.githubSuffix) return this.checkGitHub(this.githubSuffix);
    if (this.state.status === 'unsupported') return this.getState();
    this.initialize();
    if (
      this.state.status === 'checking' ||
      this.state.status === 'downloading' ||
      this.installing
    ) {
      return this.getState();
    }

    this.setState({ status: 'checking', error: null, percent: null });
    const result = await autoUpdater.checkForUpdates();
    if (!result || !result.isUpdateAvailable) {
      this.setState({
        status: 'not-available',
        availableVersion: null,
        percent: null,
        error: null,
        checkedAt: Date.now(),
      });
    }
    return this.getState();
  }

  async checkAndInstall(): Promise<AppUpdateState> {
    if (this.githubSuffix) return this.downloadGitHub();
    if (this.state.status === 'unsupported') return this.getState();
    this.initialize();
    if (
      this.state.status === 'checking' ||
      this.state.status === 'downloading' ||
      this.installing
    ) {
      return this.getState();
    }

    this.setState({ status: 'checking', error: null, percent: null });
    const result = await autoUpdater.checkForUpdates();
    if (!result || !result.isUpdateAvailable) {
      this.setState({ status: 'not-available', availableVersion: null, checkedAt: Date.now() });
      return this.getState();
    }

    const updateInfo = result.updateInfo;
    this.setState({
      status: 'downloading',
      availableVersion: updateInfo.version,
      percent: 0,
      error: null,
    });
    await autoUpdater.downloadUpdate(result.cancellationToken);
    return this.getState();
  }

  private async checkGitHub(suffix: string): Promise<AppUpdateState> {
    if (
      this.checkingGitHub ||
      ['downloading', 'downloaded', 'installing'].includes(this.state.status)
    )
      return this.getState();
    this.checkingGitHub = true;
    if (!this.asset) this.setState({ status: 'checking', error: null });
    try {
      const next = await latestRelease(this.state.currentVersion, suffix);
      // The user may have started a download while the periodic check was running.
      if (['checking', 'available', 'error'].includes(this.state.status)) {
        this.asset = next;
        this.setState({
          status: next ? 'available' : 'not-available',
          availableVersion: next?.version ?? null,
          error: null,
          checkedAt: Date.now(),
        });
      }
    } catch {
      this.warn('[Update] Unable to check GitHub releases');
      if (!this.asset) this.setState({ status: 'error', error: 'check', checkedAt: Date.now() });
    } finally {
      this.checkingGitHub = false;
    }
    return this.getState();
  }

  private async downloadGitHub(): Promise<AppUpdateState> {
    const asset = this.asset;
    if (!asset || !['available', 'error'].includes(this.state.status)) return this.getState();
    this.setState({ status: 'downloading', transferred: 0, percent: 0, total: null, error: null });
    try {
      this.file = await downloadRelease(asset, join(app.getPath('userData'), 'updates'), (patch) =>
        this.setState(patch)
      );
      this.setState({ status: 'downloaded', percent: 100 });
    } catch {
      this.setState({ status: 'error', error: 'download' });
    }
    return this.getState();
  }

  async installDownloaded(): Promise<AppUpdateState> {
    if (this.state.status !== 'downloaded' || !this.asset || !this.file) return this.getState();
    const file = this.file;
    this.setState({ status: 'installing', error: null });
    try {
      // Revalidate on disk: a user may leave the confirmation dialog for hours.
      await verifyFile(file, this.asset.sha256);
    } catch {
      this.file = undefined;
      this.setState({ status: 'error', error: 'verification' });
      return this.getState();
    }
    try {
      if (this.state.installer === 'AppImage') {
        if (!process.env.APPIMAGE) throw new Error('AppImage not found');
        await replaceAppImage(file, process.env.APPIMAGE, this.asset.sha256);
        app.relaunch({ execPath: process.env.APPIMAGE });
        app.quit();
      } else {
        if (await shell.openPath(file)) throw new Error('Installer failed to open');
        this.setState({ status: 'downloaded', error: null });
      }
    } catch {
      shell.showItemInFolder(file);
      this.setState({ status: 'downloaded', error: 'open' });
    }
    return this.getState();
  }

  private configureFeedUrl(): void {
    const explicitUrl = process.env.SOPHRON_UPDATE_URL?.trim();
    const channel = normalizeUpdateChannel(process.env.SOPHRON_UPDATE_CHANNEL);
    if (!explicitUrl) {
      autoUpdater.channel = channel === DEFAULT_UPDATE_CHANNEL ? null : channel;
      return;
    }

    try {
      const parsed = new URL(explicitUrl);
      if (parsed.protocol !== 'https:') {
        this.warn('[Update] Ignoring non-HTTPS update URL override.');
        return;
      }
      autoUpdater.setFeedURL({ provider: 'generic', url: parsed.toString() });
    } catch (error) {
      this.warn('[Update] Ignoring invalid update URL override:', error);
    }
  }

  private handleProgress(progress: ProgressInfo): void {
    this.setState({
      status: 'downloading',
      percent: progress.percent,
      transferred: progress.transferred,
      total: progress.total,
      bytesPerSecond: progress.bytesPerSecond,
      error: null,
    });
  }

  private async installDownloadedUpdate(event: UpdateDownloadedEvent): Promise<void> {
    if (this.installing) return;
    this.installing = true;
    this.setState({
      status: 'downloaded',
      availableVersion: event.version,
      percent: 100,
      error: null,
    });
    this.setState({ status: 'installing' });
    try {
      await this.beforeInstall?.();
    } catch (error) {
      this.warn('[Update] Pre-install cleanup failed, continuing update install:', error);
    }
    autoUpdater.quitAndInstall(true, true);
  }

  private setState(next: Partial<AppUpdateState>): void {
    this.state = {
      ...this.state,
      ...next,
      currentVersion: app.getVersion(),
    };
    this.publishState();
  }

  private publishState(): void {
    const targetWindow = this.getWindow();
    if (targetWindow && !targetWindow.isDestroyed()) {
      targetWindow.webContents.send('update.state', this.getState());
    }
  }
}

function normalizeUpdateChannel(value: string | undefined): string {
  const channel = value?.trim() || DEFAULT_UPDATE_CHANNEL;
  return ALLOWED_CHANNELS.has(channel) ? channel : DEFAULT_UPDATE_CHANNEL;
}
