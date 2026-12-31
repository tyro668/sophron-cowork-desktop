import { describe, expect, it } from 'vitest';
import type { AppConfig } from '../src/renderer/types';
import {
  buildApiConfigBootstrap,
  FALLBACK_PROVIDER_PRESETS,
  buildApiConfigDraftSignature,
  buildApiConfigSets,
  buildApiConfigSnapshot,
} from '../src/renderer/hooks/useApiConfigState';
import { shouldAutoPromoteConfigSetAsDefault } from '../src/renderer/hooks/api-config-model';

describe('api config set helpers', () => {
  it('normalizes config sets from app config payload', () => {
    const config = {
      provider: 'openai',
      customProtocol: 'openai',
      activeProfileKey: 'openai',
      apiKey: 'sk-openai',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-5.2',
      activeConfigSetId: 'work',
      configSets: [
        {
          id: 'default',
          name: '\u9ED8\u8BA4\u65B9\u6848',
          isSystem: true,
          provider: 'openrouter',
          customProtocol: 'anthropic',
          activeProfileKey: 'openrouter',
          profiles: {
            openrouter: {
              apiKey: 'sk-or',
              baseUrl: 'https://openrouter.ai/api',
              model: 'anthropic/claude-sonnet-4.5',
            },
          },
          enableThinking: false,
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
        {
          id: 'work',
          name: 'Work OpenAI',
          isSystem: false,
          provider: 'openai',
          customProtocol: 'openai',
          activeProfileKey: 'openai',
          profiles: {
            openai: {
              apiKey: 'sk-work-openai',
              baseUrl: 'https://api.openai.com/v1',
              model: 'gpt-5.2-mini',
            },
          },
          enableThinking: true,
          updatedAt: '2026-01-02T00:00:00.000Z',
        },
      ],
      profiles: {
        openai: {
          apiKey: 'sk-work-openai',
          baseUrl: 'https://api.openai.com/v1',
          model: 'gpt-5.2-mini',
        },
      },
      isConfigured: true,
    } as AppConfig;

    const sets = buildApiConfigSets(config, FALLBACK_PROVIDER_PRESETS);
    expect(sets.length).toBe(2);
    expect(sets[1].name).toBe('Work OpenAI');
    expect(sets[1].profiles.openai?.apiKey).toBe('sk-work-openai');
  });

  it('builds fallback default set when configSets are missing', () => {
    const config = {
      provider: 'openrouter',
      customProtocol: 'anthropic',
      activeProfileKey: 'openrouter',
      apiKey: 'sk-or',
      baseUrl: 'https://openrouter.ai/api',
      model: 'anthropic/claude-sonnet-4.5',
      profiles: {
        openrouter: {
          apiKey: 'sk-or',
          baseUrl: 'https://openrouter.ai/api',
          model: 'anthropic/claude-sonnet-4.5',
        },
      },
      isConfigured: true,
    } as AppConfig;

    const sets = buildApiConfigSets(config, FALLBACK_PROVIDER_PRESETS);
    expect(sets.length).toBe(1);
    expect(sets[0].isSystem).toBe(true);
    expect(sets[0].provider).toBe('openrouter');
  });

  it('generates stable draft signature and detects material changes', () => {
    const snapshot = buildApiConfigSnapshot(undefined, FALLBACK_PROVIDER_PRESETS);
    const signatureA = buildApiConfigDraftSignature(
      snapshot.activeProfileKey,
      snapshot.profiles,
      snapshot.enableThinking,
      snapshot.thinkingLevel
    );
    const signatureB = buildApiConfigDraftSignature(
      snapshot.activeProfileKey,
      snapshot.profiles,
      snapshot.enableThinking,
      snapshot.thinkingLevel
    );
    expect(signatureA).toBe(signatureB);

    const changedProfiles = {
      ...snapshot.profiles,
      openai: {
        ...snapshot.profiles.openai,
        apiKey: 'sk-new',
      },
    };
    const signatureC = buildApiConfigDraftSignature(
      snapshot.activeProfileKey,
      changedProfiles,
      snapshot.enableThinking,
      snapshot.thinkingLevel
    );
    expect(signatureC).not.toBe(signatureA);

    const signatureD = buildApiConfigDraftSignature(
      snapshot.activeProfileKey,
      snapshot.profiles,
      snapshot.enableThinking,
      'high'
    );
    expect(signatureD).not.toBe(signatureA);
  });

  it('builds bootstrap state in one pass with a valid active set', () => {
    const config = {
      provider: 'openai',
      customProtocol: 'openai',
      activeProfileKey: 'openai',
      activeConfigSetId: 'missing',
      apiKey: 'sk-openai',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-5.4',
      configSets: [
        {
          id: 'default',
          name: '默认方案',
          isSystem: true,
          provider: 'openrouter',
          customProtocol: 'anthropic',
          activeProfileKey: 'openrouter',
          profiles: {},
          enableThinking: false,
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      isConfigured: true,
    } as AppConfig;

    const bootstrap = buildApiConfigBootstrap(config, FALLBACK_PROVIDER_PRESETS);
    expect(bootstrap.snapshot.activeProfileKey).toBe('openai');
    expect(bootstrap.configSets).toHaveLength(1);
    expect(bootstrap.activeConfigSetId).toBe('default');
  });

  it('upgrades legacy localhost ollama config sets to ollama in UI bootstrap', () => {
    const config = {
      provider: 'custom',
      customProtocol: 'openai',
      activeProfileKey: 'custom:openai',
      activeConfigSetId: 'legacy-ollama',
      apiKey: '',
      baseUrl: 'http://localhost:11434/v1',
      model: 'qwen3.5:0.8b',
      configSets: [
        {
          id: 'legacy-ollama',
          name: 'Legacy Ollama',
          isSystem: false,
          provider: 'custom',
          customProtocol: 'openai',
          activeProfileKey: 'custom:openai',
          profiles: {
            'custom:openai': {
              apiKey: '',
              baseUrl: 'http://localhost:11434/v1',
              model: 'qwen3.5:0.8b',
            },
          },
          enableThinking: false,
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      isConfigured: true,
    } as AppConfig;

    const bootstrap = buildApiConfigBootstrap(config, FALLBACK_PROVIDER_PRESETS);
    expect(bootstrap.snapshot.activeProfileKey).toBe('ollama');
    expect(bootstrap.configSets[0].provider).toBe('ollama');
    expect(bootstrap.configSets[0].activeProfileKey).toBe('ollama');
    expect(bootstrap.configSets[0].profiles.ollama?.baseUrl).toBe('http://localhost:11434/v1');
  });

  it('normalizes ollama config-set base urls to /v1 in UI bootstrap', () => {
    const config = {
      provider: 'ollama',
      customProtocol: 'openai',
      activeProfileKey: 'ollama',
      activeConfigSetId: 'ollama-remote',
      apiKey: '',
      baseUrl: 'https://ollama.example.internal/proxy',
      model: 'qwen3.5:0.8b',
      configSets: [
        {
          id: 'ollama-remote',
          name: 'Remote Ollama',
          isSystem: false,
          provider: 'ollama',
          customProtocol: 'openai',
          activeProfileKey: 'ollama',
          profiles: {
            ollama: {
              apiKey: '',
              baseUrl: 'https://ollama.example.internal/proxy',
              model: 'qwen3.5:0.8b',
            },
          },
          enableThinking: false,
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      isConfigured: true,
    } as AppConfig;

    const bootstrap = buildApiConfigBootstrap(config, FALLBACK_PROVIDER_PRESETS);
    expect(bootstrap.configSets[0].profiles.ollama?.baseUrl).toBe(
      'https://ollama.example.internal/proxy/v1'
    );
  });

  it('normalizes thinking level from config sets and snapshots', () => {
    const snapshot = buildApiConfigSnapshot(undefined, FALLBACK_PROVIDER_PRESETS);
    expect(snapshot.thinkingLevel).toBe('medium');

    const config = {
      provider: 'openai',
      customProtocol: 'openai',
      activeProfileKey: 'openai',
      apiKey: 'sk-openai',
      model: 'gpt-5.2',
      enableThinking: true,
      thinkingLevel: 'high',
      activeConfigSetId: 'default',
      configSets: [
        {
          id: 'default',
          name: 'Default',
          isSystem: true,
          provider: 'openai',
          customProtocol: 'openai',
          activeProfileKey: 'openai',
          profiles: {},
          enableThinking: true,
          thinkingLevel: 'high',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
        {
          id: 'stale',
          name: 'Stale',
          provider: 'openai',
          customProtocol: 'openai',
          activeProfileKey: 'openai',
          profiles: {},
          enableThinking: true,
          thinkingLevel: 'ultra',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      isConfigured: true,
    } as AppConfig;

    const bootstrap = buildApiConfigBootstrap(config, FALLBACK_PROVIDER_PRESETS);
    expect(bootstrap.snapshot.thinkingLevel).toBe('high');
    expect(bootstrap.configSets[0].thinkingLevel).toBe('high');
    expect(bootstrap.configSets[1].thinkingLevel).toBe('medium');
  });

  it('preserves explicit empty activeConfigSetId and snapshots the first config set', () => {
    const config = {
      provider: 'deepseek',
      customProtocol: 'openai',
      activeProfileKey: 'deepseek',
      activeConfigSetId: '',
      apiKey: '',
      baseUrl: '',
      model: '',
      profiles: {},
      configSets: [
        {
          id: 'work',
          name: 'Work OpenAI',
          isSystem: false,
          provider: 'openai',
          customProtocol: 'openai',
          activeProfileKey: 'openai',
          profiles: {
            openai: {
              apiKey: 'sk-work-openai',
              baseUrl: 'https://api.openai.com/v1',
              model: 'gpt-6.2-sol',
            },
          },
          enableThinking: true,
          thinkingLevel: 'high',
          updatedAt: '2026-01-02T00:00:00.000Z',
        },
      ],
      isConfigured: true,
    } as AppConfig;

    const bootstrap = buildApiConfigBootstrap(config, FALLBACK_PROVIDER_PRESETS);
    expect(bootstrap.activeConfigSetId).toBe('');
    expect(bootstrap.snapshot.activeProfileKey).toBe('openai');
    expect(bootstrap.snapshot.profiles.openai.apiKey).toBe('sk-work-openai');
    expect(bootstrap.snapshot.enableThinking).toBe(true);
    expect(bootstrap.snapshot.thinkingLevel).toBe('high');
  });

  it('preserves explicitly empty configSets array in UI bootstrap', () => {
    const config = {
      provider: 'deepseek',
      customProtocol: 'openai',
      activeProfileKey: 'deepseek',
      activeConfigSetId: '',
      apiKey: '',
      baseUrl: '',
      model: '',
      profiles: {},
      configSets: [],
      isConfigured: false,
    } as unknown as AppConfig;

    const bootstrap = buildApiConfigBootstrap(config, FALLBACK_PROVIDER_PRESETS);
    expect(bootstrap.configSets).toEqual([]);
    expect(bootstrap.activeConfigSetId).toBe('');
  });

  it('auto-promotes only the first configured model set to default', () => {
    const makeSet = (id: string, provider: AppConfig['configSets'][number]['provider']) =>
      ({
        id,
        name: id,
        isSystem: false,
        provider,
        customProtocol: 'openai',
        activeProfileKey: provider || 'deepseek',
        profiles: {},
        enableThinking: false,
        thinkingLevel: 'medium',
        updatedAt: '2026-01-01T00:00:00.000Z',
      }) as AppConfig['configSets'][number];

    // 1. First configured model from empty list -> promote.
    expect(
      shouldAutoPromoteConfigSetAsDefault({
        configSets: [makeSet('set-1', '')],
        activeConfigSetId: '',
        selectedConfigSetId: 'set-1',
        activeModel: '',
      })
    ).toBe(true);

    // 2. First configured model when initial default is empty built-in placeholder -> promote.
    expect(
      shouldAutoPromoteConfigSetAsDefault({
        configSets: [makeSet('default', 'sophron'), makeSet('set-2', '')],
        activeConfigSetId: 'default',
        selectedConfigSetId: 'set-2',
        activeModel: '',
      })
    ).toBe(true);

    // 3. Subsequent model when first model is already default -> never promote.
    expect(
      shouldAutoPromoteConfigSetAsDefault({
        configSets: [makeSet('set-1', 'deepseek'), makeSet('set-2', '')],
        activeConfigSetId: 'set-1',
        selectedConfigSetId: 'set-2',
        activeModel: 'deepseek-v4-pro',
      })
    ).toBe(false);

    // 4. Subsequent model after user cancelled default (even if first model has no credentials yet) -> never promote.
    expect(
      shouldAutoPromoteConfigSetAsDefault({
        configSets: [makeSet('set-1', 'openai-codex'), makeSet('set-2', '')],
        activeConfigSetId: '',
        selectedConfigSetId: 'set-2',
        activeModel: '',
      })
    ).toBe(false);

    // 5. Re-saving an already-configured model after user cancelled default -> never promote.
    expect(
      shouldAutoPromoteConfigSetAsDefault({
        configSets: [makeSet('set-1', 'openai-codex')],
        activeConfigSetId: '',
        selectedConfigSetId: 'set-1',
        activeModel: '',
      })
    ).toBe(false);

    // 6. Subsequent model when empty sophron default exists alongside an already-configured set -> never promote.
    expect(
      shouldAutoPromoteConfigSetAsDefault({
        configSets: [
          makeSet('default', 'sophron'),
          makeSet('set-2', 'deepseek'),
          makeSet('set-3', ''),
        ],
        activeConfigSetId: 'default',
        selectedConfigSetId: 'set-3',
        activeModel: '',
      })
    ).toBe(false);

    // 7. New model while a real built-in model is active -> never promote.
    expect(
      shouldAutoPromoteConfigSetAsDefault({
        configSets: [makeSet('default', 'sophron'), makeSet('set-2', '')],
        activeConfigSetId: 'default',
        selectedConfigSetId: 'set-2',
        activeModel: 'claude-sonnet-5',
      })
    ).toBe(false);
  });
});
