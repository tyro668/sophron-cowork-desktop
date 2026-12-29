import { useEffect, useState, type ReactNode } from 'react';
import { LmbpPairing } from './LmbpPairing';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  CheckCircle,
  Cpu,
  Edit3,
  Eye,
  EyeOff,
  Info,
  Layers3,
  Loader2,
  Cable,
  Plug,
  Plus,
  RefreshCw,
  Save,
  SlidersHorizontal,
  KeyRound,
} from 'lucide-react';
import { VISIBLE_API_PROVIDER_OPTIONS } from '../../../shared/api-model-presets';
import { useApiConfigState } from '../../hooks/useApiConfigState';
import type { ProviderType } from '../../types';
import ApiDiagnosticsPanel from '../ApiDiagnosticsPanel';
import {
  ApiConfigSetManager,
  PendingConfigSetBanner,
  pickApiConfigSetManagerProps,
} from '../ApiConfigSetManager';
import { ApiModelSelectorField } from './ApiModelSelectorField';
import { GlassSelect } from '../GlassSelect';
import { CommonProviderSetupsCard } from '../ProviderGuidance';
import { CodexAuthCard } from './CodexAuthCard';

interface ModelOptionItem {
  id: string;
  name: string;
}

function ApiSectionHeader({ icon, title }: { icon: ReactNode; title: string }) {
  return (
    <h3 className="ui-group-title gap-1.5">
      <span className="flex shrink-0 text-text-muted [&>svg]:h-3.5 [&>svg]:w-3.5">{icon}</span>
      {title}
    </h3>
  );
}

function ApiFieldRow({
  label,
  children,
  valueClassName = '',
  rowClassName = '',
}: {
  label: string;
  children: ReactNode;
  valueClassName?: string;
  rowClassName?: string;
}) {
  return (
    <div className={`ui-form-row ${rowClassName}`}>
      <span className="ui-form-label items-center whitespace-nowrap">{label}</span>
      <div className={`ui-form-value ${valueClassName}`}>{children}</div>
    </div>
  );
}

export function SettingsAPI() {
  const { t } = useTranslation();
  const [showApiKey, setShowApiKey] = useState(false);
  const apiConfigState = useApiConfigState();
  const {
    provider,
    providerUnset,
    customProtocol,
    apiKey,
    baseUrl,
    model,
    customModel,
    useCustomModel,
    contextWindow,
    maxTokens,
    modelInputPlaceholder,
    presets,
    currentPreset,
    modelOptions,
    configSets,
    selectedConfigSetId,
    isSaving,
    isLoadingConfig,
    isRefreshingModels,
    isDiscoveringLocalOllama,
    enableThinking,
    thinkingLevel,
    isOllamaMode,
    requiresApiKey,
    commonProviderSetups,
    pendingConfigSetAction,
    pendingConfigSet,
    isMutatingConfigSet,
    setApiKey,
    setBaseUrl,
    setModel,
    setCustomModel,
    setContextWindow,
    setMaxTokens,
    toggleCustomModel,
    setEnableThinking,
    setThinkingLevel,
    applyCommonProviderSetup,
    changeProvider,
    clearProviderSelection,
    changeProtocol,
    handleSave,
    refreshModelOptions,
    discoverLocalOllama,
    diagnosticResult,
    isDiagnosing,
    handleDiagnose,
    handleDeepDiagnose,
    cancelPendingConfigSetAction,
    saveAndContinuePendingConfigSetAction,
    discardAndContinuePendingConfigSetAction,
    requestCreateBlankConfigSet,
  } = apiConfigState;

  useEffect(() => setShowApiKey(false), [selectedConfigSetId, provider, customProtocol]);

  if (isLoadingConfig) {
    return (
      <div className="flex h-full items-center justify-center py-12">
        <Loader2 className="h-5 w-5 animate-spin text-accent" />
        <span className="ml-2 text-[13px] text-text-secondary">{t('common.loading')}</span>
      </div>
    );
  }

  if (configSets.length === 0) {
    return (
      <div className="ps-api ps-scroll scrollbar-hover h-full overflow-y-auto">
        <section className="ps-card ps-api-empty">
          <div className="ps-api-empty-body">
            <Layers3 className="ps-icon" aria-hidden="true" />
            <h4>{t('api.noConfigSets')}</h4>
            <p>{t('api.noConfigSetsHint')}</p>
            <button
              type="button"
              className="ps-action bg-cta text-cta-foreground"
              disabled={isMutatingConfigSet || isSaving}
              onClick={() => void requestCreateBlankConfigSet()}
            >
              <Plus size={16} />
              {t('api.newSet')}
            </button>
          </div>
        </section>
      </div>
    );
  }

  const isSophronMode = provider === 'sophron';
  const isLmbpMode = provider === 'lmbp';
  const modelCapabilities = isLmbpMode
    ? modelOptions.find((item) => item.id === model)?.capabilities
    : undefined;
  const supportsMaxTokens =
    !modelCapabilities?.includes('params') || modelCapabilities.includes('max_tokens');
  const isCodexMode = provider === 'openai-codex';

  const selectedProviderValue = providerUnset
    ? ''
    : provider === 'custom'
      ? `custom:${customProtocol}`
      : provider;
  const providerSelectOptions: Array<{ value: string; label: string }> = [
    { value: '', label: t('api.providerEmpty') },
    ...VISIBLE_API_PROVIDER_OPTIONS.map((item) => ({
      value: item,
      label:
        item === 'openai-codex'
          ? t('api.codexSubscriptionLabel')
          : item === 'custom:openai'
            ? t('api.openaiCompatibleLabel')
            : item === 'custom:anthropic'
              ? t('api.anthropicCompatibleLabel')
              : presets[item]?.name || item,
    })),
    ...(provider === 'custom' && customProtocol === 'gemini'
      ? [{ value: 'custom:gemini', label: presets.custom?.name || 'Custom' }]
      : []),
  ];
  const canSave =
    !isSaving &&
    !isMutatingConfigSet &&
    !pendingConfigSetAction &&
    !providerUnset &&
    (!requiresApiKey || Boolean(apiKey.trim()));
  const connectionOk = Boolean(diagnosticResult?.overallOk);
  const connectionFailed = Boolean(diagnosticResult && !diagnosticResult.overallOk);

  return (
    <div className="ps-api ps-scroll scrollbar-hover h-full overflow-y-auto">
      <ApiConfigSetManager
        variant="toolbar"
        showPendingBanner={false}
        {...pickApiConfigSetManagerProps(apiConfigState)}
      />
      {pendingConfigSetAction && (
        <PendingConfigSetBanner
          pendingConfigSetAction={pendingConfigSetAction}
          pendingConfigSet={pendingConfigSet}
          isMutatingConfigSet={isMutatingConfigSet}
          isSaving={isSaving}
          onSaveAndContinue={saveAndContinuePendingConfigSetAction}
          onDiscardAndContinue={discardAndContinuePendingConfigSetAction}
          onCancel={cancelPendingConfigSetAction}
        />
      )}

      {/* Rounded config cards on neutral canvas */}
      <div className="ui-form-flush ps-api-cards">
        <section className="ps-card ps-auth">
          <ApiSectionHeader icon={<KeyRound />} title={t('api.serviceAuth')} />

          <ApiFieldRow label={t('api.provider')}>
            <GlassSelect
              value={selectedProviderValue}
              onValueChange={(value) => {
                if (value === '') {
                  clearProviderSelection();
                } else if (value === 'custom:openai') {
                  changeProtocol('openai');
                } else if (value === 'custom:anthropic') {
                  changeProtocol('anthropic');
                } else if (value === 'custom:gemini') {
                  changeProtocol('gemini');
                } else {
                  changeProvider(value as ProviderType);
                }
              }}
              options={providerSelectOptions}
              triggerClassName="w-full justify-between text-[12.5px] text-text-primary focus-visible:ring-0"
              contentClassName="w-[var(--radix-select-trigger-width)]"
            />
          </ApiFieldRow>

          {!providerUnset && provider === 'custom' && customProtocol === 'gemini' && (
            <ApiFieldRow label={t('api.protocol')}>
              <div className="inline-flex w-full gap-1 rounded-full border border-border-muted bg-surface-muted p-1">
                {(['anthropic', 'openai', 'gemini'] as const).map((item) => (
                  <button
                    key={item}
                    type="button"
                    aria-pressed={customProtocol === item}
                    onClick={() => changeProtocol(item)}
                    className={`flex h-7 flex-1 items-center justify-center rounded-full text-[12px] font-medium transition-colors ${
                      customProtocol === item
                        ? 'bg-accent-muted text-accent shadow-soft'
                        : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary'
                    }`}
                  >
                    {item === 'openai' ? 'OpenAI' : item === 'gemini' ? 'Gemini' : 'Anthropic'}
                  </button>
                ))}
              </div>
            </ApiFieldRow>
          )}

          {!providerUnset && !isSophronMode && !isCodexMode && !isLmbpMode && (
            <ApiFieldRow label={t('api.apiKey')} valueClassName="!flex-row items-center gap-2">
              <input
                id="api-key-input"
                type={showApiKey ? 'text' : 'password'}
                value={apiKey}
                onChange={(event) => setApiKey(event.target.value)}
                placeholder={currentPreset?.keyPlaceholder || t('api.enterApiKey')}
                className="min-w-0 flex-1 font-mono text-text-primary placeholder:font-sans placeholder:text-text-muted focus:border-accent focus:outline-none"
                aria-label={t('api.apiKey')}
              />
              <button
                type="button"
                onClick={() => setShowApiKey((visible) => !visible)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary"
                aria-label={showApiKey ? t('api.hideApiKey') : t('api.showApiKey')}
              >
                {showApiKey ? <Eye size={16} /> : <EyeOff size={16} />}
              </button>
            </ApiFieldRow>
          )}

          {!providerUnset && isCodexMode && <CodexAuthCard />}
          {!providerUnset && isLmbpMode && (
            <LmbpPairing
              key={selectedConfigSetId}
              selectedModel={model}
              onModels={apiConfigState.applyLmbpModels}
            />
          )}

          {!providerUnset && (provider === 'custom' || isOllamaMode) && (
            <ApiFieldRow label={t('api.baseUrl')} valueClassName="!flex-row items-center gap-2">
              <input
                id="api-base-url-input"
                type="url"
                value={baseUrl}
                onChange={(event) => setBaseUrl(event.target.value)}
                placeholder={currentPreset?.baseUrl || 'https://api.example.com'}
                className="min-w-0 flex-1 font-mono text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
                aria-label={t('api.baseUrl')}
              />
              {isOllamaMode && (
                <button
                  type="button"
                  onClick={() => void discoverLocalOllama()}
                  disabled={isDiscoveringLocalOllama}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent-muted text-accent transition-colors hover:bg-accent/15 disabled:opacity-45"
                  title={t('api.discoverLocalOllama')}
                >
                  {isDiscoveringLocalOllama ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Plug className="h-3.5 w-3.5" />
                  )}
                </button>
              )}
            </ApiFieldRow>
          )}

          {!providerUnset && provider === 'custom' && (
            <CommonProviderSetupsCard
              flush
              setups={commonProviderSetups}
              onApplySetup={applyCommonProviderSetup}
            />
          )}
        </section>

        <section className="ps-card ps-inference">
          <ApiSectionHeader icon={<SlidersHorizontal />} title={t('api.modelInference')} />

          {providerUnset ? (
            <p className="px-3 py-3 text-[12px] text-text-muted">{t('api.selectProviderFirst')}</p>
          ) : (
            <>
              <ApiFieldRow label={t('api.model')} valueClassName="!flex-row items-center gap-2">
                <div className="ui-flush-split ps-model flex min-w-0 flex-1 items-center">
                  <ApiModelSelectorField
                    flush
                    inputId="api-model-input"
                    useCustomModel={useCustomModel}
                    model={model}
                    customModel={customModel}
                    modelOptions={modelOptions as ModelOptionItem[]}
                    modelInputPlaceholder={modelInputPlaceholder}
                    onModelChange={setModel}
                    onCustomModelChange={setCustomModel}
                  />
                </div>
                {!isSophronMode && !isCodexMode && !isLmbpMode && (
                  <button
                    type="button"
                    onClick={toggleCustomModel}
                    className={`ps-custom inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full px-3 text-[12px] font-medium transition-colors ${
                      useCustomModel
                        ? 'bg-accent-muted text-accent'
                        : 'border border-border bg-surface text-text-secondary hover:bg-surface-hover hover:text-text-primary'
                    }`}
                    title={useCustomModel ? t('api.usePreset') : t('api.customModel')}
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    <span className="ps-custom-label">
                      {useCustomModel ? t('api.usePreset') : t('api.customModel')}
                    </span>
                  </button>
                )}
                {(isOllamaMode || isSophronMode || isCodexMode || isLmbpMode) &&
                  !useCustomModel && (
                    <button
                      type="button"
                      onClick={() => void refreshModelOptions()}
                      disabled={isRefreshingModels}
                      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-50"
                      title={t('api.refreshModels')}
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${isRefreshingModels ? 'animate-spin' : ''}`}
                      />
                    </button>
                  )}
              </ApiFieldRow>

              {/* Context window & max output tokens */}
              <div className="ps-tokens">
                <ApiFieldRow
                  label={t('api.contextWindow')}
                  valueClassName="ps-suffix ps-token-field"
                >
                  <input
                    id="api-context-window-input"
                    type="number"
                    value={contextWindow}
                    onChange={(event) => setContextWindow(event.target.value)}
                    placeholder={t('api.contextWindowPlaceholder')}
                    min={1024}
                    step={1024}
                    className="tabular-nums text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
                  />
                  <span className="ps-token-unit" aria-hidden="true">
                    tokens
                  </span>
                </ApiFieldRow>
                {supportsMaxTokens && (
                  <ApiFieldRow
                    label={t('api.maxOutputTokens')}
                    valueClassName="ps-suffix ps-token-field"
                  >
                    <input
                      id="api-max-tokens-input"
                      type="number"
                      value={maxTokens}
                      onChange={(event) => setMaxTokens(event.target.value)}
                      placeholder={t('api.maxOutputTokensPlaceholder')}
                      min={256}
                      step={256}
                      className="tabular-nums text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
                    />
                    <span className="ps-token-unit" aria-hidden="true">
                      tokens
                    </span>
                  </ApiFieldRow>
                )}
              </div>

              {!isLmbpMode && (
                <ApiFieldRow label={t('api.thinkingLevel')}>
                  <div
                    role="radiogroup"
                    aria-label={t('api.thinkingLevel')}
                    className="grid w-full grid-cols-6 gap-1 rounded-full border border-border-muted bg-surface-muted p-1"
                  >
                    {(['off', 'low', 'medium', 'high', 'xhigh', 'max'] as const).map((level) => {
                      const active =
                        level === 'off'
                          ? !enableThinking
                          : enableThinking && thinkingLevel === level;
                      return (
                        <button
                          key={level}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => {
                            if (level === 'off') {
                              setEnableThinking(false);
                            } else {
                              setEnableThinking(true);
                              setThinkingLevel(level);
                            }
                          }}
                          className={`flex h-7 items-center justify-center whitespace-nowrap rounded-full px-1 text-[12px] font-medium transition-colors ${
                            active
                              ? 'bg-accent-muted text-accent shadow-soft'
                              : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary'
                          }`}
                        >
                          {t(`api.thinkingLevels.${level}`)}
                        </button>
                      );
                    })}
                  </div>
                </ApiFieldRow>
              )}
            </>
          )}
        </section>

        {(diagnosticResult || isDiagnosing) && (
          <section className="ps-card mt-5 overflow-hidden p-4">
            <ApiDiagnosticsPanel
              result={diagnosticResult}
              isRunning={isDiagnosing}
              onRunDiagnostics={handleDiagnose}
              onRunDeepDiagnostics={isOllamaMode || isLmbpMode ? handleDeepDiagnose : undefined}
              disabled={requiresApiKey && !apiKey.trim()}
              showActions={false}
            />
          </section>
        )}
      </div>

      {/* Connection status and actions */}
      <div className="ps-actions">
        <div
          className={`flex min-w-0 flex-1 items-center gap-1.5 text-[12.5px] font-medium ${
            connectionOk ? 'text-success' : connectionFailed ? 'text-error' : 'text-text-secondary'
          }`}
        >
          {connectionOk ? (
            <CheckCircle className="h-3.5 w-3.5 shrink-0" />
          ) : connectionFailed ? (
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <Info className="h-3.5 w-3.5 shrink-0" />
          )}
          <span className="truncate">
            {connectionOk
              ? t('api.connectionSuccess', { ms: diagnosticResult?.totalLatencyMs || 0 })
              : connectionFailed
                ? t('api.connectionFailed')
                : t('api.connectionNotTested')}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => void handleDiagnose()}
            disabled={isDiagnosing || providerUnset || (requiresApiKey && !apiKey.trim())}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full border border-border bg-surface px-4 text-[13px] font-medium text-text-primary shadow-soft transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-45"
          >
            {isDiagnosing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Cable className="h-3.5 w-3.5" />
            )}
            {isDiagnosing ? t('api.diagnostic.running') : t('api.testConnection')}
          </button>

          {(isOllamaMode || isLmbpMode) && (
            <button
              type="button"
              onClick={() => void handleDeepDiagnose()}
              disabled={isDiagnosing || (requiresApiKey && !apiKey.trim())}
              className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full bg-accent-muted px-4 text-[13px] font-medium text-accent transition-colors hover:bg-accent/15 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Cpu className="h-3.5 w-3.5" />
              {t('api.diagnostic.runDeepDiagnostics')}
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={!canSave}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full bg-cta px-5 text-[13px] font-medium text-cta-foreground shadow-soft transition-colors hover:bg-cta-hover disabled:cursor-not-allowed disabled:opacity-45"
          >
            {isSaving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            {isSaving ? t('common.saving') : t('api.saveSettings')}
          </button>
        </div>
      </div>
    </div>
  );
}
