import { AutomationEditor } from '../../../features/automation/ui/AutomationEditor';
import { pillSecondaryClass } from '../../ui/pill-styles';
import { RawTableAutomations, ResultTableAutomations } from '../../data-view/table-automations';
import { Dialog } from '../../ui/dialog';
import { GlassSelect } from '../../GlassSelect';
import { useLayoutEffect, useState, useRef, type RefObject } from 'react';
import type {
  AppConfig,
  Automation,
  AutomationActionDefinitionSummary,
  DataPipeline,
  DataRawTable,
  DataResultTable,
  Project,
} from '../../../types';
import {
  ActionChainSection,
  EditorHeader,
  ExecutionProjectPanel,
  TriggerConditionPanel,
} from './editorPanels';
import { CloudResourceErrorContext, useCloudResourceErrorChannel } from './cloud-resource-selector';
import { automationToDraft } from './model';
import type { AutomationDraft, TranslateFn } from './types';

export interface AutomationDetailViewProps {
  selectedAutomation: Automation | null;
  draft: AutomationDraft;
  projects: Project[];
  actionDefinitions: AutomationActionDefinitionSummary[];
  dataPipelines: DataPipeline[];
  rawTables: DataRawTable[];
  resultTables: DataResultTable[];
  appConfig: AppConfig | null;
  isSaving: boolean;
  isDraftDirty: boolean;
  unsavedParts: string[];
  onDraftChange: (next: AutomationDraft) => void;
  onActionDraftChange: (next: AutomationDraft) => void;
  onEnabledChange: (enabled: boolean) => void;
  onDiscardChanges: () => void;
  onSave: () => void;
  onRun: () => void;
  onBindingsChange: () => void;
  onBack: () => void;
  onGeneratedPipelineSuccess: (workflowDslAvailable: boolean) => void;
  tr: TranslateFn;
}

/**
 * Classic (non-overlay) scrollbars take layout width inside a scroll column, which
 * would inset that column's cards and break the left/right symmetry. Extend the
 * column into the outer padding / centre gap by exactly the scrollbar width so the
 * cards keep the same outer edges whether or not a scrollbar is shown.
 */
function useScrollbarGutterCompensation(ref: RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const apply = () => {
      const wide = window.matchMedia('(min-width: 768px)').matches;
      const gutter = wide ? Math.max(0, el.offsetWidth - el.clientWidth) : 0;
      el.style.marginRight = gutter > 0 ? `-${gutter}px` : '';
    };
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    window.addEventListener('resize', apply);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', apply);
    };
  }, [ref]);
}

type PickerControls = {
  isRunning: boolean;
  picking: boolean;
  setPicking: (picking: boolean) => void;
};

export function AutomationDetailView(
  props: AutomationDetailViewProps & (PickerControls | { picking?: never })
) {
  if (props.picking !== undefined) return <AutomationEditor {...props} />;
  return <InlineAutomationDetail {...props} />;
}

function InlineAutomationDetail({
  selectedAutomation,
  draft,
  projects,
  actionDefinitions,
  dataPipelines,
  rawTables,
  resultTables,
  appConfig,
  isSaving,
  isDraftDirty,
  unsavedParts,
  onDraftChange,
  onActionDraftChange,
  onEnabledChange,
  onDiscardChanges,
  onSave,
  onRun,
  onBindingsChange,
  onBack,
  onGeneratedPipelineSuccess,
  tr,
}: AutomationDetailViewProps) {
  const [tableKey, setTableKey] = useState('');
  const raw = rawTables.find((table) => 'raw/' + table.id === tableKey);
  const result = resultTables.find((table) => 'result/' + table.id === tableKey);
  const closeBindings = () => {
    setTableKey('');
    onBindingsChange();
  };
  const { contextValue, cloudError } = useCloudResourceErrorChannel();
  const leftColumnRef = useRef<HTMLDivElement>(null);
  const rightColumnRef = useRef<HTMLDivElement>(null);
  useScrollbarGutterCompensation(leftColumnRef);
  useScrollbarGutterCompensation(rightColumnRef);
  const savedDraft = selectedAutomation ? automationToDraft(selectedAutomation) : null;
  const triggerDirty =
    !savedDraft ||
    savedDraft.triggerMode !== draft.triggerMode ||
    JSON.stringify(savedDraft.trigger) !== JSON.stringify(draft.trigger);

  return (
    <CloudResourceErrorContext.Provider value={contextValue}>
      <div className="flex h-full min-h-0 flex-col bg-background-secondary text-sm text-text-primary">
        <EditorHeader
          selectedAutomation={selectedAutomation}
          draft={draft}
          isSaving={isSaving}
          isDirty={isDraftDirty}
          cloudError={cloudError}
          onDraftChange={onDraftChange}
          onEnabledChange={onEnabledChange}
          onSave={onSave}
          onRun={onRun}
          onBack={onBack}
          tr={tr}
        />
        {isDraftDirty && selectedAutomation && (
          <div className="mx-4 mt-3 flex flex-shrink-0 items-center justify-between gap-3 rounded-xl border border-warning/25 bg-warning/10 px-4 py-2 text-[12.5px] text-text-primary">
            <span className="flex min-w-0 items-center gap-2">
              <span className="h-1.5 w-1.5 flex-shrink-0 rounded-full bg-warning" />
              <span className="truncate">
                {tr('schedule.unsavedChanges')}
                {unsavedParts.length > 0 && `：${unsavedParts.join('、')}`}
              </span>
            </span>
            <button
              type="button"
              className="flex-shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium text-text-secondary transition-colors hover:bg-surface hover:text-text-primary"
              onClick={onDiscardChanges}
            >
              {tr('schedule.discardChanges')}
            </button>
          </div>
        )}

        <div className="ui-config-flush min-h-0 flex-1 overflow-y-auto md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] md:gap-4 md:overflow-hidden automation-detail-grid">
          <div ref={leftColumnRef} className="min-h-0 md:overflow-y-auto">
            <div className="flex min-w-0 flex-col gap-3">
              {/* Same height as the right column's "执行动作 · N / 添加动作" header so both first cards start on one line. */}
              <div
                className="flex min-h-9 items-center justify-between px-1"
                data-testid="automation-basic-header"
              >
                <h2 className="text-[13px] font-semibold text-text-primary">
                  {tr('schedule.basicConfigTitle')}
                </h2>
              </div>
              <div>
                <ExecutionProjectPanel
                  draft={draft}
                  projects={projects}
                  onDraftChange={onDraftChange}
                  tr={tr}
                />
                <TriggerConditionPanel
                  draft={draft}
                  projects={projects}
                  nextRunAt={selectedAutomation?.nextRunAt ?? null}
                  triggerDirty={triggerDirty}
                  onDraftChange={onDraftChange}
                  tr={tr}
                />
                <div className="flex flex-col gap-2 px-3 py-3 text-sm text-text-secondary">
                  <span>{tr('schedule.triggerPolicy')}</span>
                  {!selectedAutomation || isDraftDirty ? (
                    <span>{tr('schedule.triggerHelp')}</span>
                  ) : (
                    <GlassSelect
                      value={tableKey}
                      ariaLabel={tr('schedule.triggerPolicy')}
                      placeholder={tr('schedule.chooseLinkedTable')}
                      options={[
                        ...rawTables.map((table) => ({
                          value: 'raw/' + table.id,
                          label: tr('data.tabs.rawTables') + ' · ' + table.name,
                        })),
                        ...resultTables.map((table) => ({
                          value: 'result/' + table.id,
                          label: tr('data.tabs.resultTables') + ' · ' + table.name,
                        })),
                      ]}
                      onValueChange={setTableKey}
                    />
                  )}
                  {(raw || result) && (
                    <Dialog
                      open
                      onOpenChange={(open) => {
                        if (!open) closeBindings();
                      }}
                      ariaLabel={tr('schedule.triggerPolicy')}
                      className="w-full max-w-2xl p-6"
                    >
                      {raw && <RawTableAutomations rawTable={raw} onNavigateAway={closeBindings} />}
                      {result && (
                        <ResultTableAutomations
                          resultTable={result}
                          onNavigateAway={closeBindings}
                        />
                      )}
                      <div className="mt-4 flex justify-end">
                        <button className={pillSecondaryClass} onClick={closeBindings}>
                          {tr('common.close')}
                        </button>
                      </div>
                    </Dialog>
                  )}
                </div>
              </div>
            </div>
          </div>
          <ActionChainSection
            scrollRef={rightColumnRef}
            baselineNodes={savedDraft?.actionGraph.nodes}
            workingDirectory={projects.find((project) => project.id === draft.projectId)?.cwd}
            draft={draft}
            actionDefinitions={actionDefinitions}
            dataPipelines={dataPipelines}
            rawTables={rawTables}
            resultTables={resultTables}
            appConfig={appConfig}
            onDraftChange={onActionDraftChange}
            onGeneratedPipelineSuccess={onGeneratedPipelineSuccess}
            tr={tr}
          />
        </div>
      </div>
    </CloudResourceErrorContext.Provider>
  );
}
