import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Layers3, MoreVertical, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import type { ApiConfigSet, ProviderPresets } from '../types';
import { useLmbpCatalog } from '../features/config/lmbp-catalog';
import { getModelDisplayId } from '../../shared/model-display';
import { GlassDropdownMenu, GlassMenuItem } from './GlassDropdownMenu';
import { GlassSelect } from './GlassSelect';
import { useConfirmDialog } from './ConfirmDialog';

type PendingConfigSetAction = { type: 'select' | 'switch'; targetSetId: string };

export interface ApiConfigSetManagerProps {
  configSets: ApiConfigSet[];
  activeConfigSetId: string;
  selectedConfigSetId: string;
  currentConfigSet: ApiConfigSet | null;
  pendingConfigSetAction: PendingConfigSetAction | null;
  pendingConfigSet: ApiConfigSet | null;
  hasUnsavedChanges: boolean;
  isMutatingConfigSet: boolean;
  isSaving: boolean;
  presets?: ProviderPresets;
  variant?: 'inline' | 'sidebar' | 'toolbar';
  showPendingBanner?: boolean;
  onSelectSet: (setId: string) => Promise<void> | void;
  onSwitchSet: (setId: string) => Promise<void> | void;
  onRequestCreateBlankSet: () => Promise<void> | void;
  onRenameSet: (id: string, name: string) => Promise<boolean> | Promise<void> | void;
  onDeleteSet: (id: string) => Promise<boolean> | Promise<void> | void;
  onCancelPendingAction: () => void;
  onSaveAndContinuePendingAction: () => Promise<void> | void;
  onDiscardAndContinuePendingAction: () => Promise<void> | void;
}

export interface ApiConfigSetStateLike {
  configSets: ApiConfigSet[];
  activeConfigSetId: string;
  selectedConfigSetId: string;
  currentConfigSet: ApiConfigSet | null;
  pendingConfigSetAction: PendingConfigSetAction | null;
  pendingConfigSet: ApiConfigSet | null;
  hasUnsavedChanges: boolean;
  isMutatingConfigSet: boolean;
  isSaving: boolean;
  presets?: ProviderPresets;
  requestSelectConfigSet: ApiConfigSetManagerProps['onSelectSet'];
  requestConfigSetSwitch: ApiConfigSetManagerProps['onSwitchSet'];
  requestCreateBlankConfigSet: ApiConfigSetManagerProps['onRequestCreateBlankSet'];
  renameConfigSet: ApiConfigSetManagerProps['onRenameSet'];
  deleteConfigSet: ApiConfigSetManagerProps['onDeleteSet'];
  cancelPendingConfigSetAction: ApiConfigSetManagerProps['onCancelPendingAction'];
  saveAndContinuePendingConfigSetAction: ApiConfigSetManagerProps['onSaveAndContinuePendingAction'];
  discardAndContinuePendingConfigSetAction: ApiConfigSetManagerProps['onDiscardAndContinuePendingAction'];
}

/** Map `useApiConfigState` return fields to `ApiConfigSetManagerProps`. */
export function pickApiConfigSetManagerProps(
  state: ApiConfigSetStateLike
): ApiConfigSetManagerProps {
  return {
    configSets: state.configSets,
    activeConfigSetId: state.activeConfigSetId,
    selectedConfigSetId: state.selectedConfigSetId,
    currentConfigSet: state.currentConfigSet,
    pendingConfigSetAction: state.pendingConfigSetAction,
    pendingConfigSet: state.pendingConfigSet,
    hasUnsavedChanges: state.hasUnsavedChanges,
    isMutatingConfigSet: state.isMutatingConfigSet,
    isSaving: state.isSaving,
    presets: state.presets,
    onSelectSet: state.requestSelectConfigSet,
    onSwitchSet: state.requestConfigSetSwitch,
    onRequestCreateBlankSet: state.requestCreateBlankConfigSet,
    onRenameSet: state.renameConfigSet,
    onDeleteSet: state.deleteConfigSet,
    onCancelPendingAction: state.cancelPendingConfigSetAction,
    onSaveAndContinuePendingAction: state.saveAndContinuePendingConfigSetAction,
    onDiscardAndContinuePendingAction: state.discardAndContinuePendingConfigSetAction,
  };
}

export function PendingConfigSetBanner({
  pendingConfigSetAction,
  pendingConfigSet,
  isMutatingConfigSet,
  isSaving,
  onSaveAndContinue,
  onDiscardAndContinue,
  onCancel,
}: {
  pendingConfigSetAction?: PendingConfigSetAction | null;
  pendingConfigSet: ApiConfigSet | null;
  isMutatingConfigSet: boolean;
  isSaving: boolean;
  onSaveAndContinue: () => Promise<void> | void;
  onDiscardAndContinue: () => Promise<void> | void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const isUnsettingDefault =
    pendingConfigSetAction?.type === 'switch' && !pendingConfigSetAction.targetSetId;
  return (
    <div className="mx-5 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-warning/30 bg-warning/10 px-4 py-2.5">
      <p className="min-w-0 flex-1 text-[12.5px] font-medium text-text-primary">
        {isUnsettingDefault
          ? t('api.unsavedUnsetDefaultPrompt')
          : t('api.unsavedSwitchPrompt', { name: pendingConfigSet?.name || '-' })}
      </p>
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={onCancel}
          disabled={isMutatingConfigSet || isSaving}
          className="inline-flex h-8 items-center justify-center rounded-full border border-border bg-surface px-3.5 text-xs font-medium text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary disabled:opacity-50"
        >
          {t('common.cancel')}
        </button>
        <button
          type="button"
          onClick={() => void onDiscardAndContinue()}
          disabled={isMutatingConfigSet || isSaving}
          className="inline-flex h-8 items-center justify-center rounded-full border border-border bg-surface px-3.5 text-xs font-medium text-text-primary transition-colors hover:bg-surface-hover disabled:opacity-50"
        >
          {t('api.discardAndContinue')}
        </button>
        <button
          type="button"
          onClick={() => void onSaveAndContinue()}
          disabled={isMutatingConfigSet || isSaving}
          className="inline-flex h-8 items-center justify-center rounded-full bg-cta px-3.5 text-xs font-medium text-cta-foreground shadow-soft transition-colors hover:bg-cta-hover disabled:opacity-50"
        >
          {t('api.saveAndContinue')}
        </button>
      </div>
    </div>
  );
}

export function ApiConfigSetManager({
  configSets,
  activeConfigSetId,
  selectedConfigSetId,
  currentConfigSet,
  pendingConfigSetAction,
  pendingConfigSet,
  hasUnsavedChanges,
  isMutatingConfigSet,
  isSaving,
  presets,
  variant = 'inline',
  showPendingBanner = true,
  onSelectSet,
  onSwitchSet,
  onRequestCreateBlankSet,
  onRenameSet,
  onDeleteSet,
  onCancelPendingAction,
  onSaveAndContinuePendingAction,
  onDiscardAndContinuePendingAction,
}: ApiConfigSetManagerProps) {
  const { t } = useTranslation();
  const { confirmDelete } = useConfirmDialog();
  const locked = isMutatingConfigSet || isSaving;
  const displayIds = useLmbpCatalog((state) => state.displayIds);
  const [renameTargetId, setRenameTargetId] = useState<string | null>(null);
  const [renameName, setRenameName] = useState('');

  useEffect(() => {
    setRenameTargetId(null);
    setRenameName(currentConfigSet?.name || '');
  }, [selectedConfigSetId, currentConfigSet?.name]);

  const canDeleteSet = (set: ApiConfigSet): boolean =>
    !set.isSystem && set.id !== activeConfigSetId;

  // Avoid repeating the model ID when the scheme is already named after it.
  const getSetSubtitle = (set: ApiConfigSet): string => {
    if (set.provider === '') return '';
    const providerLabel =
      set.provider === 'custom'
        ? set.customProtocol === 'openai'
          ? t('api.openaiCompatibleLabel')
          : set.customProtocol === 'anthropic'
            ? t('api.anthropicCompatibleLabel')
            : presets?.custom?.name || ''
        : presets?.[set.provider]?.name || '';
    const modelName = getModelDisplayId(
      set.profiles?.[set.activeProfileKey]?.model?.trim() || '',
      set.provider,
      displayIds
    );
    const isSameAsName =
      modelName.length > 0 && modelName.toLowerCase() === set.name.trim().toLowerCase();
    if (isSameAsName) return providerLabel;
    if (providerLabel && modelName) return `${providerLabel} · ${modelName}`;
    return modelName || providerLabel || t('api.noModelsAvailable');
  };

  const requestDeleteSet = async (set: ApiConfigSet) => {
    if (!canDeleteSet(set)) return;
    const confirmed = await confirmDelete({
      message: t('api.configSetDeleteConfirm', { name: set.name }),
      confirmLabel: t('api.deleteSet'),
    });
    if (!confirmed) return;
    await onDeleteSet(set.id);
  };

  const beginRename = (set: ApiConfigSet) => {
    setRenameTargetId(set.id);
    setRenameName(set.name);
  };

  const cancelRename = () => {
    setRenameTargetId(null);
    setRenameName('');
  };

  const commitRename = async () => {
    if (!renameTargetId || locked) return;
    const target = configSets.find((set) => set.id === renameTargetId);
    const nextName = renameName.trim();
    if (!target || !nextName || nextName === target.name) {
      cancelRename();
      return;
    }
    const renamed = await onRenameSet(target.id, nextName);
    if (renamed !== false) cancelRename();
  };

  const renderSetActionsMenu = (set: ApiConfigSet, isDefault: boolean, isSelected: boolean) => (
    <GlassDropdownMenu
      align="end"
      trigger={
        <button
          type="button"
          onClick={(event) => event.stopPropagation()}
          disabled={locked}
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary disabled:opacity-50 ${
            variant === 'sidebar'
              ? isSelected
                ? 'opacity-100'
                : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
              : ''
          }`}
          aria-label={t('api.moreActions')}
        >
          <MoreVertical className="h-3.5 w-3.5" />
        </button>
      }
      contentClassName="w-40"
    >
      <GlassMenuItem
        icon={<Star className={`h-3.5 w-3.5${isDefault ? ' fill-current' : ''}`} />}
        disabled={locked}
        onSelect={() => void onSwitchSet(isDefault ? '' : set.id)}
      >
        {isDefault ? t('api.unsetDefaultSet') : t('api.setAsDefaultSet')}
      </GlassMenuItem>
      <GlassMenuItem
        icon={<Pencil className="h-3.5 w-3.5" />}
        disabled={locked}
        onSelect={() => beginRename(set)}
      >
        {t('api.renameSet')}
      </GlassMenuItem>
      <GlassMenuItem
        danger
        icon={<Trash2 className="h-3.5 w-3.5" />}
        disabled={locked || !canDeleteSet(set)}
        onSelect={() => void requestDeleteSet(set)}
      >
        {t('api.deleteSet')}
      </GlassMenuItem>
    </GlassDropdownMenu>
  );

  const renderToolbarMenu = (set: ApiConfigSet, disabled: boolean) => (
    <GlassDropdownMenu
      align="end"
      trigger={
        <button
          type="button"
          onClick={(event) => event.stopPropagation()}
          disabled={disabled || locked}
          className="ps-scheme-more"
          aria-label={t('api.moreActions')}
        >
          <MoreVertical className="h-4 w-4" />
        </button>
      }
      contentClassName="w-40"
    >
      <GlassMenuItem
        danger
        icon={<Trash2 className="h-3.5 w-3.5" />}
        disabled={locked || !canDeleteSet(set)}
        onSelect={() => void requestDeleteSet(set)}
      >
        {t('api.deleteSet')}
      </GlassMenuItem>
    </GlassDropdownMenu>
  );

  if (variant === 'toolbar') {
    const isEditing = Boolean(renameTargetId);
    const currentIsDefault = Boolean(currentConfigSet && currentConfigSet.id === activeConfigSetId);
    return (
      <div className="ps-schemes">
        <div className={`ps-scheme-picker${isEditing ? ' is-editing' : ''}`}>
          <span className="ps-scheme-icon" aria-hidden="true">
            <Layers3 className="h-[15px] w-[15px]" />
          </span>
          {isEditing ? (
            <>
              <input
                autoFocus
                className="ps-scheme-input"
                aria-label={t('api.currentSetName')}
                value={renameName}
                disabled={locked}
                onChange={(event) => setRenameName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing || event.keyCode === 229 || locked) return;
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    void commitRename();
                  }
                  if (event.key === 'Escape') {
                    event.preventDefault();
                    event.stopPropagation();
                    cancelRename();
                  }
                }}
              />
              <button
                type="button"
                className="ps-scheme-confirm"
                onClick={() => void commitRename()}
                disabled={locked}
                title={t('api.confirmRename')}
                aria-label={t('api.confirmRename')}
              >
                <Check size={16} strokeWidth={2.4} />
              </button>
            </>
          ) : (
            <>
              <GlassSelect
                ariaLabel={t('api.configSet')}
                value={selectedConfigSetId}
                disabled={locked || configSets.length === 0}
                placeholder={configSets.length === 0 ? t('api.noConfigSets') : t('api.configSet')}
                onValueChange={(id) => void onSelectSet(id)}
                triggerClassName="ps-scheme-select"
                options={configSets.map((set) => ({
                  value: set.id,
                  label: set.name,
                  badge: set.id === activeConfigSetId ? t('api.defaultSetTag') : undefined,
                  hint: getSetSubtitle(set),
                }))}
              />
              <span className="ps-scheme-sep" aria-hidden="true" />
              <button
                type="button"
                className="ps-scheme-rename"
                onClick={() => currentConfigSet && beginRename(currentConfigSet)}
                disabled={!currentConfigSet || locked}
                title={t('api.renameSet')}
                aria-label={t('api.renameSet')}
              >
                <Pencil size={15} />
              </button>
            </>
          )}
        </div>
        {currentConfigSet && (
          <button
            type="button"
            className={`ps-action ps-scheme-default${currentIsDefault ? ' is-default' : ''}`}
            onClick={() => void onSwitchSet(currentIsDefault ? '' : currentConfigSet.id)}
            disabled={locked || isEditing}
          >
            <Star size={15} className={currentIsDefault ? 'fill-current' : undefined} />
            {currentIsDefault ? t('api.unsetDefaultSet') : t('api.setAsDefaultSet')}
          </button>
        )}
        {currentConfigSet?.provider === 'lmbp' && (
          <span className="text-sm text-text-secondary">{getSetSubtitle(currentConfigSet)}</span>
        )}
        {hasUnsavedChanges && <span className="text-sm text-warning">{t('api.unsavedBadge')}</span>}
        <span className="ps-schemes-spacer" />
        <button
          type="button"
          className="ps-action ps-scheme-new"
          onClick={() => void onRequestCreateBlankSet()}
          disabled={locked || isEditing}
        >
          <Plus size={16} />
          {t('api.newSet')}
        </button>
        {currentConfigSet && renderToolbarMenu(currentConfigSet, isEditing)}
      </div>
    );
  }

  if (variant === 'sidebar') {
    return (
      <aside className="flex w-full shrink-0 flex-col border-b border-border-muted bg-surface md:w-[240px] md:border-b-0 md:border-r lg:w-[256px]">
        <div className="flex h-12 shrink-0 items-center justify-between gap-2 px-3.5">
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <Layers3 className="h-3.5 w-3.5 shrink-0 text-text-secondary" />
            <h2 className="truncate text-[13px] font-semibold text-text-primary">
              {t('api.configSet')}
            </h2>
            <span className="rounded-full bg-surface-muted px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-text-secondary">
              {configSets.length}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void onRequestCreateBlankSet()}
            disabled={locked || Boolean(renameTargetId)}
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full bg-accent-muted px-2.5 text-[12px] font-medium text-accent transition-colors hover:bg-accent/15 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Plus className="h-3.5 w-3.5" />
            {t('api.newSet')}
          </button>
        </div>

        <div className="scrollbar-hover max-h-48 flex-1 space-y-1 overflow-y-auto px-2.5 pb-3 md:max-h-none">
          {configSets.map((set) => {
            const isSelected = set.id === selectedConfigSetId;
            const isDefault = set.id === activeConfigSetId;
            const isRenaming = renameTargetId === set.id;
            const subtitle = getSetSubtitle(set);
            return (
              <div
                key={set.id}
                className={`group flex min-w-0 items-center gap-1 rounded-xl px-1 transition-colors ${
                  isSelected
                    ? 'bg-accent-muted text-accent'
                    : 'text-text-primary hover:bg-surface-hover'
                }`}
              >
                {isRenaming ? (
                  <input
                    value={renameName}
                    disabled={locked}
                    onChange={(event) => setRenameName(event.target.value)}
                    onBlur={() => void commitRename()}
                    onKeyDown={(event) => {
                      if (event.nativeEvent.isComposing || event.keyCode === 229 || locked) return;
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        void commitRename();
                      }
                      if (event.key === 'Escape') {
                        event.preventDefault();
                        cancelRename();
                      }
                    }}
                    autoFocus
                    className="my-1 min-h-[34px] min-w-0 flex-1 rounded-lg border border-accent bg-surface px-2.5 text-[12.5px] text-text-primary outline-none ring-2 ring-accent/20"
                    aria-label={t('api.currentSetName')}
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => void onSelectSet(set.id)}
                    disabled={locked}
                    aria-pressed={isSelected}
                    className="flex min-w-0 flex-1 flex-col gap-0.5 px-2.5 py-2 text-left disabled:cursor-not-allowed disabled:opacity-55"
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span
                        className={`truncate text-[13px] leading-4 ${
                          isSelected ? 'font-semibold text-accent' : 'font-medium text-text-primary'
                        }`}
                      >
                        {set.name}
                      </span>
                      {isDefault && (
                        <span className="shrink-0 rounded-full bg-accent/15 px-1.5 py-0.5 text-[10px] font-medium leading-none text-accent">
                          {t('api.defaultSetTag')}
                        </span>
                      )}
                    </div>
                    {subtitle && (
                      <span className="truncate text-[11.5px] leading-4 text-text-secondary">
                        {subtitle}
                      </span>
                    )}
                  </button>
                )}

                {!isRenaming && renderSetActionsMenu(set, isDefault, isSelected)}
              </div>
            );
          })}
        </div>

        {showPendingBanner && pendingConfigSetAction && (
          <div className="border-t border-border-subtle">
            <PendingConfigSetBanner
              pendingConfigSetAction={pendingConfigSetAction}
              pendingConfigSet={pendingConfigSet}
              isMutatingConfigSet={locked}
              isSaving={isSaving}
              onSaveAndContinue={onSaveAndContinuePendingAction}
              onDiscardAndContinue={onDiscardAndContinuePendingAction}
              onCancel={onCancelPendingAction}
            />
          </div>
        )}
      </aside>
    );
  }

  return (
    <section className="ui-group bg-surface">
      <div className="ui-group-title justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Layers3 className="h-3.5 w-3.5 text-text-muted" />
          <h2>{t('api.configSet')}</h2>
          {hasUnsavedChanges && (
            <span className="rounded bg-warning/15 px-1.5 py-0.5 text-[10.5px] font-medium text-warning">
              {t('api.unsavedBadge')}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => void onRequestCreateBlankSet()}
          disabled={locked || Boolean(renameTargetId)}
          className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11.5px] font-medium text-accent transition-colors hover:bg-accent-muted/75 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Plus className="h-3.5 w-3.5" />
          {t('api.newSet')}
        </button>
      </div>

      <div className="space-y-1 px-2.5 pb-2.5">
        {configSets.map((set) => {
          const isSelected = set.id === selectedConfigSetId;
          const isDefault = set.id === activeConfigSetId;
          const isRenaming = renameTargetId === set.id;
          const subtitle = getSetSubtitle(set);
          return (
            <div
              key={set.id}
              className={`group flex h-9 min-w-0 items-center rounded-xl pr-1.5 transition-colors ${
                isSelected ? 'bg-accent-muted text-accent' : 'hover:bg-surface-hover'
              }`}
            >
              {isRenaming ? (
                <input
                  value={renameName}
                  disabled={locked}
                  onChange={(event) => setRenameName(event.target.value)}
                  onBlur={() => void commitRename()}
                  onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing || event.keyCode === 229 || locked) return;
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      void commitRename();
                    }
                    if (event.key === 'Escape') {
                      event.preventDefault();
                      cancelRename();
                    }
                  }}
                  autoFocus
                  className="mx-2 min-w-0 flex-1 rounded-md border border-accent bg-surface px-2 py-1 text-[12.5px] text-text-primary outline-none ring-2 ring-accent/15"
                  aria-label={t('api.currentSetName')}
                />
              ) : (
                <button
                  type="button"
                  onClick={() => void onSelectSet(set.id)}
                  disabled={locked}
                  aria-pressed={isSelected}
                  className="flex min-w-0 flex-1 items-center gap-2 self-stretch px-3 text-left disabled:cursor-not-allowed disabled:opacity-55"
                >
                  <span className="truncate text-[13px] font-medium text-text-primary">
                    {set.name}
                  </span>
                  {isDefault && (
                    <span className="shrink-0 rounded bg-accent/15 px-1.5 py-0.5 text-[10px] font-medium leading-none text-accent">
                      {t('api.defaultSetTag')}
                    </span>
                  )}
                  {isSelected && !isDefault && (
                    <Check className="h-3.5 w-3.5 shrink-0 text-accent" />
                  )}
                  {subtitle && (
                    <span className="min-w-0 truncate text-[12px] text-text-muted">{subtitle}</span>
                  )}
                </button>
              )}

              {!isRenaming && renderSetActionsMenu(set, isDefault, isSelected)}
            </div>
          );
        })}
      </div>

      {showPendingBanner && pendingConfigSetAction && (
        <div className="border-t border-border-subtle">
          <PendingConfigSetBanner
            pendingConfigSet={pendingConfigSet}
            isMutatingConfigSet={locked}
            isSaving={isSaving}
            onSaveAndContinue={onSaveAndContinuePendingAction}
            onDiscardAndContinue={onDiscardAndContinuePendingAction}
            onCancel={onCancelPendingAction}
          />
        </div>
      )}
    </section>
  );
}
