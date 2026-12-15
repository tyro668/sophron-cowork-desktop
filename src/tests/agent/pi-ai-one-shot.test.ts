import { beforeEach, describe, expect, it, vi } from 'vitest';

const completeSimpleMock = vi.hoisted(() => vi.fn());
const authMocks = vi.hoisted(() => ({
  getProviderApiKey: vi.fn(),
  setRuntimeApiKey: vi.fn(),
  ensureCodexCredentials: vi.fn(),
}));

vi.mock('@earendil-works/pi-ai/compat', () => ({
  completeSimple: completeSimpleMock,
  getModel: vi.fn(() => undefined),
}));

vi.mock('../../main/agent/shared-auth', () => ({
  setRuntimeApiKey: authMocks.setRuntimeApiKey,
  getProviderApiKey: authMocks.getProviderApiKey,
}));
vi.mock('../../main/config/codex-auth', () => ({
  OPENAI_CODEX_PROVIDER: 'openai-codex',
  ensureCodexCredentials: authMocks.ensureCodexCredentials,
  hasCodexCredentials: vi.fn(() => true),
}));

import type { AppConfig } from '../../main/config/config-store';
import { runPiAiOneShot } from '../../main/agent/pi-ai-one-shot';

function makeConfig(): AppConfig {
  return {
    provider: 'custom',
    customProtocol: 'openai',
    apiKey: 'test-key',
    baseUrl: 'https://example.test/v1',
    model: 'test-model',
    activeProfileKey: 'custom:openai',
    profiles: {},
    activeConfigSetId: 'default',
    configSets: [],
    defaultWorkdir: '',
    globalSkillsPath: '',
    enableDevLogs: false,
    theme: 'light',
    accentTheme: 'mint',
    logoVariant: 'mark',
  keepDockIconOnClose: true,
    permissionPolicy: 'auto_review',
    sandboxEnabled: false,
    memoryEnabled: true,
    memoryRuntime: {
      llm: {
        inheritFromActive: true,
        apiKey: '',
        baseUrl: '',
        model: '',
        timeoutMs: 180000,
      },
      embedding: {
        inheritFromActive: true,
        apiKey: '',
        baseUrl: '',
        model: 'text-embedding-3-small',
        timeoutMs: 180000,
      },
      useEmbedding: false,
      maxNavSteps: 2,
      ingestionConcurrency: 4,
      storageRoot: '',
      evalEnabled: false,
      evalWorkspaces: [],
      evalMaxRounds: 12,
      evalArtifactsRoot: '',
      promptIterationRounds: 2,
    },
    personalAnalysis: {
      apiOrigin: '',
      apiKey: '',
      updatedAt: 0,
    },
    enableThinking: false,
    thinkingLevel: 'medium',
    isConfigured: true,
  };
}

describe('runPiAiOneShot', () => {
  beforeEach(() => {
    authMocks.ensureCodexCredentials.mockReturnValue(true);
    authMocks.getProviderApiKey.mockResolvedValue('oauth-access-token');
    completeSimpleMock.mockReset();
    completeSimpleMock.mockResolvedValue({
      content: [{ type: 'text', text: 'ok' }],
      stopReason: 'stop',
    });
  });

  it('passes generation options through to completeSimple', async () => {
    await runPiAiOneShot('hello', 'system', makeConfig(), {
      temperature: 0.2,
      maxTokens: 1234,
    });

    expect(completeSimpleMock).toHaveBeenCalledTimes(1);
    expect(completeSimpleMock.mock.calls[0][2]).toMatchObject({
      apiKey: 'test-key',
      temperature: 0.2,
      maxTokens: 1234,
    });
  });

  it('keeps concurrent one-shot routes and credentials local to their requests', async () => {
    const config = makeConfig();
    const tasks = ['a', 'b'].map((id) => ({
      ...config,
      baseUrl: `https://${id}.example.test/v1`,
      apiKey: `task-${id}`,
    }));
    await Promise.all(tasks.map((task) => runPiAiOneShot('hello', '', task)));
    await runPiAiOneShot('retry', '', tasks[0]);
    expect(
      completeSimpleMock.mock.calls.map(([model, , options]) => [model.baseUrl, options.apiKey])
    ).toEqual([tasks[0], tasks[1], tasks[0]].map(({ baseUrl, apiKey }) => [baseUrl, apiKey]));
    expect(authMocks.setRuntimeApiKey).not.toHaveBeenCalled();
  });

  it('drops temperature for openai-codex models (ChatGPT backend rejects it)', async () => {
    await runPiAiOneShot(
      'hello',
      'system',
      {
        ...makeConfig(),
        provider: 'openai-codex',
        customProtocol: undefined,
        baseUrl: undefined,
        model: 'gpt-5.1-codex',
      },
      { temperature: 0.2, maxTokens: 1234 }
    );

    expect(completeSimpleMock).toHaveBeenCalledTimes(1);
    const passedModel = completeSimpleMock.mock.calls[0][0];
    expect(passedModel.api).toBe('openai-codex-responses');
    const passedOptions = completeSimpleMock.mock.calls[0][2];
    expect(passedOptions).not.toHaveProperty('temperature');
    expect(passedOptions).toMatchObject({ maxTokens: 1234 });
    expect(passedOptions.apiKey).toBe('oauth-access-token');
    expect(authMocks.setRuntimeApiKey).not.toHaveBeenCalled();
  });

  it('resolves OAuth for every call without publishing a global API-key override', async () => {
    const config = {
      ...makeConfig(),
      provider: 'openai-codex' as const,
      apiKey: '',
      model: 'gpt-5.1-codex',
      baseUrl: undefined,
    };
    authMocks.getProviderApiKey
      .mockResolvedValueOnce('first-token')
      .mockResolvedValueOnce('rotated-token');
    await runPiAiOneShot('first', 'system', config);
    await runPiAiOneShot('second', 'system', config);
    expect(completeSimpleMock.mock.calls[0][2].apiKey).toBe('first-token');
    expect(completeSimpleMock.mock.calls[1][2].apiKey).toBe('rotated-token');
    expect(authMocks.setRuntimeApiKey).not.toHaveBeenCalled();
  });
});
