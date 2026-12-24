export type SharedProviderType =
  | 'openrouter'
  | 'anthropic'
  | 'custom'
  | 'openai'
  | 'openai-codex'
  | 'deepseek'
  | 'moonshot'
  | 'aliyun'
  | 'zai'
  | 'sophron'
  | 'gemini'
  | 'ollama'
  | 'lmbp';

export type SharedCustomProtocolType = 'anthropic' | 'openai' | 'gemini';
export type VisibleApiProviderType = Exclude<SharedProviderType, 'custom' | 'gemini' | 'sophron'>;
export type VisibleApiProviderOption =
  VisibleApiProviderType | 'custom:openai' | 'custom:anthropic';

export const VISIBLE_API_PROVIDER_OPTIONS = [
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
] as const satisfies readonly VisibleApiProviderOption[];

export interface SharedProviderPreset {
  name: string;
  baseUrl: string;
  models: Array<{ id: string; name: string }>;
  keyPlaceholder: string;
  keyHint: string;
}

export interface SharedProviderPresets {
  openrouter: SharedProviderPreset;
  anthropic: SharedProviderPreset;
  custom: SharedProviderPreset;
  openai: SharedProviderPreset;
  'openai-codex': SharedProviderPreset;
  deepseek: SharedProviderPreset;
  moonshot: SharedProviderPreset;
  aliyun: SharedProviderPreset;
  zai: SharedProviderPreset;
  sophron: SharedProviderPreset;
  gemini: SharedProviderPreset;
  ollama: SharedProviderPreset;
  lmbp: SharedProviderPreset;
}

export interface ModelInputGuidance {
  placeholder: string;
  hint: string;
}

export const API_PROVIDER_PRESETS: SharedProviderPresets = {
  lmbp: { name: 'Avora (LMBP)', baseUrl: '', models: [], keyPlaceholder: '', keyHint: '' },
  openrouter: {
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    models: [
      { id: 'anthropic/claude-opus-5.6', name: 'anthropic/claude-opus-5.6' },
      { id: 'anthropic/claude-sonnet-5.6', name: 'anthropic/claude-sonnet-5.6' },
      { id: 'anthropic/claude-haiku-5.5', name: 'anthropic/claude-haiku-5.5' },
      { id: 'openai/gpt-6.3-astra', name: 'openai/gpt-6.3-astra' },
      { id: 'openai/gpt-6.2-sol', name: 'openai/gpt-6.2-sol' },
      { id: 'google/gemini-4-carbon', name: 'google/gemini-4-carbon' },
      { id: 'google/gemini-4-neon', name: 'google/gemini-4-neon' },
      { id: 'deepseek/deepseek-v4.1-flash', name: 'deepseek/deepseek-v4.1-flash' },
      { id: 'moonshotai/kimi-k3.1-pro', name: 'moonshotai/kimi-k3.1-pro' },
      { id: 'z-ai/glm-5.3', name: 'z-ai/glm-5.3' },
    ],
    keyPlaceholder: 'sk-or-v1-...',
    keyHint: '从 openrouter.ai/keys 获取',
  },
  anthropic: {
    name: 'Anthropic',
    baseUrl: 'https://api.anthropic.com',
    models: [
      { id: 'claude-opus-5-6', name: 'claude-opus-5-6' },
      { id: 'claude-sonnet-5-6', name: 'claude-sonnet-5-6' },
      { id: 'claude-fable-5-2', name: 'claude-fable-5-2' },
      { id: 'claude-haiku-5-5', name: 'claude-haiku-5-5' },
      { id: 'claude-opus-5-5', name: 'claude-opus-5-5' },
      { id: 'claude-sonnet-5-5', name: 'claude-sonnet-5-5' },
    ],
    keyPlaceholder: 'sk-ant-...',
    keyHint: '从 console.anthropic.com 获取',
  },
  openai: {
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    models: [
      { id: 'gpt-6.3-astra', name: 'gpt-6.3-astra' },
      { id: 'gpt-6.2-sol', name: 'gpt-6.2-sol' },
      { id: 'gpt-6.1-sol', name: 'gpt-6.1-sol' },
      { id: 'gpt-6.1-terra', name: 'gpt-6.1-terra' },
      { id: 'gpt-6-astra', name: 'gpt-6-astra' },
      { id: 'gpt-6-luna', name: 'gpt-6-luna' },
      { id: 'gpt-5.6-sol', name: 'gpt-5.6-sol' },
      { id: 'gpt-5.4-mini', name: 'gpt-5.4-mini' },
    ],
    keyPlaceholder: 'sk-...',
    keyHint: '从 platform.openai.com 获取',
  },
  'openai-codex': {
    name: 'ChatGPT 订阅',
    baseUrl: 'https://chatgpt.com/backend-api',
    models: [
      { id: 'gpt-6.3-astra', name: 'GPT-6.3-Astra' },
      { id: 'gpt-6.2-astra', name: 'GPT-6.2-Astra' },
      { id: 'gpt-6.2-sol', name: 'GPT-6.2-Sol' },
      { id: 'gpt-6.1-terra', name: 'GPT-6.1 Terra' },
      { id: 'gpt-6.1-sol', name: 'GPT-6.1 Sol' },
      { id: 'gpt-6-astra', name: 'GPT-6 Astra' },
      { id: 'gpt-6-sol', name: 'GPT-6 Sol' },
      { id: 'gpt-6-luna', name: 'GPT-6 Luna' },
    ],
    keyPlaceholder: '使用 ChatGPT 订阅登录',
    keyHint: '使用本地 codex CLI 登录态或浏览器 OAuth 登录，无需 API Key',
  },
  deepseek: {
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com',
    models: [
      { id: 'deepseek-v4-pro', name: 'deepseek-v4-pro' },
      { id: 'deepseek-flash', name: 'deepseek-flash' },
    ],
    keyPlaceholder: 'sk-...',
    keyHint: '从 platform.deepseek.com 获取',
  },
  moonshot: {
    name: 'Moonshot',
    baseUrl: 'https://api.moonshot.ai/v1',
    models: [
      { id: 'kimi-k3.1-pro', name: 'kimi-k3.1-pro' },
      { id: 'kimi-k3.1-pro-highspeed', name: 'kimi-k3.1-pro-highspeed' },
      { id: 'kimi-k3', name: 'kimi-k3' },
    ],
    keyPlaceholder: 'sk-...',
    keyHint: '从 platform.kimi.ai / platform.moonshot.ai 获取',
  },
  aliyun: {
    name: 'Aliyun',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    models: [
      { id: 'qwen4-max', name: 'Qwen4-Max' },
      { id: 'qwen3.8-max', name: 'Qwen3.8-Max' },
      { id: 'qwen3.8-flash', name: 'Qwen3.8-Flash' },
      { id: 'qwen3.7-plus', name: 'Qwen3.7-Plus' },
      { id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro' },
      { id: 'glm-5.3', name: 'GLM-5.3' },
    ],
    keyPlaceholder: 'sk-...',
    keyHint: '从阿里云百炼控制台 / DashScope 获取',
  },
  zai: {
    name: 'Z.AI',
    baseUrl: 'https://api.z.ai/api/paas/v4',
    models: [
      { id: 'glm-5.4', name: 'glm-5.4' },
      { id: 'glm-5.3', name: 'glm-5.3' },
      { id: 'glm-5.3-flash', name: 'glm-5.3-flash' },
      { id: 'glm-5.3-flashx', name: 'glm-5.3-flashx' },
      { id: 'glm-5.2', name: 'glm-5.2' },
      { id: 'glm-5-turbo', name: 'glm-5-turbo' },
    ],
    keyPlaceholder: 'sk-...',
    keyHint: '从 docs.z.ai / Z.AI Open Platform 获取',
  },
  sophron: {
    name: '内置 LLM',
    baseUrl: '',
    models: [],
    keyPlaceholder: '登录后自动使用',
    keyHint: '使用桌面登录态调用后端 LLM 代理并统计 AI 积分',
  },
  gemini: {
    name: 'Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com',
    models: [
      { id: 'gemini-4-carbon', name: 'gemini-4-carbon' },
      { id: 'gemini-4-neon', name: 'gemini-4-neon' },
      { id: 'gemini-4-hydrogen', name: 'gemini-4-hydrogen' },
      { id: 'gemini-3.8-flash', name: 'gemini-3.8-flash' },
      { id: 'gemini-3.5-flash-lite', name: 'gemini-3.5-flash-lite' },
    ],
    keyPlaceholder: 'AIza...',
    keyHint: '从 aistudio.google.com 获取',
  },
  ollama: {
    name: 'Ollama',
    baseUrl: 'http://localhost:11434/v1',
    models: [
      { id: 'qwen3.5:9b', name: 'qwen3.5:9b' },
      { id: 'gemma4:12b', name: 'gemma4:12b' },
      { id: 'gpt-oss:20b', name: 'gpt-oss:20b' },
      { id: 'llama4:latest', name: 'llama4:latest' },
    ],
    keyPlaceholder: '可留空',
    keyHint: '多数 Ollama 部署可留空；如果你的代理层要求鉴权，也可以填写 Key',
  },
  custom: {
    name: '更多模型',
    baseUrl: '',
    models: [
      { id: 'deepseek-v4-pro', name: 'deepseek-v4-pro' },
      { id: 'deepseek-flash', name: 'deepseek-flash' },
      { id: 'kimi-k3.1-pro', name: 'kimi-k3.1-pro' },
      { id: 'glm-5.4', name: 'glm-5.4' },
      { id: 'MiniMax-M3', name: 'MiniMax-M3' },
      { id: 'qwen4-max', name: 'qwen4-max' },
      { id: 'grok-4.7', name: 'grok-4.7' },
      { id: 'mistral-large-4', name: 'mistral-large-4' },
    ],
    keyPlaceholder: 'sk-xxx',
    keyHint: '输入你的 API Key',
  },
};

export const PI_AI_CURATED_PRESETS: Record<string, { piProvider: string; pick: string[] }> = {
  openrouter: {
    piProvider: 'openrouter',
    pick: [
      'anthropic/claude-opus-5.6',
      'anthropic/claude-sonnet-5.6',
      'anthropic/claude-haiku-5.5',
      'openai/gpt-6.3-astra',
      'openai/gpt-6.2-sol',
      'google/gemini-4-carbon',
      'google/gemini-4-neon',
      'deepseek/deepseek-v4.1-flash',
      'moonshotai/kimi-k3.1-pro',
      'z-ai/glm-5.3',
    ],
  },
  anthropic: {
    piProvider: 'anthropic',
    pick: [
      'claude-opus-5-6',
      'claude-sonnet-5-6',
      'claude-fable-5-2',
      'claude-haiku-5-5',
      'claude-opus-5-5',
      'claude-sonnet-5-5',
    ],
  },
  openai: {
    piProvider: 'openai',
    pick: [
      'gpt-6.3-astra',
      'gpt-6.2-sol',
      'gpt-6.1-sol',
      'gpt-6.1-terra',
      'gpt-6-astra',
      'gpt-6-luna',
      'gpt-5.6-sol',
      'gpt-5.4-mini',
    ],
  },
  'openai-codex': {
    piProvider: 'openai-codex',
    pick: [
      'gpt-6.3-astra',
      'gpt-6.2-astra',
      'gpt-6.2-sol',
      'gpt-6.1-terra',
      'gpt-6.1-sol',
      'gpt-6-astra',
      'gpt-6-sol',
      'gpt-6-luna',
    ],
  },
  deepseek: {
    piProvider: 'deepseek',
    pick: ['deepseek-v4-pro', 'deepseek-flash'],
  },
  moonshot: {
    piProvider: 'moonshotai',
    pick: ['kimi-k3.1-pro', 'kimi-k3.1-pro-highspeed', 'kimi-k3'],
  },
  zai: {
    piProvider: 'zai',
    pick: ['glm-5.4', 'glm-5.3', 'glm-5.3-flash', 'glm-5.3-flashx', 'glm-5.2', 'glm-5-turbo'],
  },
  aliyun: {
    piProvider: 'aliyun',
    pick: [
      'qwen4-max',
      'qwen3.8-max',
      'qwen3.8-flash',
      'qwen3.7-plus',
      'deepseek-v4-pro',
      'glm-5.3',
    ],
  },
  gemini: {
    piProvider: 'google',
    pick: [
      'gemini-4-carbon',
      'gemini-4-neon',
      'gemini-4-hydrogen',
      'gemini-3.8-flash',
      'gemini-3.5-flash-lite',
    ],
  },
};

export function getModelInputGuidance(
  provider: SharedProviderType,
  customProtocol: SharedCustomProtocolType = 'anthropic'
): ModelInputGuidance {
  if (provider === 'openrouter') {
    return {
      placeholder: 'openai/gpt-6.3-astra, anthropic/claude-sonnet-5.6, google/gemini-4-neon',
      hint: 'Use the exact model ID for the selected protocol or endpoint.',
    };
  }

  if (provider === 'custom' && customProtocol === 'openai') {
    return {
      placeholder: 'deepseek-v4-pro, deepseek-flash, qwen4-max, gpt-6.2-sol',
      hint: 'Use the exact model ID for the selected protocol or endpoint.',
    };
  }

  if (provider === 'custom' && customProtocol === 'gemini') {
    return {
      placeholder: 'gemini-4-carbon, gemini-4-neon, gemini-4-hydrogen, gemini-3.8-flash',
      hint: 'Use the exact model ID for the selected protocol or endpoint.',
    };
  }

  if (provider === 'custom') {
    return {
      placeholder: 'glm-5.4, kimi-k3.1-pro, claude-sonnet-5-6',
      hint: 'Use the exact model ID for the selected protocol or endpoint.',
    };
  }

  if (provider === 'openai') {
    return {
      placeholder: 'gpt-6.3-astra, gpt-6.2-sol, gpt-6.1-terra',
      hint: 'Use the exact model ID for the selected protocol or endpoint.',
    };
  }

  if (provider === 'openai-codex') {
    return {
      placeholder: 'gpt-6.3-astra, gpt-6.2-sol, gpt-6.1-sol, gpt-6-astra',
      hint: 'Use a model available to your ChatGPT subscription (Codex).',
    };
  }

  if (provider === 'deepseek') {
    return {
      placeholder: 'deepseek-v4-pro, deepseek-flash',
      hint: 'Use the exact model ID for the selected protocol or endpoint.',
    };
  }

  if (provider === 'moonshot') {
    return {
      placeholder: 'kimi-k3.1-pro, kimi-k3.1-pro-highspeed, kimi-k3',
      hint: 'Use the exact model ID for the selected protocol or endpoint.',
    };
  }

  if (provider === 'aliyun') {
    return {
      placeholder: 'qwen4-max, qwen3.8-max, qwen3.8-flash, deepseek-v4-pro, glm-5.3',
      hint: 'Use the exact model ID for the selected protocol or endpoint.',
    };
  }

  if (provider === 'zai') {
    return {
      placeholder: 'glm-5.4, glm-5.3, glm-5.3-flash, glm-5-turbo',
      hint: 'Use the exact model ID for the selected protocol or endpoint.',
    };
  }

  if (provider === 'sophron') {
    return {
      placeholder: '',
      hint: 'Use the built-in LLM model returned by the backend proxy.',
    };
  }

  if (provider === 'ollama') {
    return {
      placeholder: 'qwen3.5:9b, gemma4:12b, gpt-oss:20b, llama4:latest',
      hint: 'Use the exact model ID returned by your Ollama server.',
    };
  }

  if (provider === 'gemini') {
    return {
      placeholder: 'gemini-4-carbon, gemini-4-neon, gemini-4-hydrogen, gemini-3.8-flash',
      hint: 'Use the exact model ID for the selected protocol or endpoint.',
    };
  }

  return {
    placeholder: 'claude-opus-5-6, claude-sonnet-5-6, claude-haiku-5-5',
    hint: 'Use the exact model ID for the selected protocol or endpoint.',
  };
}
