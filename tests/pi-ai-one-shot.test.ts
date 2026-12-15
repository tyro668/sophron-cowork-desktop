import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../src/main/config/config-store';

const mocks = vi.hoisted(() => ({
  completeSimple: vi.fn(),
  streamSimple: vi.fn(),
  setRuntimeApiKey: vi.fn(),
  resolvePiRegistryModel: vi.fn(),
  buildSyntheticPiModel: vi.fn(),
}));

vi.mock('electron-store', () => {
  class MockStore<T extends Record<string, unknown>> {
    public store: Record<string, unknown>;
    public path = '/tmp/mock-pi-ai-one-shot-config.json';

    constructor(options: { defaults?: Record<string, unknown> }) {
      this.store = {
        ...(options?.defaults || {}),
      };
    }

    get<K extends keyof T>(key: K): T[K] {
      return this.store[key as string] as T[K];
    }

    set(key: string | Record<string, unknown>, value?: unknown): void {
      if (typeof key === 'string') {
        this.store[key] = value;
        return;
      }
      this.store = {
        ...this.store,
        ...key,
      };
    }

    clear(): void {
      this.store = {};
    }
  }

  return {
    default: MockStore,
  };
});

vi.mock('@earendil-works/pi-ai/compat', () => ({
  completeSimple: mocks.completeSimple,
  streamSimple: mocks.streamSimple,
}));

vi.mock('../src/main/agent/lmbp-model', () => ({
  resolveLmbpTarget: ({ model }: { model: string }) => ({
    model: { id: model, provider: 'lmbp', api: 'anthropic-messages' },
    apiKey: 'loopback-test-key',
  }),
}));

vi.mock('../src/main/agent/shared-auth', () => ({
  setRuntimeApiKey: mocks.setRuntimeApiKey,
  getProviderApiKey: vi.fn(),
}));

vi.mock('../src/main/agent/pi-model-resolution', () => ({
  resolvePiRouteProtocol: (provider?: string, customProtocol?: string) => {
    if (provider === 'custom') {
      if (customProtocol === 'openai' || customProtocol === 'gemini') {
        return customProtocol;
      }
      return 'anthropic';
    }
    if (
      provider === 'ollama' ||
      provider === 'openai' ||
      provider === 'openrouter' ||
      provider === 'deepseek' ||
      provider === 'moonshot' ||
      provider === 'aliyun' ||
      provider === 'zai'
    ) {
      return 'openai';
    }
    if (provider === 'gemini') {
      return 'gemini';
    }
    return provider || 'anthropic';
  },
  resolvePiModelString: ({
    model,
    customProtocol,
    provider,
  }: {
    model?: string;
    customProtocol?: string;
    provider?: string;
  }) => {
    const value = model?.trim() || 'claude-sonnet-4-6';
    if (value.includes('/')) {
      return value;
    }
    const modelProvider =
      provider === 'custom' ? customProtocol || 'anthropic' : provider || 'anthropic';
    return `${modelProvider}/${value}`;
  },
  resolvePiRegistryModel: mocks.resolvePiRegistryModel,
  buildSyntheticPiModel: mocks.buildSyntheticPiModel,
  applyPiModelRuntimeOverrides: (model: unknown) => model,
  resolveEffectiveThinkingLevel: (
    model: { reasoning?: boolean; thinkingLevelMap?: Record<string, string | null | undefined> },
    level: string
  ) => {
    if (level === 'off') return 'off';
    if (model.reasoning === false) return 'off';
    const order = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
    const isSupported = (candidate: string) => {
      const mapped = model.thinkingLevelMap?.[candidate];
      if (mapped === null) return false;
      if (candidate === 'xhigh' || candidate === 'max') return mapped !== undefined;
      return true;
    };
    if (isSupported(level)) return level;
    for (let i = order.indexOf(level) - 1; i >= 0; i -= 1) {
      if (isSupported(order[i])) return order[i];
    }
    return 'off';
  },
  resolveSyntheticPiModelFallback: ({
    rawModel,
    resolvedModelString,
    rawProvider,
    routeProtocol,
    baseUrl,
  }: {
    rawModel?: string;
    resolvedModelString: string;
    rawProvider?: string;
    routeProtocol: string;
    baseUrl?: string;
  }) => {
    const raw = rawModel?.trim() || '';
    const resolved = resolvedModelString.trim();
    const parts = resolved.split('/');
    const strippedModelId = parts.length >= 2 ? parts.slice(1).join('/') : resolved;
    const preserve =
      ['openrouter', 'custom', 'deepseek', 'moonshot', 'aliyun', 'zai'].includes(
        rawProvider || ''
      ) &&
      routeProtocol === 'openai' &&
      raw.includes('/');
    return {
      provider:
        rawProvider === 'openrouter' ? 'openrouter' : parts[0] || rawProvider || routeProtocol,
      modelId: preserve ? resolved : strippedModelId,
      baseUrl,
    };
  },
  inferPiApi: (protocol: string) => {
    if (protocol === 'anthropic') return 'anthropic-messages';
    if (protocol === 'gemini' || protocol === 'google') return 'google-generative-ai';
    return 'openai-completions';
  },
}));

import { probeWithPiAi, runPiAiOneShot } from '../src/main/agent/pi-ai-one-shot';

function createConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    provider: 'openai',
    apiKey: 'sk-saved',
    baseUrl: 'https://api.openai.com/v1',
    customProtocol: 'openai',
    model: 'gpt-5.4',
    activeProfileKey: 'openai',
    profiles: {},
    activeConfigSetId: 'default',
    configSets: [],
    defaultWorkdir: '',
    globalSkillsPath: '',
    enableDevLogs: true,
    theme: 'light',
    accentTheme: 'mint',
    logoVariant: 'mark',
  keepDockIconOnClose: true,
    permissionPolicy: 'auto_review',
    sandboxEnabled: false,
    memoryEnabled: false,
    memoryRuntime: {
      llm: { inheritFromActive: true, timeoutMs: 180000 },
      embedding: { inheritFromActive: true, timeoutMs: 180000 },
      useEmbedding: false,
      maxNavSteps: 2,
      ingestionConcurrency: 4,
    },
    personalAnalysis: { apiOrigin: '', apiKey: '', updatedAt: 0 },
    enableThinking: false,
    thinkingLevel: 'medium',
    isConfigured: true,
    ...overrides,
  };
}

describe('probeWithPiAi', () => {
  beforeEach(() => {
    mocks.completeSimple.mockReset();
    mocks.streamSimple.mockReset();
    mocks.setRuntimeApiKey.mockReset();
    mocks.resolvePiRegistryModel.mockReset();
    mocks.buildSyntheticPiModel.mockReset();

    mocks.resolvePiRegistryModel.mockReturnValue({
      id: 'gpt-5.4',
      provider: 'openai',
      api: 'openai-completions',
      baseUrl: 'https://api.openai.com/v1',
    });
    mocks.completeSimple.mockResolvedValue({
      content: [{ type: 'text', text: '4' }],
    });
  });

  it('uses per-call reasoning without inheriting or changing conversation thinking settings', async () => {
    const config = createConfig({ enableThinking: true, thinkingLevel: 'high' });
    await runPiAiOneShot('test', '', config);
    expect(mocks.completeSimple.mock.calls.at(-1)?.[2].reasoning).toBeUndefined();
    await runPiAiOneShot('test', '', config, { reasoning: 'low' });
    expect(mocks.completeSimple.mock.calls.at(-1)?.[2].reasoning).toBe('low');
    await runPiAiOneShot('test', '', config, { reasoning: 'xhigh' });
    expect(mocks.completeSimple.mock.calls.at(-1)?.[2].reasoning).toBe('high');
    await runPiAiOneShot('test', '', config, { reasoning: 'off' });
    expect(mocks.completeSimple.mock.calls.at(-1)?.[2].reasoning).toBeUndefined();
    expect(config.enableThinking).toBe(true);
  });

  it('reports real streamed model activity without exposing reasoning to the caller', async () => {
    const onActivity = vi.fn();
    mocks.streamSimple.mockReturnValue({
      async *[Symbol.asyncIterator]() {
        yield { type: 'start' };
        yield { type: 'thinking_delta', delta: 'internal reasoning' };
        yield { type: 'thinking_delta', delta: '' };
        yield { type: 'text_delta', delta: '{}' };
      },
      result: async () => ({ content: [{ type: 'text', text: '{}' }], stopReason: 'stop' }),
    });
    const result = await runPiAiOneShot('test', '', createConfig(), { onActivity });
    expect(result.text).toBe('{}');
    expect(onActivity.mock.calls).toEqual([[], []]);
    expect(mocks.completeSimple).not.toHaveBeenCalled();
  });

  it('forwards the AbortSignal to the provider on the streaming path', async () => {
    const controller = new AbortController();
    mocks.streamSimple.mockImplementationOnce((_model, _context, options) => ({
      async *[Symbol.asyncIterator]() {
        yield { type: 'text_delta', delta: 'partial' };
        controller.abort();
      },
      result: async () => ({
        content: [{ type: 'text', text: 'partial' }],
        stopReason: options?.signal?.aborted ? 'aborted' : 'stop',
      }),
    }));
    await expect(
      runPiAiOneShot('test', '', createConfig(), {
        signal: controller.signal,
        onTextDelta: () => undefined,
      })
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(mocks.streamSimple.mock.calls.at(-1)?.[2].signal).toBe(controller.signal);
  });

  it('rejects cancellation even when the provider resolves an aborted response', async () => {
    const controller = new AbortController();
    mocks.completeSimple.mockImplementationOnce(async () => {
      controller.abort();
      return { content: [], stopReason: 'aborted', errorMessage: 'aborted' };
    });
    await expect(
      runPiAiOneShot('test', '', createConfig(), { signal: controller.signal })
    ).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('sends no request when cancelled before the call goes out', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      runPiAiOneShot('test', '', createConfig(), {
        signal: controller.signal,
        onTextDelta: () => {},
      })
    ).rejects.toMatchObject({ name: 'AbortError' });
    await expect(
      runPiAiOneShot('test', '', createConfig(), { signal: controller.signal })
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(mocks.completeSimple).not.toHaveBeenCalled();
    expect(mocks.streamSimple).not.toHaveBeenCalled();
  });

  it('does not fall back to saved api key when the draft explicitly clears it', async () => {
    const result = await probeWithPiAi(
      {
        provider: 'openai',
        apiKey: '',
        model: 'gpt-5.4',
      },
      createConfig()
    );

    expect(result).toEqual({
      ok: false,
      errorType: 'missing_key',
      details: 'API key is required.',
    });
    expect(mocks.completeSimple).not.toHaveBeenCalled();
  });

  it('does not fall back to saved model when the draft explicitly clears it', async () => {
    const result = await probeWithPiAi(
      {
        provider: 'openai',
        apiKey: 'sk-current',
        model: '',
      },
      createConfig()
    );

    expect(result).toEqual({
      ok: false,
      errorType: 'unknown',
      details: 'missing_model',
    });
    expect(mocks.completeSimple).not.toHaveBeenCalled();
  });

  it('allows empty key for loopback custom anthropic probe requests', async () => {
    const result = await probeWithPiAi(
      {
        provider: 'custom',
        customProtocol: 'anthropic',
        apiKey: '',
        baseUrl: 'http://127.0.0.1:8082',
        model: 'glm-5',
      },
      createConfig({
        provider: 'custom',
        customProtocol: 'anthropic',
        apiKey: '',
        baseUrl: 'http://127.0.0.1:8082',
        model: 'glm-5',
        activeProfileKey: 'custom:anthropic',
      })
    );

    expect(result.ok).toBe(true);
    expect(mocks.completeSimple).toHaveBeenCalledTimes(1);
    expect(mocks.completeSimple.mock.calls[0]?.[2]).toEqual({
      apiKey: 'sk-ant-local-proxy',
    });
  });

  it('treats thinking-only response as successful probe', async () => {
    mocks.completeSimple.mockResolvedValue({
      content: [{ type: 'thinking', thinking: 'Let me think about this probe request...' }],
    });

    const result = await probeWithPiAi(
      { provider: 'openai', apiKey: 'sk-test', model: 'kimi-k2.5' },
      createConfig()
    );

    expect(result.ok).toBe(true);
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it('returns empty_probe_response when thinking blocks are empty', async () => {
    mocks.completeSimple.mockResolvedValue({
      content: [{ type: 'thinking', thinking: '' }],
    });

    const result = await probeWithPiAi(
      { provider: 'openai', apiKey: 'sk-test', model: 'kimi-k2.5' },
      createConfig()
    );

    expect(result.ok).toBe(false);
    expect(result.details).toBe('empty_probe_response');
  });

  it('accepts the bare arithmetic answer from an Avora Codex subscription', async () => {
    const model = 'dev_test/subscription/gpt-6.2-sol';
    const result = await probeWithPiAi(
      { provider: 'lmbp', apiKey: '', model, verificationLevel: 'deep' },
      createConfig()
    );

    expect(mocks.completeSimple).toHaveBeenCalledWith(
      expect.objectContaining({ id: model, provider: 'lmbp' }),
      expect.objectContaining({
        messages: [expect.objectContaining({ role: 'user', content: 'What is 2+2?' })],
      }),
      expect.objectContaining({ apiKey: 'loopback-test-key' })
    );
    expect(result.ok).toBe(true);
  });

  it('checks the final answer when the response also contains thinking', async () => {
    mocks.completeSimple.mockResolvedValue({
      content: [
        { type: 'thinking', thinking: 'Adding two and two.' },
        { type: 'text', text: '4' },
      ],
    });

    const result = await probeWithPiAi(
      { provider: 'openai', apiKey: 'sk-test', model: 'kimi-k2.5' },
      createConfig()
    );

    expect(result.ok).toBe(true);
  });

  it.each(['**4**', '4.', 'The answer is four.', '2 + 2 = 4', '\uFF14\u3002'])(
    'accepts a formatted arithmetic answer: %s',
    async (answer) => {
      mocks.completeSimple.mockResolvedValue({
        content: [{ type: 'text', text: answer }],
      });

      const result = await probeWithPiAi(
        { provider: 'openai', apiKey: 'sk-test', model: 'gpt-5.4' },
        createConfig()
      );

      expect(result.ok).toBe(true);
    }
  );

  it.each(['5', '404', 'HTTP 429', 'What is 2+2?', 'sdk_probe_ok'])(
    'rejects an incorrect or unrelated final answer: %s',
    async (answer) => {
      mocks.completeSimple.mockResolvedValue({
        content: [
          { type: 'thinking', thinking: '2 + 2 = 4' },
          { type: 'text', text: answer },
        ],
      });

      const result = await probeWithPiAi(
        { provider: 'openai', apiKey: 'sk-test', model: 'gpt-5.4' },
        createConfig()
      );

      expect(result).toMatchObject({ ok: false, details: `probe_response_mismatch:${answer}` });
    }
  );

  it('maps ECONNREFUSED to ollama_not_running for ollama provider', async () => {
    mocks.completeSimple.mockRejectedValue(new Error('connect ECONNREFUSED 127.0.0.1:11434'));

    const result = await probeWithPiAi(
      {
        provider: 'ollama',
        apiKey: '',
        baseUrl: 'http://localhost:11434',
        model: 'qwen3.5:0.8b',
      },
      createConfig({
        provider: 'ollama',
        apiKey: '',
        baseUrl: 'http://localhost:11434',
        model: 'qwen3.5:0.8b',
        activeProfileKey: 'ollama',
      })
    );

    expect(result.ok).toBe(false);
    expect(result.errorType).toBe('ollama_not_running');
    expect(result.details).toMatch(/ECONNREFUSED/i);
  });

  it('maps ECONNREFUSED to network_error for non-ollama provider', async () => {
    mocks.completeSimple.mockRejectedValue(new Error('connect ECONNREFUSED 127.0.0.1:8080'));

    const result = await probeWithPiAi(
      {
        provider: 'custom',
        customProtocol: 'openai',
        apiKey: 'sk-test',
        baseUrl: 'http://127.0.0.1:8080',
        model: 'gpt-4.1-mini',
      },
      createConfig({
        provider: 'custom',
        customProtocol: 'openai',
        apiKey: 'sk-test',
        baseUrl: 'http://127.0.0.1:8080',
        model: 'gpt-4.1-mini',
        activeProfileKey: 'custom:openai',
      })
    );

    expect(result.ok).toBe(false);
    expect(result.errorType).toBe('network_error');
  });

  it('normalizes ollama probe base urls before building synthetic models', async () => {
    mocks.resolvePiRegistryModel.mockReturnValue(undefined);
    mocks.buildSyntheticPiModel.mockReturnValue({
      id: 'qwen3.5:0.8b',
      provider: 'ollama',
      api: 'openai-completions',
      baseUrl: 'http://localhost:11434/v1',
    });

    const result = await probeWithPiAi(
      {
        provider: 'ollama',
        apiKey: '',
        baseUrl: 'http://localhost:11434',
        model: 'qwen3.5:0.8b',
      },
      createConfig({
        provider: 'ollama',
        apiKey: '',
        baseUrl: 'http://localhost:11434',
        model: 'qwen3.5:0.8b',
        activeProfileKey: 'ollama',
      })
    );

    expect(result.ok).toBe(true);
    expect(mocks.buildSyntheticPiModel).toHaveBeenCalledWith(
      'qwen3.5:0.8b',
      expect.any(String),
      'openai',
      'http://localhost:11434/v1',
      'openai-completions'
    );
  });

  it('keeps explicit openrouter model namespaces for synthetic fallback models', async () => {
    mocks.resolvePiRegistryModel.mockReturnValue(undefined);
    mocks.buildSyntheticPiModel.mockReturnValue({
      id: 'z-ai/glm-5-turbo',
      provider: 'openrouter',
      api: 'openai-completions',
      baseUrl: 'https://openrouter.ai/api/v1',
    });

    const result = await probeWithPiAi(
      {
        provider: 'openrouter',
        apiKey: 'sk-or-test',
        model: 'z-ai/glm-5-turbo',
        baseUrl: 'https://openrouter.ai/api/v1',
      },
      createConfig({
        provider: 'openrouter',
        apiKey: 'sk-or-test',
        baseUrl: 'https://openrouter.ai/api/v1',
        customProtocol: 'anthropic',
        model: 'z-ai/glm-5-turbo',
        activeProfileKey: 'openrouter',
      })
    );

    expect(result.ok).toBe(true);
    expect(mocks.buildSyntheticPiModel).toHaveBeenCalledWith(
      'z-ai/glm-5-turbo',
      'openrouter',
      'openai',
      'https://openrouter.ai/api/v1',
      'openai-completions'
    );
  });

  it('uses OpenAI-compatible routing for dedicated DeepSeek provider probes', async () => {
    mocks.resolvePiRegistryModel.mockReturnValue(undefined);
    mocks.buildSyntheticPiModel.mockReturnValue({
      id: 'deepseek-v4-flash',
      provider: 'deepseek',
      api: 'openai-completions',
      baseUrl: 'https://api.deepseek.com',
    });

    const result = await probeWithPiAi(
      {
        provider: 'deepseek',
        customProtocol: 'openai',
        apiKey: 'sk-deepseek',
        model: 'deepseek-v4-flash',
        baseUrl: 'https://api.deepseek.com',
      },
      createConfig({
        provider: 'deepseek',
        customProtocol: 'openai',
        apiKey: 'sk-deepseek',
        baseUrl: 'https://api.deepseek.com',
        model: 'deepseek-v4-flash',
        activeProfileKey: 'deepseek',
      })
    );

    expect(result.ok).toBe(true);
    expect(mocks.buildSyntheticPiModel).toHaveBeenCalledWith(
      'deepseek-v4-flash',
      'deepseek',
      'openai',
      'https://api.deepseek.com',
      'openai-completions'
    );
    expect(mocks.completeSimple.mock.calls[0]?.[2]).toEqual({
      apiKey: 'sk-deepseek',
    });
  });

  it('uses OpenAI-compatible routing for dedicated Aliyun provider probes', async () => {
    mocks.resolvePiRegistryModel.mockReturnValue(undefined);
    mocks.buildSyntheticPiModel.mockReturnValue({
      id: 'qwen3-max',
      provider: 'aliyun',
      api: 'openai-completions',
      baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    });

    const result = await probeWithPiAi(
      {
        provider: 'aliyun',
        customProtocol: 'openai',
        apiKey: 'sk-aliyun',
        model: 'qwen3-max',
        baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      },
      createConfig({
        provider: 'aliyun',
        customProtocol: 'openai',
        apiKey: 'sk-aliyun',
        baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
        model: 'qwen3-max',
        activeProfileKey: 'aliyun',
      })
    );

    expect(result.ok).toBe(true);
    expect(mocks.buildSyntheticPiModel).toHaveBeenCalledWith(
      'qwen3-max',
      'aliyun',
      'openai',
      'https://dashscope.aliyuncs.com/compatible-mode/v1',
      'openai-completions'
    );
    expect(mocks.completeSimple.mock.calls[0]?.[2]).toEqual({
      apiKey: 'sk-aliyun',
    });
  });

  // --- Gemini empty_probe_response regression tests (issue #88) ---

  it('surfaces provider error-as-resolve instead of empty_probe_response', async () => {
    mocks.completeSimple.mockResolvedValue({
      content: [],
      stopReason: 'error',
      errorMessage: 'API key not valid. Please pass a valid API key.',
    });

    const result = await probeWithPiAi(
      { provider: 'gemini', apiKey: 'AIza-bad-key', model: 'gemini-2.5-flash' },
      createConfig({
        provider: 'gemini',
        customProtocol: 'gemini',
        apiKey: 'AIza-bad-key',
        model: 'gemini-2.5-flash',
      })
    );

    expect(result.ok).toBe(false);
    expect(result.details).not.toBe('empty_probe_response');
    expect(result.errorType).toBe('unauthorized');
    expect(result.details).toContain('API key not valid');
  });

  it('surfaces aborted stopReason instead of empty_probe_response', async () => {
    mocks.completeSimple.mockResolvedValue({
      content: [],
      stopReason: 'aborted',
      errorMessage: 'Request was aborted',
    });

    const result = await probeWithPiAi(
      { provider: 'openai', apiKey: 'sk-test', model: 'gpt-5.4' },
      createConfig()
    );

    expect(result.ok).toBe(false);
    expect(result.details).not.toBe('empty_probe_response');
  });

  it('maps Gemini API_KEY_INVALID to unauthorized error type', async () => {
    mocks.completeSimple.mockResolvedValue({
      content: [],
      stopReason: 'error',
      errorMessage: 'API_KEY_INVALID',
    });

    const result = await probeWithPiAi(
      { provider: 'gemini', apiKey: 'bad', model: 'gemini-2.5-flash' },
      createConfig({
        provider: 'gemini',
        customProtocol: 'gemini',
        apiKey: 'bad',
        model: 'gemini-2.5-flash',
      })
    );

    expect(result.ok).toBe(false);
    expect(result.errorType).toBe('unauthorized');
  });

  it('maps Gemini PERMISSION_DENIED to unauthorized error type', async () => {
    mocks.completeSimple.mockResolvedValue({
      content: [],
      stopReason: 'error',
      errorMessage: 'PERMISSION_DENIED: The caller does not have permission',
    });

    const result = await probeWithPiAi(
      { provider: 'gemini', apiKey: 'bad', model: 'gemini-2.5-flash' },
      createConfig({
        provider: 'gemini',
        customProtocol: 'gemini',
        apiKey: 'bad',
        model: 'gemini-2.5-flash',
      })
    );

    expect(result.ok).toBe(false);
    expect(result.errorType).toBe('unauthorized');
  });

  it('falls back to generic unknown error for unrecognized provider error', async () => {
    mocks.completeSimple.mockResolvedValue({
      content: [],
      stopReason: 'error',
      errorMessage: 'An unknown error occurred',
    });

    const result = await probeWithPiAi(
      { provider: 'gemini', apiKey: 'key', model: 'gemini-2.5-flash' },
      createConfig({
        provider: 'gemini',
        customProtocol: 'gemini',
        apiKey: 'key',
        model: 'gemini-2.5-flash',
      })
    );

    expect(result.ok).toBe(false);
    expect(result.errorType).toBe('unknown');
    expect(result.details).toBe('An unknown error occurred');
  });

  it('accepts a Gemini response with the equation and its formatted result', async () => {
    mocks.completeSimple.mockResolvedValue({
      content: [{ type: 'text', text: '2+2 = **4**' }],
    });
    const result = await probeWithPiAi(
      { provider: 'gemini', apiKey: 'key', model: 'gemini-2.5-flash' },
      createConfig({ provider: 'gemini', customProtocol: 'gemini', model: 'gemini-2.5-flash' })
    );

    expect(result.ok).toBe(true);
  });
});
