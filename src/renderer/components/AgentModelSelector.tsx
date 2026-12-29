import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, ChevronDown, Settings2 } from 'lucide-react';
import { useAppStore } from '../store';
import {
  BUILTIN_LLM_PROVIDER,
  makeBuiltinLlmConfigSetId,
  parseBuiltinLlmConfigSetId,
} from '../../shared/builtin-llm';
import type { ApiConfigSet, AppConfig, ProviderModelInfo } from '../types';
import { getModelDisplayId } from '../../shared/model-display';
import { cn } from './ui';

export interface AgentModelOption {
  id: string;
  name: string;
  model: string;
  serverModel: string;
  creditMultiplier?: number;
  inputCreditMultiplier?: number;
  outputCreditMultiplier?: number;
  isActive: boolean;
  source: 'builtin' | 'custom';
}

function getConfigSetModel(configSet: ApiConfigSet | null | undefined): string {
  return configSet?.profiles?.[configSet.activeProfileKey]?.model?.trim() || '';
}

function findConfigSet(appConfig: AppConfig | null | undefined, id?: string) {
  return appConfig?.configSets?.find((set) => set.id === id);
}

function normalizeBuiltinModels(builtinModels: ProviderModelInfo[] = []): ProviderModelInfo[] {
  const seen = new Set<string>();
  return builtinModels
    .map((model) => ({
      id: model.id.trim(),
      name: model.name?.trim() || model.id.trim(),
      provider: model.provider?.trim(),
      upstreamModel: model.upstreamModel?.trim(),
      creditMultiplier: model.creditMultiplier,
      inputCreditMultiplier: model.inputCreditMultiplier,
      outputCreditMultiplier: model.outputCreditMultiplier,
      creditUnit: model.creditUnit,
    }))
    .filter((model) => {
      if (!model.id || seen.has(model.id)) return false;
      seen.add(model.id);
      return true;
    });
}

function resolveSelectedBuiltinModel(
  appConfig: AppConfig | null | undefined,
  selectedConfigSetId?: string
): string {
  const virtualModel = parseBuiltinLlmConfigSetId(selectedConfigSetId);
  if (virtualModel) return virtualModel;

  const selectedSet = findConfigSet(appConfig, selectedConfigSetId);
  if (selectedSet?.provider === BUILTIN_LLM_PROVIDER) {
    return getConfigSetModel(selectedSet);
  }

  if (!selectedConfigSetId && appConfig?.provider === BUILTIN_LLM_PROVIDER) {
    return appConfig.builtinLlmModel?.trim() || appConfig.model?.trim() || '';
  }

  return '';
}

export function getAgentModelOptions(
  appConfig: AppConfig | null | undefined,
  selectedConfigSetId?: string,
  builtinModels: ProviderModelInfo[] = []
): AgentModelOption[] {
  const selectedId = selectedConfigSetId || appConfig?.activeConfigSetId;
  const selectedBuiltinModel = resolveSelectedBuiltinModel(appConfig, selectedConfigSetId);
  const normalizedBuiltinModels = normalizeBuiltinModels(builtinModels);

  const builtinOptions = normalizedBuiltinModels.map((model) => ({
    id: makeBuiltinLlmConfigSetId(model.id),
    name: model.name,
    model: model.id,
    serverModel: model.upstreamModel || model.id,
    creditMultiplier: model.creditMultiplier,
    inputCreditMultiplier: model.inputCreditMultiplier,
    outputCreditMultiplier: model.outputCreditMultiplier,
    source: 'builtin' as const,
    isActive: selectedBuiltinModel === model.id,
  }));

  const customOptions =
    appConfig?.configSets
      ?.filter((set) => set.provider !== BUILTIN_LLM_PROVIDER)
      ?.map((set) => {
        const model = getConfigSetModel(set);
        return {
          id: set.id,
          name: set.name,
          model,
          serverModel: model,
          creditMultiplier: undefined,
          source: 'custom' as const,
          isActive: !selectedBuiltinModel && set.id === selectedId,
        };
      })
      .filter((option) => option.model) || [];

  return [...builtinOptions, ...customOptions];
}

function resolveAgentModel(
  appConfig: AppConfig | null | undefined,
  selectedConfigSetId?: string
): { id: string; provider?: ApiConfigSet['provider'] } {
  const builtinModel = resolveSelectedBuiltinModel(appConfig, selectedConfigSetId);
  if (builtinModel) return { id: builtinModel, provider: BUILTIN_LLM_PROVIDER };
  const set = findConfigSet(appConfig, selectedConfigSetId);
  const id = getConfigSetModel(set);
  if (set && id) return { id, provider: set.provider };
  return { id: appConfig?.model?.trim() || '', provider: appConfig?.provider };
}

export function getAgentModelId(
  appConfig: AppConfig | null | undefined,
  selectedConfigSetId?: string
): string {
  return resolveAgentModel(appConfig, selectedConfigSetId).id;
}

export function getAgentModelDisplayId(
  appConfig: AppConfig | null | undefined,
  selectedConfigSetId: string | undefined,
  displayIds: Readonly<Record<string, string>>
): string {
  const { id, provider } = resolveAgentModel(appConfig, selectedConfigSetId);
  return getModelDisplayId(id, provider, displayIds);
}

export function getAgentModelLabel(
  appConfig: AppConfig | null | undefined,
  fallback: string,
  selectedConfigSetId?: string
): string {
  const builtinModel = resolveSelectedBuiltinModel(appConfig, selectedConfigSetId);
  if (builtinModel) return builtinModel;
  const selected = findConfigSet(appConfig, selectedConfigSetId || appConfig?.activeConfigSetId);
  return (getConfigSetModel(selected) && selected?.name) || fallback;
}

export function hasSelectableAgentModel(
  appConfig: AppConfig | null | undefined,
  isConfigured: boolean
): boolean {
  if (!isConfigured || !appConfig) return false;
  if (appConfig.model?.trim() || appConfig.provider === BUILTIN_LLM_PROVIDER) {
    return true;
  }
  return getAgentModelOptions(appConfig).length > 0;
}

export function AgentModelSelector({
  open,
  onOpenChange,
  appConfig,
  selectedConfigSetId,
  fallbackLabel,
  disabled = false,
  triggerClassName,
  side = 'top',
  align = 'end',
  onSelect,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  appConfig: AppConfig | null | undefined;
  selectedConfigSetId?: string;
  fallbackLabel: string;
  disabled?: boolean;
  triggerClassName: string;
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  onSelect: (configSetId: string) => void;
}) {
  const { t } = useTranslation();
  const [builtinModels, setBuiltinModels] = useState<ProviderModelInfo[]>([]);
  const options = useMemo(
    () => getAgentModelOptions(appConfig, selectedConfigSetId, builtinModels),
    [appConfig, builtinModels, selectedConfigSetId]
  );
  const builtinOptions = options.filter((option) => option.source === 'builtin');
  const customOptions = options.filter((option) => option.source === 'custom');
  const label = options.find((option) => option.isActive)?.name || fallbackLabel;

  const formatMultiplier = (value: number | undefined) => {
    if (typeof value !== 'number' || !Number.isFinite(value)) return '';
    return Number.isInteger(value)
      ? String(value)
      : value.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  };

  const formatCostMultiplier = (option: AgentModelOption) => {
    if (typeof option.creditMultiplier === 'number' && Number.isFinite(option.creditMultiplier)) {
      return t('chat.modelCreditMultiplierSingle', {
        value: formatMultiplier(option.creditMultiplier),
      });
    }

    const multipliers = [option.inputCreditMultiplier, option.outputCreditMultiplier].filter(
      (value): value is number => typeof value === 'number' && Number.isFinite(value)
    );
    if (multipliers.length === 0) return '';
    return t('chat.modelCreditMultiplierSingle', {
      value: formatMultiplier(Math.max(...multipliers)),
    });
  };

  useEffect(() => {
    if (!open || disabled || !window.electronAPI?.config?.listModels) {
      return;
    }

    let cancelled = false;
    window.electronAPI.config
      .listModels({ provider: BUILTIN_LLM_PROVIDER, apiKey: '' })
      .then((models) => {
        if (!cancelled) {
          setBuiltinModels(models);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setBuiltinModels([]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [disabled, open]);

  const renderOptionGroup = (
    title: string,
    groupOptions: AgentModelOption[],
    withTopDivider: boolean
  ) => {
    if (groupOptions.length === 0) return null;
    return (
      <div className={cn(withTopDivider && 'mt-1 border-t border-border-subtle pt-1')}>
        <div className="px-3 py-1 text-[11px] font-semibold text-text-muted">{title}</div>
        <div className="space-y-0.5">
          {groupOptions.map((option) => {
            const costMultiplier = formatCostMultiplier(option);
            return (
              <DropdownMenu.Item
                key={option.id}
                onSelect={() => onSelect(option.id)}
                className={cn(
                  'flex w-full cursor-pointer select-none items-center gap-2 rounded-xl px-3 py-2 text-left outline-none transition-colors',
                  'data-[highlighted]:bg-surface-hover',
                  option.isActive ? 'bg-accent-muted text-accent' : 'text-text-primary'
                )}
              >
                <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium leading-5">
                  {option.name}
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  {costMultiplier ? (
                    <span className="rounded-full border border-border-muted bg-surface-muted px-2 py-0.5 font-mono text-[10.5px] font-medium leading-none tabular-nums text-text-secondary">
                      {costMultiplier}
                    </span>
                  ) : null}
                  <span className="flex h-4 w-4 items-center justify-center">
                    {option.isActive ? <Check className="h-3.5 w-3.5 text-accent" /> : null}
                  </span>
                </span>
              </DropdownMenu.Item>
            );
          })}
        </div>
      </div>
    );
  };

  if (disabled) {
    return (
      <button type="button" disabled className={cn('group', triggerClassName)} title={label}>
        <span className="truncate">{label}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-60" />
      </button>
    );
  }

  return (
    <DropdownMenu.Root open={open} onOpenChange={onOpenChange}>
      <DropdownMenu.Trigger asChild>
        <button type="button" className={cn('group', triggerClassName)} title={label}>
          <span className="truncate">{label}</span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-65 transition-transform duration-150 group-data-[state=open]:rotate-180" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          side={side}
          align={align}
          sideOffset={6}
          collisionPadding={12}
          className="z-[10000] w-[min(18rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-border bg-surface p-1.5 text-text-primary shadow-elevated"
        >
          <div className="scrollbar-hover max-h-[272px] overflow-y-auto">
            {options.length > 0 ? (
              <>
                {renderOptionGroup(t('chat.modelGroupBuiltin'), builtinOptions, false)}
                {renderOptionGroup(
                  t('chat.modelGroupCustom'),
                  customOptions,
                  builtinOptions.length > 0
                )}
              </>
            ) : (
              <div className="px-3 py-2 text-[12.5px] text-text-muted">{label}</div>
            )}
          </div>
          <div className="mt-1 border-t border-border-subtle pt-1">
            <DropdownMenu.Item
              onSelect={() => {
                const store = useAppStore.getState();
                store.setSettingsTab('api');
                store.setShowSettings(true);
              }}
              className="flex w-full cursor-pointer select-none items-center gap-2 rounded-xl px-3 py-2 text-left text-[12.5px] font-medium text-text-secondary outline-none transition-colors data-[highlighted]:bg-surface-hover data-[highlighted]:text-text-primary"
            >
              <Settings2 className="h-3.5 w-3.5 shrink-0 text-text-secondary" />
              <span className="truncate">{t('chat.manageModels')}</span>
            </DropdownMenu.Item>
          </div>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
