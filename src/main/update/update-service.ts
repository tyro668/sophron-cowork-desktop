import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { app, shell, type BrowserWindow } from 'electron';
import { autoUpdater } from 'electron-updater';
import type { ProgressInfo, UpdateDownloadedEvent } from 'electron-updater';
import type { AppUpdateState } from '../../shared/contracts';
import {
  downloadRelease,
  fetchReleaseBytes,
  installerSuffix,
  latestRelease,
  verifyFile,
  type ReleaseAsset,
} from './github-release';
import { parseDeltaManifest } from './delta-format';
import {
  DeltaUnavailable,
  prepareDeltaUpdate,
  resolveInstalledRoot,
  verifyPreparedDelta,
  type PreparedDelta,
} from './delta-client';
import { applyPreparedDelta, deltaPrerequisites } from './delta-install';
import { applyRelease } from './install-release';
import { systemFetch } from './system-fetch';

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
  isBusy?: () => boolean;
  beforeInstall?: () => Promise<void> | void;
  log: (...args: unknown[]) => void;
  warn: (...args: unknown[]) => void;
  error: (...args: unknown[]) => void;
}

const ALLOWED_CHANNELS = new Set(['stable', 'beta', 'canary']);
const DEFAULT_UPDATE_CHANNEL = 'stable';

export class UpdateService {
  private readonly getWindow: UpdateServiceOptions['getWindow'];
  private readonly isBusy: UpdateServiceOptions['isBusy'];
  private readonly beforeInstall: UpdateServiceOptions['beforeInstall'];
  private readonly log: UpdateServiceOptions['log'];
  private readonly warn: UpdateServiceOptions['warn'];
  private readonly error: UpdateServiceOptions['error'];
  private state: AppUpdateState;
  private readonly githubSuffix: string | null;
  private asset: ReleaseAsset | null = null;
  private file?: string;
  private delta?: PreparedDelta;
  private checkingGitHub = false;
  private initialized = false;
  private installing = false;

  constructor(options: UpdateServiceOptions) {
    this.getWindow = options.getWindow;
    this.isBusy = options.isBusy;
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
      const next = await latestRelease(this.state.currentVersion, suffix, systemFetch);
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
    this.delta = undefined;
    this.file = undefined;
    this.setState({
      status: 'downloading',
      transferred: 0,
      percent: 0,
      total: null,
      delta: undefined,
      error: null,
    });
    if (asset.delta) {
      try {
        this.delta = await this.prepareGitHubDelta(asset);
        this.setState({ status: 'downloaded', percent: 100, delta: true });
        return this.getState();
      } catch (error) {
        this.delta = undefined;
        this.warn(
          '[Update] Incremental update unavailable, using the full installer:',
          error instanceof Error ? error.message : error
        );
      }
    }
    try {
      this.file = await this.downloadFullInstaller(asset);
      this.setState({ status: 'downloaded', percent: 100 });
    } catch {
      this.setState({ status: 'error', error: 'download' });
    }
    return this.getState();
  }

  private downloadFullInstaller(asset: ReleaseAsset): Promise<string> {
    this.setState({
      status: 'downloading',
      transferred: 0,
      percent: 0,
      total: null,
      bytesPerSecond: null,
      delta: false,
      error: null,
    });
    return downloadRelease(
      asset,
      join(app.getPath('userData'), 'updates'),
      (patch) => this.setState(patch),
      systemFetch
    );
  }

  private async prepareGitHubDelta(asset: ReleaseAsset): Promise<PreparedDelta> {
    const delta = asset.delta;
    if (!delta) throw new DeltaUnavailable('missing delta assets');
    if (process.platform !== 'darwin' && process.platform !== 'win32')
      throw new DeltaUnavailable('unsupported platform');
    const root = resolveInstalledRoot(process.platform, process.execPath);
    if (!root) throw new DeltaUnavailable('unsupported install layout');
    const prerequisite = deltaPrerequisites(process.platform, process.resourcesPath);
    if (prerequisite) throw new DeltaUnavailable(prerequisite);
    const compressed = await fetchReleaseBytes(asset.version, delta.manifest.name, {
      sha256: delta.manifest.sha256,
      maxBytes: 8 * 1024 * 1024,
      timeout: 30_000,
      fetcher: systemFetch,
    });
    let manifest;
    try {
      manifest = parseDeltaManifest(JSON.parse(gunzipSync(compressed).toString('utf8')));
    } catch {
      throw new Error('Invalid update manifest');
    }
    return prepareDeltaUpdate({
      root,
      platform: process.platform,
      arch: process.arch,
      version: asset.version,
      manifest,
      workDir: join(app.getPath('userData'), 'updates', 'delta'),
      fetchRange: (start, end, timeout) =>
        fetchReleaseBytes(asset.version, delta.pack.name, {
          maxBytes: end - start + 1,
          timeout,
          range: { start, end },
          fetcher: systemFetch,
        }),
      progress: ({ transferred, total }) =>
        this.setState({
          status: 'downloading',
          transferred,
          total,
          percent: total ? Math.min(99, Math.floor((transferred * 100) / total)) : 0,
          delta: true,
          error: null,
        }),
    });
  }

  async installDownloaded(): Promise<AppUpdateState> {
    if (this.state.status !== 'downloaded' || !this.asset) return this.getState();
    if (!this.delta && !this.file) return this.getState();
    const asset = this.asset;
    const win = this.getWindow();
    if (!win || win.isDestroyed() || this.isBusy?.()) {
      this.setState({ error: 'busy' });
      return this.getState();
    }
    this.setState({ status: 'installing', error: null });
    // Keep the window interactive during the download, not while swapping the app.
    const enabled = win.isEnabled();
    try {
      if (enabled) win.setEnabled(false);
      let execPath: string | null;
      if (this.delta) {
        try {
          await verifyPreparedDelta(this.delta);
          if (win.isDestroyed() || this.isBusy?.()) {
            this.setState({ status: 'downloaded', error: 'busy' });
            return this.getState();
          }
          execPath = await applyPreparedDelta(this.delta);
        } catch (error) {
          this.warn(
            '[Update] Incremental installation unavailable, installing full package:',
            error instanceof Error ? error.message : error
          );
          this.delta = undefined;
          try {
            this.file = await this.downloadFullInstaller(asset);
            await verifyFile(this.file, asset.sha256);
          } catch {
            this.setState({ status: 'error', error: 'download' });
            return this.getState();
          }
          if (win.isDestroyed() || this.isBusy?.()) {
            this.setState({ status: 'downloaded', error: 'busy' });
            return this.getState();
          }
          this.setState({ status: 'installing', error: null });
          try {
            execPath = await applyRelease(this.file, asset);
          } catch {
            this.warn('[Update] Automatic installation unavailable');
            this.setState({ status: 'downloaded', error: 'open' });
            shell.showItemInFolder(this.file);
            return this.getState();
          }
        }
      } else {
        const file = this.file!;
        try {
          await verifyFile(file, asset.sha256);
        } catch {
          this.file = undefined;
          this.setState({ status: 'error', error: 'verification' });
          return this.getState();
        }
        if (win.isDestroyed() || this.isBusy?.()) {
          this.setState({ status: 'downloaded', error: 'busy' });
          return this.getState();
        }
        try {
          execPath = await applyRelease(file, asset);
        } catch {
          this.warn('[Update] Automatic installation unavailable');
          this.setState({ status: 'downloaded', error: 'open' });
          shell.showItemInFolder(file);
          return this.getState();
        }
      }
      if (execPath) app.relaunch({ execPath, args: [] });
      // Use the regular quit path (drains jobs and closes databases). Do not set
      // the electron-updater flag: it skips the application's cleanup handler.
      app.quit();
    } finally {
      if (enabled && !win.isDestroyed() && this.getState().status !== 'installing')
        win.setEnabled(true);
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
