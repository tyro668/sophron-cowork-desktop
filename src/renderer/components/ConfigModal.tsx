import { useEffect } from 'react';
import { X, Key, Server, Cpu, CheckCircle, Edit3, Plug, RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { AppConfig, ApiTestResult } from '../types';
import { useApiConfigState } from '../hooks/useApiConfigState';
import { ApiConfigSetManager, pickApiConfigSetManagerProps } from './ApiConfigSetManager';
import { LmbpPairing } from './settings/LmbpPairing';
import { ApiModelSelectorField } from './settings/ApiModelSelectorField';
import { Button } from './ui/button';
import { Dialog } from './ui/dialog';
import { Input } from './ui/input';
import { CommonProviderSetupsCard } from './ProviderGuidance';
import { VISIBLE_API_PROVIDER_OPTIONS } from '../../shared/api-model-presets';
import { showToast } from '../utils/toast';

interface ConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (config: Partial<AppConfig>) => Promise<void>;
  initialConfig?: AppConfig | null;
  isFirstRun?: boolean;
}

const PROVIDER_LABELS: Record<
  | 'anthropic'
  | 'openai'
  | 'openai-codex'
  | 'openrouter'
  | 'deepseek'
  | 'moonshot'
  | 'aliyun'
  | 'zai'
  | 'sophron'
  | 'lmbp'
  | 'ollama'
  | 'custom:openai'
  | 'custom:anthropic',
  string
> = {
  anthropic: 'Anthropic',
  openai: 'OpenAI',
  'openai-codex': 'api.codexSubscriptionLabel',
  openrouter: 'OpenRouter',
  deepseek: 'DeepSeek',
  moonshot: 'Moonshot',
  aliyun: 'Aliyun',
  zai: 'Z.AI',
  sophron: 'api.builtinLlmLabel',
  ollama: 'Ollama',
  lmbp: 'Avora (LMBP)',
  'custom:openai': 'api.openaiCompatibleLabel',
  'custom:anthropic': 'api.anthropicCompatibleLabel',
};

function getProviderDisplayLabel(
  provider: keyof typeof PROVIDER_LABELS,
  t: (key: string) => string
): string {
  const value = PROVIDER_LABELS[provider];
  return value.startsWith('api.') ? t(value) : value;
}

export function ConfigModal({
  isOpen,
  onClose,
  onSave,
  initialConfig,
  isFirstRun,
}: ConfigModalProps) {
  const { t } = useTranslation();
  const apiConfigState = useApiConfigState({
    enabled: isOpen,
    initialConfig,
    onSave,
  });
  const {
    provider,
    customProtocol,
    apiKey,
    baseUrl,
    model,
    customModel,
    useCustomModel,
    modelInputPlaceholder,
    presets,
    currentPreset,
    modelOptions,
    isSaving,
    lastSaveCompletedAt,
    isTesting,
    isRefreshingModels,
    isDiscoveringLocalOllama,
    testResult,
    friendlyTestDetails,
    isOllamaMode,
    requiresApiKey,
    commonProviderSetups,
    setApiKey,
    setBaseUrl,
    setModel,
    setCustomModel,
    toggleCustomModel,
    applyCommonProviderSetup,
    changeProvider,
    changeProtocol,
    handleSave,
    handleTest,
    refreshModelOptions,
    discoverLocalOllama,
    shouldShowOllamaManualModelToggle,
  } = apiConfigState;

  useEffect(() => {
    if (!lastSaveCompletedAt) {
      return;
    }
    const timer = setTimeout(() => {
      onClose();
    }, 1000);
    return () => clearTimeout(timer);
  }, [lastSaveCompletedAt, onClose]);

  const testErrorMessage = (result: ApiTestResult) => {
    switch (result.errorType) {
      case 'missing_key':
        return t('api.testError.missing_key');
      case 'missing_base_url':
        return t('api.testError.missing_base_url');
      case 'unauthorized':
        return t('api.testError.unauthorized');
      case 'not_found':
        return t('api.testError.not_found');
      case 'rate_limited':
        return t('api.testError.rate_limited');
      case 'server_error':
        return t('api.testError.server_error');
      case 'network_error':
        return t('api.testError.network_error');
      case 'ollama_not_running':
        return t('api.testError.ollama_not_running');
      default:
        return t('api.testError.unknown');
    }
  };

  useEffect(() => {
    if (!testResult) return;
    if (testResult.ok) {
      showToast(
        'success',
        t('api.testSuccess', {
          ms: typeof testResult.latencyMs === 'number' ? testResult.latencyMs : '--',
        })
      );
    } else {
      const detail = friendlyTestDetails || testResult.details;
      showToast(
        'error',
        detail ? `${testErrorMessage(testResult)} · ${detail}` : testErrorMessage(testResult)
      );
    }
  }, [testResult]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!isOpen) return null;

  const providerOptions = VISIBLE_API_PROVIDER_OPTIONS;
  const selectedProviderOption = provider === 'custom' ? `custom:${customProtocol}` : provider;
  const isSophronMode = provider === 'sophron';
  const isLmbpMode = provider === 'lmbp';
  const isCodexMode = provider === 'openai-codex';
  const showsBaseUrl = provider === 'custom' || provider === 'ollama';
  const baseUrlPlaceholder =
    provider === 'ollama'
      ? 'http://localhost:11434/v1'
      : currentPreset?.baseUrl || 'https://api.example.com';

  return (
    <Dialog
      open
      onOpenChange={onClose}
      ariaLabelledBy="config-modal-title"
      overlayClassName="bg-black/40"
      className="max-h-[88vh] max-w-[880px] gap-0 overflow-hidden rounded-[20px] p-0"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-4 border-b border-border-subtle bg-surface">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl border border-border-muted bg-accent-muted flex items-center justify-center text-accent shadow-soft">
            <Key className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-text-muted">
              {t('settings.title')}
            </p>
            <h2
              id="config-modal-title"
              className="mt-0.5 text-[17px] font-semibold text-text-primary"
            >
              {isFirstRun ? t('api.firstRunTitle') : t('api.settingsTitle')}
            </h2>
            <p className="text-[13px] text-text-secondary">
              {isFirstRun ? t('api.firstRunSubtitle') : t('api.settingsSubtitle')}
            </p>
          </div>
        </div>
        <Button
          variant="ghost"
          size="icon"
          onClick={onClose}
          className="h-9 w-9 rounded-full"
          aria-label={t('common.close')}
        >
          <X className="w-5 h-5" />
        </Button>
      </div>

      {/* Content */}
      <div className="ui-dialog-pad flex flex-col gap-3 p-6 flex-1 overflow-y-auto bg-background-secondary">
        {/* Config Set Switcher */}
        <ApiConfigSetManager {...pickApiConfigSetManagerProps(apiConfigState)} />

        <section className="ui-group">
          <div className="ui-form-row">
            <div className="ui-form-label items-center">
              <span className="flex items-center gap-1.5">
                <Server className="h-3.5 w-3.5" />
                {t('api.provider')}
              </span>
            </div>
            <div className="ui-form-value py-2">
              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,160px),1fr))] gap-1.5">
                {providerOptions.map((p) => (
                  <button
                    key={p}
                    onClick={() => {
                      if (p === 'custom:openai') {
                        changeProtocol('openai');
                      } else if (p === 'custom:anthropic') {
                        changeProtocol('anthropic');
                      } else {
                        changeProvider(p);
                      }
                    }}
                    className={`h-8 px-3 rounded-full text-[13px] font-medium transition-all ${
                      selectedProviderOption === p
                        ? 'bg-accent-muted text-accent ring-1 ring-inset ring-accent/30'
                        : 'bg-surface-muted text-text-secondary hover:bg-surface-hover hover:text-text-primary'
                    }`}
                  >
                    {p === 'custom:openai' || p === 'custom:anthropic'
                      ? getProviderDisplayLabel(p, t)
                      : presets?.[p]?.name || getProviderDisplayLabel(p, t) || p}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {isLmbpMode && (
            <LmbpPairing
              key={apiConfigState.selectedConfigSetId}
              selectedModel={model}
              onModels={apiConfigState.applyLmbpModels}
            />
          )}

          {!isSophronMode && !isCodexMode && !isLmbpMode && (
            <div className="ui-form-row">
              <div className="ui-form-label items-center">
                <span className="flex items-center gap-1.5">
                  <Key className="h-3.5 w-3.5" />
                  {t('api.apiKey')}
                </span>
              </div>
              <div className="ui-form-value">
                <Input
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder={currentPreset?.keyPlaceholder || t('api.enterApiKey')}
                  className="h-8 px-2.5"
                />
              </div>
            </div>
          )}

          {provider === 'custom' && customProtocol === 'gemini' && (
            <div className="ui-form-row">
              <div className="ui-form-label items-center">
                <span className="flex items-center gap-1.5">
                  <Server className="h-3.5 w-3.5" />
                  {t('api.protocol')}
                </span>
              </div>
              <div className="ui-form-value py-2">
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'anthropic', label: 'Anthropic' },
                      { id: 'openai', label: 'OpenAI' },
                      { id: 'gemini', label: 'Gemini' },
                    ] as const
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      onClick={() => changeProtocol(mode.id)}
                      className={`h-8 px-3 rounded-md text-[13px] font-medium transition-all ${
                        customProtocol === mode.id
                          ? 'bg-accent text-accent-foreground'
                          : 'bg-surface-hover text-text-secondary hover:bg-surface-active'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {showsBaseUrl && (
            <div className="ui-form-row">
              <div className="ui-form-label items-center">
                <span className="flex items-center gap-1.5">
                  <Server className="h-3.5 w-3.5" />
                  {t('api.baseUrl')}
                </span>
              </div>
              <div className="ui-form-value">
                <div className="flex items-center gap-2">
                  <Input
                    type="text"
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    placeholder={baseUrlPlaceholder}
                    className="h-8 flex-1 px-2.5"
                  />
                  {isOllamaMode && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        void discoverLocalOllama();
                      }}
                      disabled={isDiscoveringLocalOllama}
                      className="h-auto gap-1 rounded-md bg-accent-muted px-2 py-1 text-xs text-text-primary hover:bg-accent-muted"
                    >
                      <Plug className="w-3 h-3" />
                      {isDiscoveringLocalOllama
                        ? t('api.discoveringLocalOllama')
                        : t('api.discoverLocalOllama')}
                    </Button>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="ui-form-row">
            <div className="ui-form-label items-center">
              <span className="flex items-center gap-1.5">
                <Cpu className="h-3.5 w-3.5" />
                {t('api.model')}
              </span>
            </div>
            <div className="ui-form-value">
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <ApiModelSelectorField
                    useCustomModel={useCustomModel}
                    model={model}
                    customModel={customModel}
                    modelOptions={modelOptions}
                    modelInputPlaceholder={modelInputPlaceholder}
                    onModelChange={setModel}
                    onCustomModelChange={setCustomModel}
                    inputClassName="h-8 px-2.5"
                    triggerClassName="h-8 w-full justify-between rounded-lg bg-surface px-3 text-text-primary"
                  />
                </div>
                <div className="flex items-center gap-2">
                  {(isOllamaMode || isSophronMode || isCodexMode || isLmbpMode) && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        void refreshModelOptions();
                      }}
                      className="h-auto gap-1 rounded-md bg-surface-hover px-2 py-1 text-xs hover:bg-surface-active"
                      disabled={isRefreshingModels}
                    >
                      <RefreshCw
                        className={`w-3 h-3 ${isRefreshingModels ? 'animate-spin' : ''}`}
                      />
                      {isRefreshingModels ? t('api.refreshingModels') : t('api.refreshModels')}
                    </Button>
                  )}
                  {!isLmbpMode && shouldShowOllamaManualModelToggle && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={toggleCustomModel}
                      className={`h-auto gap-1 rounded-md px-2 py-1 text-xs ${
                        useCustomModel
                          ? 'bg-accent-muted text-text-primary ring-1 ring-inset ring-accent/20 hover:bg-accent-muted'
                          : 'bg-surface-hover hover:bg-surface-active'
                      }`}
                    >
                      <Edit3 className="w-3 h-3" />
                      {isOllamaMode
                        ? useCustomModel
                          ? t('api.useDetectedModels')
                          : t('api.manualModel')
                        : useCustomModel
                          ? t('api.usePreset')
                          : t('api.custom')}
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        {isCodexMode && <p className="text-xs text-text-muted">{t('api.codexAuthDescription')}</p>}

        {provider === 'custom' && (
          <CommonProviderSetupsCard
            setups={commonProviderSetups}
            onApplySetup={applyCommonProviderSetup}
          />
        )}
      </div>

      {/* Footer */}
      <div className="flex items-center justify-end gap-2.5 border-t border-border-subtle bg-surface px-6 py-4">
        <Button
          variant="secondary"
          size="lg"
          onClick={handleTest}
          loading={isTesting}
          disabled={requiresApiKey && !apiKey.trim()}
          className="gap-2 px-5"
        >
          {isTesting ? (
            t('api.testingConnection')
          ) : (
            <>
              <Plug className="w-4 h-4" />
              {t('api.testConnection')}
            </>
          )}
        </Button>
        <Button
          variant="primary"
          size="lg"
          onClick={() => {
            void handleSave();
          }}
          loading={isSaving}
          disabled={requiresApiKey && !apiKey.trim()}
          className="gap-2 px-5"
        >
          {isSaving ? (
            t('common.saving')
          ) : (
            <>
              <CheckCircle className="w-4 h-4" />
              {isFirstRun ? t('api.getStarted') : t('api.saveSettings')}
            </>
          )}
        </Button>
      </div>
    </Dialog>
  );
}
