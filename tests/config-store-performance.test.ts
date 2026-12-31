import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  seed: {} as Record<string, unknown>,
}));

import { memorySettings } from './fixtures/application-settings';

import { ConfigStore } from '../src/main/config/config-store';

describe('ConfigStore lightweight reads', () => {
  beforeEach(() => {
    mocks.seed = {};
  });

  it('reads direct scalar keys without invoking full normalization pipeline', () => {
    const store = new ConfigStore(memorySettings(mocks.seed));
    const normalizeSpy = vi.spyOn(
      store as unknown as { normalizeConfig: () => unknown },
      'normalizeConfig'
    );

    const provider = store.get('provider');

    expect(provider).toBe('sophron');
    expect(normalizeSpy).not.toHaveBeenCalled();
  });

  it('reads model through getAll() to ensure normalizeModelIds is applied', () => {
    const store = new ConfigStore(memorySettings(mocks.seed));
    const normalizeSpy = vi.spyOn(
      store as unknown as { normalizeConfig: () => unknown },
      'normalizeConfig'
    );

    const model = store.get('model');

    expect(typeof model).toBe('string');
    expect(normalizeSpy).toHaveBeenCalled();
  });

  it('preserves behavior for profile reads through getAll()', () => {
    const store = new ConfigStore(memorySettings(mocks.seed));

    store.update({
      provider: 'openai',
      customProtocol: 'openai',
      apiKey: 'sk-openai',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-5.4',
    });

    const config = store.getAll();
    expect(config.provider).toBe('openai');
    expect(config.apiKey).toBe('sk-openai');
    expect(config.profiles.openai?.model).toBe('gpt-5.4');
  });
});
