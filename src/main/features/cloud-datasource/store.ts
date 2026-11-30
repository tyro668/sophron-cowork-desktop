/**
 * 云数据源配置的加密持久化（electron-store + 仓库统一的密钥派生 / 轮换工具，与远程控制配置
 * 同一套机制）。token 只存在这里。
 */
import Store from 'electron-store';

import { log, logWarn } from '../../utils/logger';
import { createEncryptedStoreWithKeyRotation } from '../../utils/store-encryption';
import { type CloudDatasourcePersisted, type CloudDatasourceStorePort } from './service';

type Record_ = CloudDatasourcePersisted & Record<string, unknown>;

export class ElectronCloudDatasourceStore implements CloudDatasourceStorePort {
  private readonly store: Store<Record_>;

  constructor() {
    this.store = createEncryptedStoreWithKeyRotation<Record_>({
      stableKey: 'sophron-cloud-datasource-stable-v1',
      legacyKeys: [],
      storeOptions: {
        name: 'cloud-datasource',
        projectName: 'sophron',
        defaults: {
          config: null,
          autoConnect: true,
          groups: [],
          versions: {},
          // 缺省 0：老用户（v1 无此字段）与新安装都会先走一次迁移，迁移后写入当前版本
          schemaVersion: 0,
        },
      },
      logPrefix: '[CloudDatasourceStore]',
      log,
      warn: logWarn,
    }) as unknown as Store<Record_>;
  }

  read(): CloudDatasourcePersisted {
    return {
      config: this.store.get('config') ?? null,
      autoConnect: this.store.get('autoConnect') ?? true,
      groups: this.store.get('groups') ?? [],
      versions: this.store.get('versions') ?? {},
      schemaVersion: this.store.get('schemaVersion') ?? 0,
      // v1 字段只读不删，便于回退
      sourceName: this.store.get('sourceName') as string | undefined,
      files: this.store.get('files') as string[] | undefined,
    };
  }

  write(patch: Partial<CloudDatasourcePersisted>): void {
    for (const [key, value] of Object.entries(patch)) {
      this.store.set(key, value as never);
    }
  }
}
