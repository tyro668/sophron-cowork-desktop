import { importedLibraryId } from '../../migration/libraries';
import { settingsStore } from '../../config/settings-store';
import type { CloudDatasourcePersisted, CloudDatasourceStorePort } from './service';

export class ElectronCloudDatasourceStore implements CloudDatasourceStorePort {
  read(): CloudDatasourcePersisted {
    const saved = settingsStore.read('cloudDatasource');
    const library = importedLibraryId();
    return library && saved.versionLibrary !== library ? { ...saved, versions: {} } : saved;
  }

  write(patch: Partial<CloudDatasourcePersisted>): void {
    const saved = settingsStore.read('cloudDatasource');
    settingsStore.write('cloudDatasource', {
      ...saved,
      ...patch,
      ...(patch.versions ? { versionLibrary: importedLibraryId() } : {}),
    });
  }
}
