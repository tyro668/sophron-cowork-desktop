import { canRunAutomation } from '../../../features/automation/ui/run-eligibility';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, CircleAlert, PencilLine, Play, Plus, RotateCcw } from 'lucide-react';
import type { Automation, Project } from '../../../types';
import { GlassDateTimePicker } from '../../GlassDateTimePicker';
import { GlassSelect } from '../../GlassSelect';
import { Switch } from '../../ui';
import {
  pillAccentClass,
  pillGhostClass,
  pillPrimaryClass,
  roundIconButtonClass,
} from '../../ui/pill-styles';
import {
  type AutomationDraft,
  type ScheduledAutomationTrigger,
  type TriggerMode,
  getProjectOptionLabel,
} from './types';
import { normalizeDraftTrigger } from './model';
import { FormRow } from './editor-controls';
import {
  MonthlyDayPicker,
  TimesEditor,
  WeekdayPicker,
  flushPickerTriggerClass,
} from './schedule-time-pickers';

const DEFAULT_INTERVAL_END_OFFSET_MS = 24 * 60 * 60 * 1000;

export function EditorHeader({
  selectedAutomation,
  draft,
  isSaving,
  isDirty,
  cloudError,
  onDraftChange,
  onEnabledChange,
  onSave,
  onRun,
  onBack,
  tr,
}: {
  selectedAutomation: Automation | null;
  draft: AutomationDraft;
  isSaving: boolean;
  isDirty: boolean;
  cloudError?: { message: string; onRetry: () => void } | null;
  onDraftChange: (draft: AutomationDraft) => void;
  onEnabledChange: (enabled: boolean) => void;
  onSave: () => void;
  onRun: () => void;
  onBack: () => void;
  tr: (key: string, fallback?: string) => string;
}) {
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [localTitle, setLocalTitle] = useState(draft.name);
  const titleInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isEditingTitle) {
      setLocalTitle(draft.name);
    }
  }, [draft.name, isEditingTitle]);

  useEffect(() => {
    if (!isEditingTitle) return;
    titleInputRef.current?.focus();
    titleInputRef.current?.select();
  }, [isEditingTitle]);

  const commitTitle = () => {
    const nextTitle = localTitle.trim();
    if (nextTitle) {
      onDraftChange({ ...draft, name: nextTitle });
    } else {
      setLocalTitle(draft.name);
    }
    setIsEditingTitle(false);
  };

  return (
    <div className="flex h-12 flex-shrink-0 items-center justify-between gap-3 border-b border-border-subtle bg-surface px-3">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <button
          onClick={onBack}
          data-testid="automation-editor-back"
          className={`${pillGhostClass} h-8 px-3 text-xs`}
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          {tr('schedule.backToListShort')}
        </button>
        <div className="flex min-w-0 items-center gap-1.5">
          {isEditingTitle ? (
            <span className="flex h-8 min-w-0 max-w-[22rem] items-center rounded-xl border border-accent bg-surface px-2.5 shadow-soft ring-2 ring-accent/15">
              <input
                ref={titleInputRef}
                value={localTitle}
                maxLength={80}
                onChange={(event) => setLocalTitle(event.target.value)}
                onBlur={commitTitle}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.currentTarget.blur();
                  }
                  if (event.key === 'Escape') {
                    setLocalTitle(draft.name);
                    setIsEditingTitle(false);
                  }
                }}
                className="min-w-0 flex-1 bg-transparent text-[14px] font-semibold text-text-primary outline-none"
              />
            </span>
          ) : (
            <h1 className="truncate text-[14px] font-semibold text-text-primary">{draft.name}</h1>
          )}
          {!isEditingTitle && (
            <button
              onClick={() => setIsEditingTitle(true)}
              disabled={isSaving}
              className={`${roundIconButtonClass} h-7 w-7`}
              title={tr('common.edit')}
            >
              <PencilLine className="h-3.5 w-3.5" />
              <span className="sr-only">{tr('common.edit')}</span>
            </button>
          )}
        </div>
        {cloudError && (
          <div
            role="alert"
            data-testid="automation-cloud-error-pill"
            className="inline-flex min-w-0 max-w-[360px] items-center gap-1.5 rounded-full border border-error/25 bg-error/10 py-1 pl-2.5 pr-1 text-xs font-medium text-error"
          >
            <CircleAlert className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate" title={cloudError.message}>
              {cloudError.message}
            </span>
            <button
              type="button"
              data-testid="cloud-retry"
              onClick={cloudError.onRetry}
              aria-label={tr('schedule.cloudSync.retry')}
              title={tr('schedule.cloudSync.retry')}
              className="inline-flex h-5 shrink-0 items-center gap-1 rounded-full bg-surface px-2 text-[11px] font-medium text-error shadow-soft transition-colors hover:bg-error hover:text-error-foreground"
            >
              <RotateCcw className="h-3 w-3" />
              <span>{tr('schedule.cloudSync.retry')}</span>
            </button>
          </div>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2" data-testid="automation-editor-actions">
        <div className="flex items-center whitespace-nowrap px-1">
          <HeaderStatusToggle
            enabled={draft.enabled}
            disabled={isSaving}
            onEnabledChange={onEnabledChange}
            tr={tr}
          />
        </div>
        {selectedAutomation && (
          <button
            type="button"
            disabled={isSaving || !canRunAutomation(selectedAutomation)}
            onClick={onRun}
            data-testid="automation-run-now"
            className={`${pillAccentClass} h-8 px-3.5 text-xs`}
          >
            <Play className="h-3.5 w-3.5" />
            {tr('schedule.runNowDetail')}
          </button>
        )}
        <button
          type="button"
          onClick={onSave}
          disabled={isSaving || !isDirty}
          data-testid="automation-save"
          className={`${pillPrimaryClass} h-8 px-4 text-xs`}
        >
          <Check className="h-3.5 w-3.5" />
          {tr('schedule.save')}
        </button>
      </div>
    </div>
  );
}

function HeaderStatusToggle({
  enabled,
  disabled,
  onEnabledChange,
  tr,
}: {
  enabled: boolean;
  disabled?: boolean;
  onEnabledChange: (enabled: boolean) => void;
  tr: (key: string, fallback?: string) => string;
}) {
  const [localEnabled, setLocalEnabled] = useState(enabled);

  useEffect(() => {
    setLocalEnabled(enabled);
  }, [enabled]);

  const handleCheckedChange = useCallback(
    (checked: boolean) => {
      setLocalEnabled(checked);
      onEnabledChange(checked);
    },
    [onEnabledChange]
  );

  return (
    <div className="flex items-center gap-2">
      <Switch
        checked={localEnabled}
        onCheckedChange={handleCheckedChange}
        disabled={disabled}
        aria-label={tr('schedule.taskStatus')}
      />
      <span className="text-[12px] font-medium text-text-secondary">
        {localEnabled ? tr('schedule.headerEnabled') : tr('schedule.headerDisabled')}
      </span>
    </div>
  );
}

export function ExecutionProjectPanel({
  draft,
  projects,
  onDraftChange,
  tr,
}: {
  draft: AutomationDraft;
  projects: Project[];
  onDraftChange: (draft: AutomationDraft) => void;
  tr: (key: string, fallback?: string) => string;
}) {
  const updateProject = (projectId: string) => {
    onDraftChange({
      ...draft,
      projectId,
      trigger:
        draft.trigger.kind === 'file_change'
          ? { ...draft.trigger, projectId: projectId || null }
          : draft.trigger,
    });
  };

  return (
    <section className="ui-group ui-form-flush bg-surface">
      <h2 className="ui-group-title">{tr('schedule.projectPanelTitle')}</h2>
      <FormRow label={tr('schedule.project')}>
        <GlassSelect
          value={draft.projectId}
          options={[
            { value: '', label: tr('schedule.projectPlaceholder') },
            ...projects.map((project) => ({
              value: project.id,
              label: getProjectOptionLabel(project, tr),
            })),
          ]}
          onValueChange={updateProject}
          placeholder={tr('schedule.projectPlaceholder')}
          triggerClassName="w-full justify-between"
          contentClassName="w-[var(--radix-select-trigger-width)]"
        />
      </FormRow>
    </section>
  );
}

export function TriggerConditionPanel({
  draft,
  onDraftChange,
  nextRunAt,
  triggerDirty = false,
  tr,
}: {
  draft: AutomationDraft;
  projects: Project[];
  /** Saved next run time of the automation (null when manual / none scheduled). */
  nextRunAt?: number | null;
  /** The trigger differs from the saved one, so the saved next run is stale. */
  triggerDirty?: boolean;
  onDraftChange: (draft: AutomationDraft) => void;
  tr: (key: string, fallback?: string) => string;
}) {
  const trigger = normalizeDraftTrigger(draft.triggerMode, draft.trigger);
  // Triggering on data changes lives on the tables themselves (关联自动化 →
  // 触发策略); the automation only offers manual and scheduled triggers.
  const triggerMethod = draft.triggerMode === 'manual' ? 'manual' : 'scheduled';
  const setMode = (mode: TriggerMode) => {
    onDraftChange({
      ...draft,
      triggerMode: mode,
      trigger: normalizeDraftTrigger(mode, draft.trigger),
    });
  };

  return (
    <section className="ui-group ui-form-flush bg-surface" data-testid="automation-trigger-group">
      <h2 className="ui-group-title">{tr('schedule.triggerTitle')}</h2>
      <FormRow label={tr('schedule.triggerMethod')}>
        <GlassSelect
          value={triggerMethod}
          ariaLabel={tr('schedule.triggerMethod')}
          options={[
            { value: 'manual', label: tr('schedule.triggerManual') },
            { value: 'scheduled', label: tr('schedule.triggerScheduled') },
          ]}
          onValueChange={(value: string) => {
            if (value === triggerMethod) return;
            setMode(value === 'manual' ? 'manual' : 'daily');
          }}
          triggerClassName="w-full justify-between"
          contentClassName="w-[var(--radix-select-trigger-width)]"
        />
      </FormRow>
      {trigger.kind === 'manual' ? (
        <FormRow label={tr('schedule.noteLabel')}>
          <span className="ui-flush-text">{tr('schedule.manualTriggerHint')}</span>
        </FormRow>
      ) : (
        <>
          {trigger.kind === 'cron' || trigger.kind === 'file_change' ? (
            <FormRow label={tr('schedule.frequency')}>
              <span className="ui-flush-text">
                {trigger.kind === 'cron'
                  ? `Cron: ${trigger.expression} (${trigger.timezone})`
                  : tr('schedule.triggerSummary.fileChange')}
              </span>
            </FormRow>
          ) : (
            <ScheduledConfigCard
              trigger={trigger}
              mode={trigger.kind}
              onModeChange={setMode}
              onChange={(next) =>
                onDraftChange({ ...draft, triggerMode: next.kind, trigger: next })
              }
              tr={tr}
            />
          )}
          <FormRow label={tr('schedule.nextRunLabel')}>
            <span className="ui-flush-text" data-testid="automation-next-run">
              {triggerDirty
                ? tr('schedule.nextRunAfterSave')
                : nextRunAt
                  ? formatNextRun(nextRunAt)
                  : '—'}
            </span>
          </FormRow>
        </>
      )}
    </section>
  );
}

/** 「10-26 周一 09:00」 — month-day, short weekday, time. */
export function formatNextRun(timestamp: number, locale?: string): string {
  const date = new Date(timestamp);
  const pad = (value: number) => String(value).padStart(2, '0');
  const weekday = date.toLocaleDateString(
    locale ?? (typeof navigator !== 'undefined' ? navigator.language : 'zh-CN'),
    { weekday: 'short' }
  );
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${weekday} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// Display order Monday→Sunday; encoding stays 0=Sunday … 6=Saturday.

function ScheduledConfigCard({
  trigger,
  mode,
  onModeChange,
  onChange,
  tr,
}: {
  trigger: ScheduledAutomationTrigger;
  mode: TriggerMode;
  onModeChange: (mode: TriggerMode) => void;
  onChange: (trigger: ScheduledAutomationTrigger) => void;
  tr: (key: string, fallback?: string) => string;
}) {
  return (
    <>
      <>
        <FormRow label={tr('schedule.frequency')}>
          <GlassSelect
            value={mode === 'interval' ? 'interval' : mode === 'once' ? 'once' : 'recurring'}
            ariaLabel={tr('schedule.frequency')}
            options={[
              { value: 'recurring', label: tr('schedule.familyRecurring') },
              { value: 'interval', label: tr('schedule.familyInterval') },
              { value: 'once', label: tr('schedule.modeOnce') },
            ]}
            onValueChange={(family: string) => {
              const current =
                mode === 'interval' ? 'interval' : mode === 'once' ? 'once' : 'recurring';
              if (family === current) return;
              onModeChange(
                family === 'interval' ? 'interval' : family === 'once' ? 'once' : 'daily'
              );
            }}
            triggerClassName="w-full justify-between"
            contentClassName="w-[var(--radix-select-trigger-width)]"
          />
        </FormRow>
        {(mode === 'daily' || mode === 'weekly' || mode === 'monthly') && (
          <FormRow label={tr('schedule.repeat')}>
            <GlassSelect
              value={mode}
              options={[
                { value: 'daily', label: tr('schedule.modeDaily') },
                { value: 'weekly', label: tr('schedule.modeWeekly') },
                { value: 'monthly', label: tr('schedule.modeMonthly') },
              ]}
              onValueChange={(value: string) => onModeChange(value as TriggerMode)}
              triggerClassName="w-full justify-between"
              contentClassName="w-[var(--radix-select-trigger-width)]"
            />
          </FormRow>
        )}
        {trigger.kind === 'once' && (
          <FormRow label={tr('schedule.executionTime')}>
            <div className="flex flex-1 flex-col">
              <GlassDateTimePicker
                value={trigger.runAt}
                triggerClassName={flushPickerTriggerClass}
                onChange={(runAt) => onChange({ ...trigger, runAt })}
              />
              {trigger.runAt < Date.now() && (
                <p className="border-t border-border-subtle px-[10px] py-1.5 text-[11px] font-medium text-warning">
                  {tr('schedule.pastTimeWarning')}
                </p>
              )}
            </div>
          </FormRow>
        )}
        {trigger.kind === 'daily' && (
          <FormRow label={tr('schedule.executionTime')}>
            <TimesEditor
              flush
              times={trigger.times}
              onChange={(times) => onChange({ ...trigger, times })}
              tr={tr}
            />
          </FormRow>
        )}
        {trigger.kind === 'weekly' && (
          <>
            <FormRow label={tr('schedule.weekday')}>
              <WeekdayPicker
                flush
                value={trigger.weekdays}
                onChange={(weekdays) => onChange({ ...trigger, weekdays })}
                tr={tr}
              />
            </FormRow>
            <FormRow label={tr('schedule.executionTime')}>
              <TimesEditor
                flush
                times={trigger.times}
                onChange={(times) => onChange({ ...trigger, times })}
                tr={tr}
              />
            </FormRow>
          </>
        )}
        {trigger.kind === 'monthly' && (
          <>
            <FormRow label={tr('schedule.monthDay')}>
              <MonthlyDayPicker
                daysOfMonth={trigger.daysOfMonth}
                includeLastDay={trigger.includeLastDay}
                onChange={(next) => onChange({ ...trigger, ...next })}
                tr={tr}
              />
            </FormRow>
            <FormRow label={tr('schedule.executionTime')}>
              <TimesEditor
                flush
                times={trigger.times}
                onChange={(times) => onChange({ ...trigger, times })}
                tr={tr}
              />
            </FormRow>
          </>
        )}
        {trigger.kind === 'interval' && (
          <>
            <FormRow label={tr('schedule.intervalLabel')}>
              <div className="grid flex-1 grid-cols-[minmax(0,4fr)_minmax(0,3fr)] gap-2">
                <input
                  type="number"
                  min={1}
                  value={trigger.every}
                  onChange={(event) => {
                    const value = event.target.valueAsNumber;
                    // Match the scheduler's positive, whole-unit normalization.
                    const every = Number.isFinite(value) ? Math.max(1, Math.floor(value)) : 1;
                    onChange({ ...trigger, every });
                  }}
                  aria-label={tr('schedule.every')}
                  className="h-9 w-full rounded-xl border border-border-muted bg-surface px-3 text-[13px] tabular-nums text-text-primary outline-none transition-colors hover:border-border focus:border-accent focus:ring-2 focus:ring-accent/20"
                />
                <GlassSelect
                  value={trigger.unit}
                  options={[
                    { value: 'minute', label: tr('schedule.repeatUnitMinute') },
                    { value: 'hour', label: tr('schedule.repeatUnitHour') },
                    { value: 'day', label: tr('schedule.repeatUnitDay') },
                  ]}
                  onValueChange={(value: string) =>
                    onChange({ ...trigger, unit: value as 'minute' | 'hour' | 'day' })
                  }
                  triggerClassName={`justify-between ${flushPickerTriggerClass}`}
                  contentClassName="w-[var(--radix-select-trigger-width)]"
                />
              </div>
            </FormRow>
            <FormRow label={tr('schedule.startAtLabel')}>
              <GlassDateTimePicker
                value={trigger.startAt}
                triggerClassName={flushPickerTriggerClass}
                onChange={(startAt) =>
                  onChange({
                    ...trigger,
                    startAt,
                    endAt:
                      trigger.endAt != null && trigger.endAt <= startAt
                        ? startAt + DEFAULT_INTERVAL_END_OFFSET_MS
                        : trigger.endAt,
                  })
                }
              />
            </FormRow>
            <FormRow label={tr('schedule.endAtLabelLong')}>
              {trigger.endAt == null ? (
                <button
                  type="button"
                  onClick={() =>
                    onChange({
                      ...trigger,
                      endAt: trigger.startAt + DEFAULT_INTERVAL_END_OFFSET_MS,
                    })
                  }
                  className="ui-accent-cell ui-flush-control !justify-start"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {tr('schedule.setEndAt')}
                </button>
              ) : (
                <GlassDateTimePicker
                  value={trigger.endAt}
                  minValue={trigger.startAt + 1}
                  triggerClassName={flushPickerTriggerClass}
                  onChange={(endAt) => onChange({ ...trigger, endAt })}
                />
              )}
            </FormRow>
          </>
        )}
      </>
    </>
  );
}

export { ActionChainSection } from './action-config-editors';
