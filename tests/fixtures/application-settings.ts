import type { AppConfig } from '../../src/shared/contracts';
import type { ApplicationSettings } from '../../src/main/config/settings-store';

export function memorySettings(seed: Record<string, unknown> = {}): ApplicationSettings {
  let value: Partial<AppConfig> = structuredClone(seed);
  return {
    path: ':memory:',
    readApplication: () => structuredClone(value),
    writeApplication: (config) => {
      value = structuredClone(config);
    },
  };
}
