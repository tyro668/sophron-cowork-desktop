import { describe, expect, it } from 'vitest';
import type { AppConfig } from '../src/renderer/types';
import fs from 'node:fs';
import path from 'node:path';
import { shouldAutoDiscoverLocalOllamaBaseUrl } from '../src/shared/ollama-base-url';
import { VISIBLE_API_PROVIDER_OPTIONS } from '../src/shared/api-model-presets';
import {
  FALLBACK_PROVIDER_PRESETS,
  buildApiConfigSnapshot,
  getModelInputGuidance,
  isCustomAnthropicLoopbackGateway,
  isCustomGeminiLoopbackGateway,
  isCustomOpenAiLoopbackGateway,
  profileKeyFromProvider,
  profileKeyToProvider,
} from '../src/renderer/hooks/useApiConfigState';
import { resolveProfileModelOptions } from '../src/renderer/hooks/api-config-model';

const discoveryHookPath = path.resolve(process.cwd(), 'src/renderer/hooks/useApiModelDiscovery.ts');

describe('api config state helpers', () => {
  it('exposes first-class providers and OpenAI/Anthropic compatible protocols in the API provider picker', () => {
    expect(VISIBLE_API_PROVIDER_OPTIONS).toEqual([
      'deepseek',
      'moonshot',
      'aliyun',
      'zai',
      'anthropic',
      'openai',
      'openai-codex',
      'openrouter',
      'ollama',
      'lmbp',
      'custom:openai',
      'custom:anthropic',
    ]);
    expect(VISIBLE_API_PROVIDER_OPTIONS).not.toContain('custom');
  });

  it('maps provider/protocol to profile key and back', () => {
    expect(profileKeyToProvider('lmbp')).toEqual({ provider: 'lmbp', customProtocol: 'anthropic' });
    expect(profileKeyFromProvider('openrouter')).toBe('openrouter');
    expect(profileKeyFromProvider('deepseek')).toBe('deepseek');
    expect(profileKeyFromProvider('moonshot')).toBe('moonshot');
    expect(profileKeyFromProvider('aliyun')).toBe('aliyun');
    expect(profileKeyFromProvider('zai')).toBe('zai');
    expect(profileKeyFromProvider('ollama')).toBe('ollama');
    expect(profileKeyFromProvider('custom', 'openai')).toBe('custom:openai');
    expect(profileKeyFromProvider('custom', 'gemini')).toBe('custom:gemini');
    expect(profileKeyToProvider('custom:anthropic')).toEqual({
      provider: 'custom',
      customProtocol: 'anthropic',
    });
    expect(profileKeyToProvider('gemini')).toEqual({
      provider: 'gemini',
      customProtocol: 'gemini',
    });
    expect(profileKeyToProvider('ollama')).toEqual({
      provider: 'ollama',
      customProtocol: 'openai',
    });
    expect(profileKeyToProvider('deepseek')).toEqual({
      provider: 'deepseek',
      customProtocol: 'openai',
    });
    expect(profileKeyToProvider('moonshot')).toEqual({
      provider: 'moonshot',
      customProtocol: 'openai',
    });
    expect(profileKeyToProvider('aliyun')).toEqual({
      provider: 'aliyun',
      customProtocol: 'openai',
    });
    expect(profileKeyToProvider('zai')).toEqual({
      provider: 'zai',
      customProtocol: 'openai',
    });
  });

  it('defaults first-run API config to DeepSeek V4 Pro', () => {
    const snapshot = buildApiConfigSnapshot(undefined, FALLBACK_PROVIDER_PRESETS);

    expect(snapshot.activeProfileKey).toBe('deepseek');
    expect(snapshot.profiles.deepseek.model).toBe('deepseek-v4-pro');
  });

  it('restores an Avora selection before the device reconnects', () => {
    const model = 'dev_example/work/team/model';
    const config = { provider: 'lmbp', activeProfileKey: 'lmbp', model } as AppConfig;
    const snapshot = buildApiConfigSnapshot(config, FALLBACK_PROVIDER_PRESETS);
    expect(snapshot.profiles.lmbp).toMatchObject({
      model,
      apiKey: '',
      baseUrl: '',
      useCustomModel: false,
    });
    expect(resolveProfileModelOptions('lmbp', [], undefined, false)).toEqual([]);
  });

  it('conservatively upgrades legacy localhost ollama config into the ollama profile', () => {
    const config = {
      provider: 'custom',
      customProtocol: 'openai',
      activeProfileKey: 'custom:openai',
      apiKey: '',
      baseUrl: 'http://localhost:11434/v1',
      model: 'qwen3.5:0.8b',
      profiles: {
        'custom:openai': {
          apiKey: '',
          baseUrl: 'http://localhost:11434/v1',
          model: 'qwen3.5:0.8b',
        },
      },
      isConfigured: true,
    } as AppConfig;

    const snapshot = buildApiConfigSnapshot(config, FALLBACK_PROVIDER_PRESETS);
    expect(snapshot.activeProfileKey).toBe('ollama');
    expect(snapshot.profiles.ollama.baseUrl).toBe('http://localhost:11434/v1');
    expect(snapshot.profiles.ollama.model).toBe('qwen3.5:0.8b');
  });

  it('normalizes ollama profile base urls during renderer bootstrap', () => {
    const config = {
      provider: 'ollama',
      customProtocol: 'openai',
      activeProfileKey: 'ollama',
      apiKey: '',
      baseUrl: 'http://localhost:11434/api',
      model: 'qwen3.5:0.8b',
      profiles: {
        ollama: {
          apiKey: '',
          baseUrl: 'http://localhost:11434/api',
          model: 'qwen3.5:0.8b',
        },
      },
      isConfigured: true,
    } as AppConfig;

    const snapshot = buildApiConfigSnapshot(config, FALLBACK_PROVIDER_PRESETS);
    expect(snapshot.profiles.ollama.baseUrl).toBe('http://localhost:11434/v1');
  });

  it('keeps remote custom openai configs generic instead of auto-migrating them to ollama', () => {
    const config = {
      provider: 'custom',
      customProtocol: 'openai',
      activeProfileKey: 'custom:openai',
      apiKey: '',
      baseUrl: 'https://relay.example.internal/v1',
      model: 'qwen3.5:0.8b',
      profiles: {
        'custom:openai': {
          apiKey: '',
          baseUrl: 'https://relay.example.internal/v1',
          model: 'qwen3.5:0.8b',
        },
      },
      isConfigured: true,
    } as AppConfig;

    const snapshot = buildApiConfigSnapshot(config, FALLBACK_PROVIDER_PRESETS);
    expect(snapshot.activeProfileKey).toBe('custom:openai');
  });

  it('exposes ollama presets and guidance', () => {
    expect(FALLBACK_PROVIDER_PRESETS.ollama.baseUrl).toBe('http://localhost:11434/v1');
    expect(FALLBACK_PROVIDER_PRESETS.ollama.keyHint).toContain('Ollama');
    expect(getModelInputGuidance('ollama').placeholder).toContain('qwen');
  });

  it('exposes dedicated provider presets and guidance', () => {
    expect(FALLBACK_PROVIDER_PRESETS.deepseek.baseUrl).toBe('https://api.deepseek.com');
    expect(FALLBACK_PROVIDER_PRESETS.deepseek.models.map((item) => item.id)).toEqual([
      'deepseek-v4-pro',
      'deepseek-flash',
    ]);
    expect(getModelInputGuidance('deepseek').placeholder).toContain('deepseek-flash');
    expect(getModelInputGuidance('deepseek').placeholder).toContain('deepseek-v4-pro');
    expect(getModelInputGuidance('deepseek').placeholder).not.toContain('deepseek-chat');

    expect(FALLBACK_PROVIDER_PRESETS.moonshot.baseUrl).toBe('https://api.moonshot.ai/v1');
    expect(FALLBACK_PROVIDER_PRESETS.moonshot.models.map((item) => item.id)).toEqual([
      'kimi-k3.1-pro',
      'kimi-k3.1-pro-highspeed',
      'kimi-k3',
    ]);
    expect(getModelInputGuidance('moonshot').placeholder).toContain('kimi-k3.1-pro');

    expect(FALLBACK_PROVIDER_PRESETS.aliyun.baseUrl).toBe(
      'https://dashscope.aliyuncs.com/compatible-mode/v1'
    );
    expect(FALLBACK_PROVIDER_PRESETS.aliyun.models.map((item) => item.id)).toEqual([
      'qwen4-max',
      'qwen3.8-max',
      'qwen3.8-flash',
      'qwen3.7-plus',
      'deepseek-v4-pro',
      'glm-5.3',
    ]);
    expect(getModelInputGuidance('aliyun').placeholder).toContain('qwen4-max');
    expect(getModelInputGuidance('aliyun').placeholder).toContain('qwen3.8-max');
    expect(getModelInputGuidance('aliyun').placeholder).toContain('deepseek-v4-pro');
    expect(getModelInputGuidance('aliyun').placeholder).toContain('glm-5.3');

    expect(FALLBACK_PROVIDER_PRESETS.zai.baseUrl).toBe('https://api.z.ai/api/paas/v4');
    expect(FALLBACK_PROVIDER_PRESETS.zai.models.map((item) => item.id)).toContain('glm-5.4');
    expect(FALLBACK_PROVIDER_PRESETS.zai.models.map((item) => item.id)).toContain('glm-5.3-flashx');
    expect(getModelInputGuidance('zai').placeholder).toContain('glm-5.4');
  });

  it('loads existing profile values without overwriting them with defaults', () => {
    const config = {
      provider: 'custom',
      customProtocol: 'openai',
      activeProfileKey: 'custom:openai',
      apiKey: 'sk-active',
      baseUrl: 'https://custom-openai.example/v1',
      model: 'gpt-5.3-codex',
      profiles: {
        'custom:openai': {
          apiKey: 'sk-custom-openai',
          baseUrl: 'https://custom-openai.example/v1',
          model: 'gpt-5.3-codex',
        },
        'custom:anthropic': {
          apiKey: 'sk-custom-anthropic',
          baseUrl: 'https://custom-anthropic.example',
          model: 'glm-4.7',
        },
      },
      isConfigured: true,
    } as AppConfig;

    const snapshot = buildApiConfigSnapshot(config, FALLBACK_PROVIDER_PRESETS);
    expect(snapshot.activeProfileKey).toBe('custom:openai');
    expect(snapshot.profiles['custom:openai'].apiKey).toBe('sk-custom-openai');
    expect(snapshot.profiles['custom:openai'].baseUrl).toBe('https://custom-openai.example/v1');
    expect(snapshot.profiles['custom:anthropic'].apiKey).toBe('sk-custom-anthropic');
  });

  it('applies defaults only for missing profiles', () => {
    const config = {
      provider: 'openai',
      customProtocol: 'anthropic',
      activeProfileKey: 'openai',
      apiKey: 'sk-openai',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-5.4',
      profiles: {
        openai: {
          apiKey: 'sk-openai',
          baseUrl: 'https://api.openai.com/v1',
          model: 'gpt-5.4',
        },
      },
      isConfigured: true,
    } as AppConfig;

    const snapshot = buildApiConfigSnapshot(config, FALLBACK_PROVIDER_PRESETS);
    expect(snapshot.profiles.openai.apiKey).toBe('sk-openai');
    expect(snapshot.profiles.openrouter.baseUrl).toBe(FALLBACK_PROVIDER_PRESETS.openrouter.baseUrl);
    expect(snapshot.profiles['custom:anthropic'].model).toBe(
      FALLBACK_PROVIDER_PRESETS.custom.models[0]?.id
    );
    expect(snapshot.profiles['custom:anthropic'].useCustomModel).toBe(true);
    expect(snapshot.profiles['custom:anthropic'].customModel).toBe('');
  });

  it('detects local custom anthropic loopback gateway url', () => {
    expect(isCustomAnthropicLoopbackGateway('http://127.0.0.1:8082')).toBe(true);
    expect(isCustomAnthropicLoopbackGateway('http://localhost:8082')).toBe(true);
    expect(isCustomAnthropicLoopbackGateway('http://[::1]:8082')).toBe(true);
    expect(isCustomAnthropicLoopbackGateway('http://0.0.0.0:8082')).toBe(false);
    expect(isCustomAnthropicLoopbackGateway('https://proxy.example.com')).toBe(false);
  });

  it('detects local custom gemini loopback gateway url', () => {
    expect(isCustomGeminiLoopbackGateway('http://127.0.0.1:8082')).toBe(true);
    expect(isCustomGeminiLoopbackGateway('http://localhost:8082')).toBe(true);
    expect(isCustomGeminiLoopbackGateway('http://[::1]:8082')).toBe(true);
    expect(isCustomGeminiLoopbackGateway('http://0.0.0.0:8082')).toBe(false);
    expect(isCustomGeminiLoopbackGateway('https://proxy.example.com')).toBe(false);
  });

  it('detects local custom openai loopback gateway url', () => {
    expect(isCustomOpenAiLoopbackGateway('http://127.0.0.1:8082/v1')).toBe(true);
    expect(isCustomOpenAiLoopbackGateway('http://localhost:8082')).toBe(true);
    expect(isCustomOpenAiLoopbackGateway('http://[::1]:8082')).toBe(true);
    expect(isCustomOpenAiLoopbackGateway('http://0.0.0.0:8082')).toBe(false);
    expect(isCustomOpenAiLoopbackGateway('https://relay.example.com/v1')).toBe(false);
  });

  it('loads gemini provider and custom gemini profile values without fallback drift', () => {
    const config = {
      provider: 'custom',
      customProtocol: 'gemini',
      activeProfileKey: 'custom:gemini',
      apiKey: 'AIza-relay',
      baseUrl: 'https://gemini-proxy.example/v1',
      model: 'gemini/gemini-2.5-pro',
      profiles: {
        gemini: {
          apiKey: 'AIza-official',
          baseUrl: 'https://generativelanguage.googleapis.com',
          model: 'gemini/gemini-2.5-flash',
        },
        'custom:gemini': {
          apiKey: 'AIza-relay',
          baseUrl: 'https://gemini-proxy.example/v1',
          model: 'gemini/gemini-2.5-pro',
        },
      },
      isConfigured: true,
    } as AppConfig;

    const snapshot = buildApiConfigSnapshot(config, FALLBACK_PROVIDER_PRESETS);
    expect(snapshot.activeProfileKey).toBe('custom:gemini');
    expect(snapshot.profiles.gemini.apiKey).toBe('AIza-official');
    expect(snapshot.profiles['custom:gemini'].baseUrl).toBe('https://gemini-proxy.example/v1');
  });

  it('keeps pristine custom openai profile in manual input mode', () => {
    const pristineModel = FALLBACK_PROVIDER_PRESETS.openai.models[0]?.id || '';
    const config = {
      provider: 'custom',
      customProtocol: 'openai',
      activeProfileKey: 'custom:openai',
      apiKey: '',
      baseUrl: 'https://api.openai.com/v1',
      model: pristineModel,
      profiles: {
        'custom:openai': {
          apiKey: '',
          baseUrl: 'https://api.openai.com/v1',
          model: pristineModel,
        },
      },
      isConfigured: false,
    } as AppConfig;

    const snapshot = buildApiConfigSnapshot(config, FALLBACK_PROVIDER_PRESETS);
    expect(snapshot.profiles['custom:openai'].useCustomModel).toBe(true);
    expect(snapshot.profiles['custom:openai'].customModel).toBe('');
    expect(snapshot.profiles['custom:openai'].model).toBe(pristineModel);
  });

  it('exposes updated preset lists and custom guidance', () => {
    expect(FALLBACK_PROVIDER_PRESETS.openai.models.map((item) => item.id)).toContain(
      'gpt-6.3-astra'
    );
    expect(FALLBACK_PROVIDER_PRESETS.openai.models.map((item) => item.id)).toContain('gpt-6.2-sol');
    expect(FALLBACK_PROVIDER_PRESETS.openai.models.map((item) => item.id)).not.toContain('gpt-5.2');
    expect(FALLBACK_PROVIDER_PRESETS['openai-codex'].models.map((item) => item.id)).toContain(
      'gpt-6.3-astra'
    );
    expect(FALLBACK_PROVIDER_PRESETS['openai-codex'].models.map((item) => item.id)).toContain(
      'gpt-6.1-sol'
    );
    expect(
      resolveProfileModelOptions(
        'openai-codex',
        FALLBACK_PROVIDER_PRESETS['openai-codex'].models,
        [{ id: 'gpt-6.1-sol', name: 'GPT-6.1 Sol' }],
        true
      ).map((item) => item.id)
    ).toEqual(['gpt-6.1-sol']);
    expect(
      resolveProfileModelOptions(
        'openai-codex',
        FALLBACK_PROVIDER_PRESETS['openai-codex'].models,
        [],
        true
      ).some((item) => item.id === 'gpt-6.3-astra')
    ).toBe(true);
    expect(FALLBACK_PROVIDER_PRESETS.anthropic.models.map((item) => item.id)).toContain(
      'claude-opus-5-6'
    );
    expect(FALLBACK_PROVIDER_PRESETS.anthropic.models.map((item) => item.id)).toContain(
      'claude-sonnet-5-6'
    );
    expect(FALLBACK_PROVIDER_PRESETS.gemini.models.map((item) => item.id)).toContain(
      'gemini-4-carbon'
    );
    expect(FALLBACK_PROVIDER_PRESETS.gemini.models.map((item) => item.id)).toContain(
      'gemini-4-hydrogen'
    );
    expect(FALLBACK_PROVIDER_PRESETS.custom.models.map((item) => item.id)).toContain(
      'kimi-k3.1-pro'
    );
    expect(FALLBACK_PROVIDER_PRESETS.custom.models.map((item) => item.id)).toContain('glm-5.4');
    expect(FALLBACK_PROVIDER_PRESETS.custom.models.map((item) => item.id)).toContain('MiniMax-M3');
    expect(FALLBACK_PROVIDER_PRESETS.custom.models.map((item) => item.id)).toContain('grok-4.7');
    expect(FALLBACK_PROVIDER_PRESETS.custom.models.map((item) => item.id)).toContain(
      'mistral-large-4'
    );

    expect(getModelInputGuidance('custom', 'openai').placeholder).toContain('deepseek-v4-pro');
    expect(getModelInputGuidance('custom', 'openai').placeholder).not.toContain('kimi');
    expect(getModelInputGuidance('custom', 'openai').hint).toContain(
      'selected protocol or endpoint'
    );
  });

  it('wires local Ollama discovery through the shared config hook', () => {
    const source = fs.readFileSync(discoveryHookPath, 'utf8');
    expect(source).toContain('configClient.discoverLocal({');
    expect(source).toContain('baseUrl: requestedBaseUrl || undefined');
    expect(source).toContain("showErrorKey('api.localOllamaNotFound')");
    expect(source).toContain("showSuccessKey('api.localOllamaDiscovered'");
    expect(source).toContain("showErrorKey('api.localOllamaNoModels')");
    expect(source).toContain('ollamaDiscoverRequestIdRef');
    // useReducer refactor: cleared via dispatch action instead of direct setter
    expect(source).toContain(
      "dispatch({ type: 'CLEAR_DISCOVERED_MODELS', profileKey: requestedProfileKey })"
    );
    expect(source).toContain('autoSelectModelId: models[0]?.id');
    expect(source).not.toContain("showErrorKey('api.localOllamaModelUnavailable'");
    expect(source).not.toContain('shouldAutoDiscoverLocalOllamaBaseUrl(baseUrl)');
    expect(source).toContain('void refreshModelOptions({ silent: true })');
    expect(source).toContain("showErrorKey('api.testError.ollama_not_running')");
  });

  it('keeps the shared auto-discovery helper constrained to the default local endpoint', () => {
    expect(shouldAutoDiscoverLocalOllamaBaseUrl(undefined)).toBe(true);
    expect(shouldAutoDiscoverLocalOllamaBaseUrl('')).toBe(true);
    expect(shouldAutoDiscoverLocalOllamaBaseUrl('http://localhost:11434')).toBe(true);
    expect(shouldAutoDiscoverLocalOllamaBaseUrl('http://localhost:11434/api')).toBe(true);
    expect(shouldAutoDiscoverLocalOllamaBaseUrl('http://127.0.0.1:11434')).toBe(false);
    expect(shouldAutoDiscoverLocalOllamaBaseUrl('http://127.0.0.1:8080/v1')).toBe(false);
    expect(shouldAutoDiscoverLocalOllamaBaseUrl('https://ollama.example.internal/v1')).toBe(false);
  });
});
