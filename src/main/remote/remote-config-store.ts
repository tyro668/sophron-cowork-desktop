import { createRemoteDefaults, settingsStore } from '../config/settings-store';
import { log } from '../utils/logger';
import type {
  RemoteConfig,
  GatewayConfig,
  FeishuChannelConfig,
  WechatChannelConfig,
  WecomChannelConfig,
  TelegramChannelConfig,
  DingtalkChannelConfig,
  ChannelConfig,
  ControllableChannelType,
  WebSocketChannelConfig,
  PairedUser,
} from './types';

class RemoteConfigStore {
  private saveChannel<K extends keyof RemoteConfig['channels']>(
    type: K,
    config: RemoteConfig['channels'][K]
  ): void {
    const remote = settingsStore.read('remote');
    settingsStore.write('remote', { ...remote, channels: { ...remote.channels, [type]: config } });
  }

  /**
   * Get all remote config
   */
  getAll(): RemoteConfig {
    const { gateway, channels } = settingsStore.read('remote');
    return { gateway, channels };
  }

  /**
   * Get gateway config
   */
  getGatewayConfig(): GatewayConfig {
    return settingsStore.read('remote').gateway;
  }

  /**
   * Filter prototype pollution keys from user-controlled objects
   */
  private filterProtoPollution(obj: Record<string, unknown>): Record<string, unknown> {
    const filtered = { ...obj };
    delete filtered['__proto__'];
    delete filtered['constructor'];
    delete filtered['prototype'];
    return filtered;
  }

  /** Preserve an existing channel toggle unless the incoming config explicitly changes it. */
  private withPreservedChannelEnabled<T extends { enabled?: boolean }>(config: T, current?: T): T {
    return {
      ...config,
      enabled: config.enabled ?? current?.enabled ?? true,
    };
  }

  /**
   * Update gateway config
   */
  setGatewayConfig(config: Partial<GatewayConfig>): void {
    const remote = settingsStore.read('remote');
    settingsStore.write('remote', {
      ...remote,
      gateway: {
        ...remote.gateway,
        ...this.filterProtoPollution(config as Record<string, unknown>),
      },
    });
    log('[RemoteConfig] Gateway config updated');
  }

  /**
   * Get feishu channel config
   */
  getFeishuConfig(): FeishuChannelConfig | undefined {
    return settingsStore.read('remote').channels.feishu;
  }

  /**
   * Set feishu channel config
   */
  setFeishuConfig(config: FeishuChannelConfig): void {
    const current = settingsStore.read('remote').channels[config.type];
    this.saveChannel(config.type, this.withPreservedChannelEnabled(config, current));
    log('[RemoteConfig] Feishu config updated');
  }

  /**
   * Get wechat channel config
   */
  getWechatConfig(): WechatChannelConfig | undefined {
    return settingsStore.read('remote').channels.wechat;
  }

  /**
   * Set wechat channel config
   */
  setWechatConfig(config: WechatChannelConfig): void {
    this.saveChannel('wechat', this.withPreservedChannelEnabled(config, this.getWechatConfig()));
    log('[RemoteConfig] WeChat config updated');
  }

  /** Get the WeCom AI Bot channel config. */
  getWecomConfig(): WecomChannelConfig | undefined {
    return settingsStore.read('remote').channels.wecom;
  }

  /** Persist the WeCom AI Bot channel config. */
  setWecomConfig(config: WecomChannelConfig): void {
    const current = this.getWecomConfig();
    this.saveChannel('wecom', this.withPreservedChannelEnabled(config, current));
    log('[RemoteConfig] WeCom config updated');
  }

  /**
   * Get telegram channel config
   */
  getTelegramConfig(): TelegramChannelConfig | undefined {
    return settingsStore.read('remote').channels.telegram;
  }

  /**
   * Set telegram channel config
   */
  setTelegramConfig(config: TelegramChannelConfig): void {
    this.saveChannel('telegram', config);
    log('[RemoteConfig] Telegram config updated');
  }

  /**
   * Get dingtalk channel config
   */
  getDingtalkConfig(): DingtalkChannelConfig | undefined {
    return settingsStore.read('remote').channels.dingtalk;
  }

  /**
   * Set dingtalk channel config
   */
  setDingtalkConfig(config: DingtalkChannelConfig): void {
    const current = this.getDingtalkConfig();
    this.saveChannel('dingtalk', this.withPreservedChannelEnabled(config, current));
    log('[RemoteConfig] DingTalk config updated');
  }

  /** The envelope is a view of the existing flat record, not a second copy on disk. */
  getChannelConfig(type: ControllableChannelType): ChannelConfig | undefined {
    const config = settingsStore.read('remote').channels[type];
    if (!config) return undefined;
    if (
      config.type !== type ||
      (config.enabled !== undefined && typeof config.enabled !== 'boolean')
    ) {
      throw new Error('Invalid stored channel configuration');
    }
    return { type, enabled: config.enabled ?? true, config };
  }

  /** A credentials edit (including QR registration) is not a request to toggle a bot. */
  saveChannelCredentials(
    config: NonNullable<RemoteConfig['channels'][ControllableChannelType]>,
    gatewayConfig?: Partial<GatewayConfig>
  ): void {
    const current = this.getChannelConfig(config.type);
    this.saveChannelConfig(
      { type: config.type, enabled: current?.enabled ?? config.enabled ?? true, config },
      gatewayConfig
    );
  }

  /** Only the five controllable types have an independently persisted on/off switch. */
  saveChannelConfig(
    { type, enabled, config }: ChannelConfig,
    gatewayConfig?: Partial<GatewayConfig>
  ): void {
    if (!config || type !== config.type || typeof enabled !== 'boolean') {
      throw new Error('Invalid channel configuration');
    }
    if (!['feishu', 'lark', 'wechat', 'wecom', 'dingtalk'].includes(type)) {
      throw new Error('Unsupported channel control');
    }
    if (gatewayConfig) {
      // The channel and edited Webhook settings must land in a single disk write.
      const remote = settingsStore.read('remote');
      settingsStore.write('remote', {
        ...remote,
        channels: { ...remote.channels, [type]: { ...config, enabled } },
        gateway: {
          ...remote.gateway,
          ...this.filterProtoPollution(gatewayConfig as Record<string, unknown>),
        },
      });
      return;
    }
    switch (config.type) {
      case 'feishu':
      case 'lark':
        return this.setFeishuConfig({ ...config, enabled });
      case 'wechat':
        return this.setWechatConfig({ ...config, enabled });
      case 'wecom':
        return this.setWecomConfig({ ...config, enabled });
      case 'dingtalk':
        return this.setDingtalkConfig({ ...config, enabled });
      default:
        throw new Error('Unsupported channel control');
    }
  }

  /** Persist the desired state of a configured, user-controllable channel. */
  setChannelEnabled(type: ControllableChannelType, enabled: boolean): void {
    const config = this.getChannelConfig(type);
    if (!config) {
      throw new Error(`Channel is not configured: ${type}`);
    }
    this.saveChannelConfig({ ...config, enabled });
    log(`[RemoteConfig] Channel ${type} enabled:`, enabled);
  }

  /**
   * Get websocket channel config
   */
  getWebSocketConfig(): WebSocketChannelConfig | undefined {
    return settingsStore.read('remote').channels.websocket;
  }

  /**
   * Set websocket channel config
   */
  setWebSocketConfig(config: WebSocketChannelConfig): void {
    this.saveChannel('websocket', config);
    log('[RemoteConfig] WebSocket config updated');
  }

  /**
   * Check if remote is enabled
   */
  isEnabled(): boolean {
    return this.getGatewayConfig().enabled ?? false;
  }

  /**
   * Enable/disable remote
   */
  setEnabled(enabled: boolean): void {
    this.setGatewayConfig({ enabled });
    log('[RemoteConfig] Remote enabled:', enabled);
  }

  /**
   * Get all paired users
   */
  getPairedUsers(): PairedUser[] {
    return settingsStore.read('remote').pairedUsers;
  }

  /**
   * Add paired user
   */
  addPairedUser(user: PairedUser): void {
    const users = this.getPairedUsers();
    const existingIndex = users.findIndex(
      (u) => u.channelType === user.channelType && u.userId === user.userId
    );

    if (existingIndex >= 0) {
      users[existingIndex] = user;
    } else {
      users.push(user);
    }

    this.savePairedUsers(users);
    log('[RemoteConfig] Paired user added:', user.userId);
  }

  /**
   * Remove paired user
   */
  removePairedUser(channelType: string, userId: string): boolean {
    const users = this.getPairedUsers();
    const newUsers = users.filter((u) => !(u.channelType === channelType && u.userId === userId));

    if (newUsers.length !== users.length) {
      this.savePairedUsers(newUsers);
      log('[RemoteConfig] Paired user removed:', userId);
      return true;
    }

    return false;
  }

  private savePairedUsers(users: PairedUser[]): void {
    const remote = settingsStore.read('remote');
    const { gateway } = remote;
    if (gateway.auth?.mode === 'allowlist') {
      gateway.auth.allowlist = users.map((u) => `${u.channelType}:${u.userId}`);
    }
    settingsStore.write('remote', { ...remote, pairedUsers: users });
  }

  /**
   * Check if user is paired
   */
  isPaired(channelType: string, userId: string): boolean {
    const users = this.getPairedUsers();
    return users.some((u) => u.channelType === channelType && u.userId === userId);
  }

  /**
   * Get config file path
   */
  getPath(): string {
    return settingsStore.path;
  }

  /**
   * Reset all config
   */
  reset(): void {
    settingsStore.write('remote', createRemoteDefaults());
    log('[RemoteConfig] Config reset');
  }
}

// Singleton instance
export const remoteConfigStore = new RemoteConfigStore();
