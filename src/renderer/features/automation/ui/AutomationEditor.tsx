import { canRunAutomation } from './run-eligibility';
import { useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  Cloud,
  Ellipsis,
  MousePointerClick,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Sparkles,
  Table2,
  Terminal,
  Workflow,
  X,
  Zap,
} from 'lucide-react';
import type { AutomationActionNode } from '../../../../shared/automation/types';
import { Dialog } from '../../../components/ui/dialog';
import { Switch } from '../../../components/ui/switch';
import { GlassSelect } from '../../../components/GlassSelect';
import { GlassDropdownMenu, GlassMenuItem } from '../../../components/GlassDropdownMenu';
import {
  RawTableAutomations,
  ResultTableAutomations,
} from '../../../components/data-view/table-automations';
import type { AutomationDetailViewProps } from '../../../components/settings/schedule/AutomationDetailView';
import {
  AutomationTableProvider,
  LinkedTableSelect,
} from '../../../components/settings/schedule/LinkedTableSelect';
import {
  ExecutionProjectPanel,
  TriggerConditionPanel,
} from '../../../components/settings/schedule/editorPanels';
import {
  ActionConfigEditor,
  getNodeLabel,
  getActionIcon,
  withActionOnFailure,
} from '../../../components/settings/schedule/action-config-editors';
import {
  CloudResourceErrorContext,
  useCloudResourceErrorChannel,
} from '../../../components/settings/schedule/cloud-resource-selector';
import { FormRow } from '../../../components/settings/schedule/editor-controls';
import {
  automationToDraft,
  defaultConfigForAction,
  normalizeDraftTrigger,
  relinkLinearGraph,
} from '../../../components/settings/schedule/model';
import { ACTION_MENU_TYPES } from '../../../components/settings/schedule/types';

type EditorProps = AutomationDetailViewProps & {
  isRunning: boolean;
  picking: boolean;
  setPicking: (picking: boolean) => void;
};

function BasicPanel({
  draft,
  projects,
  selectedAutomation,
  isDraftDirty,
  rawTables,
  resultTables,
  onBindingsChange,
  onDraftChange,
  tr,
}: EditorProps) {
  const [table, setTable] = useState('');
  const raw = rawTables.find((t) => `raw/${t.id}` === table);
  const result = resultTables.find((t) => `result/${t.id}` === table);
  const close = () => {
    setTable('');
    onBindingsChange();
  };
  const manual = draft.triggerMode === 'manual';
  const changeMode = (mode: 'manual' | 'daily') => {
    if ((mode === 'manual') === manual) return;
    onDraftChange({
      ...draft,
      triggerMode: mode,
      trigger: normalizeDraftTrigger(mode, draft.trigger),
    });
  };
  const saved = selectedAutomation && automationToDraft(selectedAutomation);
  const dirty =
    !saved ||
    draft.triggerMode !== saved.triggerMode ||
    JSON.stringify(saved.trigger) !== JSON.stringify(draft.trigger);
  const canBind = !!selectedAutomation && !isDraftDirty;
  return (
    <section className="au-card au-basic">
      <h3 data-testid="automation-basic-header">
        <SlidersHorizontal />
        {tr('schedule.basicConfigTitle')}
      </h3>
      <ExecutionProjectPanel
        draft={draft}
        projects={projects}
        onDraftChange={onDraftChange}
        tr={(key) => tr(key === 'schedule.project' ? 'schedule.projectPanelTitle' : key)}
      />
      <h3>
        <Zap />
        {tr('schedule.triggerTitle')}
      </h3>
      <div className="au-segments" role="group" aria-label={tr('schedule.triggerMethod')}>
        <button aria-pressed={manual} onClick={() => changeMode('manual')}>
          {tr('schedule.triggerManual')}
        </button>
        <button aria-pressed={!manual} onClick={() => changeMode('daily')}>
          {tr('schedule.triggerScheduled')}
        </button>
      </div>
      {manual ? (
        <div className="au-manual">
          <MousePointerClick size={22} />
          {tr('automationUI.manual')}
        </div>
      ) : (
        <TriggerConditionPanel
          draft={draft}
          projects={projects}
          nextRunAt={selectedAutomation?.nextRunAt ?? null}
          triggerDirty={dirty}
          onDraftChange={onDraftChange}
          tr={tr}
        />
      )}
      <div className="au-bind" hidden={!manual && !canBind}>
        <h3>
          <Table2 />
          {tr('schedule.triggerPolicy')}
        </h3>
        <LinkedTableSelect
          value={table}
          disabled={!canBind}
          ariaLabel={tr('schedule.triggerPolicy')}
          placeholder={tr(canBind ? 'schedule.chooseLinkedTable' : 'automationUI.bind')}
          rawTables={rawTables}
          resultTables={resultTables}
          onValueChange={setTable}
        />
      </div>
      <Dialog
        open={!!(raw || result)}
        onOpenChange={(open) => {
          if (!open) close();
        }}
        ariaLabel={tr('schedule.triggerPolicy')}
        className="max-w-2xl"
      >
        {raw && <RawTableAutomations rawTable={raw} onNavigateAway={close} />}
        {result && <ResultTableAutomations resultTable={result} onNavigateAway={close} />}
        <button className="self-end" onClick={close}>
          {tr('common.close')}
        </button>
      </Dialog>
    </section>
  );
}

const choices = {
  'conversation.run': [Sparkles, 'automationUI.conversation', 'automationUI.conversationHint'],
  'data.pipeline.run': [Workflow, 'schedule.dataProcessActionTitle', 'automationUI.processHint'],
  'cloud.sync': [Cloud, 'automationUI.cloud', 'automationUI.cloudHint'],
  'script.run': [Terminal, 'schedule.script.title', 'automationUI.scriptHint'],
} as const;

function ActionsPanel({
  isSaving,
  draft,
  projects,
  actionDefinitions,
  picking,
  setPicking,
  dataPipelines,
  rawTables,
  resultTables,
  appConfig,
  onGeneratedPipelineSuccess,
  onActionDraftChange,
  selectedAutomation,
  tr,
}: EditorProps) {
  const { nodes, edges } = draft.actionGraph;
  const available = ACTION_MENU_TYPES.filter((type) =>
    actionDefinitions.some((def) => def.type === type)
  );
  // Editing a single node must never flatten a saved DAG or drop input/output bindings.
  const linear =
    edges.length === Math.max(0, nodes.length - 1) &&
    edges.every(
      (edge, i) =>
        edge.sourceNodeId === nodes[i].id &&
        edge.targetNodeId === nodes[i + 1].id &&
        edge.inputKey == null &&
        edge.outputKey == null
    );
  const reorder = (next: AutomationActionNode[]) => {
    if (!isSaving && linear)
      onActionDraftChange({
        ...draft,
        actionGraph: relinkLinearGraph({ version: 1, nodes: next, edges: [] }),
      });
  };
  const move = (from: number, to: number) => {
    const next = [...nodes];
    [next[from], next[to]] = [next[to], next[from]];
    reorder(next);
  };
  const update = (node: AutomationActionNode) => {
    // A menu already opened in a portal is outside the disabled fieldset.
    if (isSaving) return;
    onActionDraftChange({
      ...draft,
      actionGraph: { ...draft.actionGraph, nodes: nodes.map((n) => (n.id === node.id ? node : n)) },
    });
  };
  const add = (type: string) => {
    reorder([
      ...nodes,
      {
        id: crypto.randomUUID(),
        type,
        label: '',
        enabled: true,
        config: defaultConfigForAction(type),
      },
    ]);
    setPicking(false);
  };
  const canAdd = !isSaving && linear && available.length > 0;
  return (
    <section className="au-card au-actions">
      <header>
        <h3>
          <Workflow />
          {tr('schedule.actionsTitle')}
        </h3>
        <b className="au-tag">{nodes.length}</b>
        <button
          className="au-btn"
          data-testid="automation-add-action"
          disabled={!canAdd}
          onClick={() => setPicking(true)}
        >
          <Plus />
          {tr('schedule.addAction')}
        </button>
      </header>
      {!nodes.length && (
        <div className="au-first">
          <span className="au-tile">
            <Workflow size={40} />
          </span>
          <h2>{tr('automationUI.first')}</h2>
          <p>{tr('automationUI.firstHint')}</p>
          <button className="au-btn au-primary" disabled={!canAdd} onClick={() => setPicking(true)}>
            <Plus />
            {tr('schedule.addAction')}
          </button>
        </div>
      )}
      {nodes.map((node, index) => {
        const Icon = node.type === 'data.pipeline.run' ? Workflow : getActionIcon(node.type, node);
        const modified =
          selectedAutomation &&
          JSON.stringify(selectedAutomation.actionGraph.nodes.find((n) => n.id === node.id)) !==
            JSON.stringify(node);
        return (
          <article className="au-action" data-kind={node.type} key={node.id}>
            <header>
              <span className="au-tile">
                <Icon size={20} />
              </span>
              <h3>
                {String(index + 1).padStart(2, '0')}
                {'\u2002'}
                {getNodeLabel(node, tr)}
              </h3>
              {modified && <span className="au-tag au-draft">{tr('schedule.actionModified')}</span>}
              {linear && (
                <GlassDropdownMenu
                  trigger={
                    <button className="au-icon" title={tr('data.actions.more')}>
                      <Ellipsis />
                    </button>
                  }
                >
                  <GlassMenuItem disabled={index === 0} onSelect={() => move(index, index - 1)}>
                    {tr('schedule.moveUp')}
                  </GlassMenuItem>
                  <GlassMenuItem
                    disabled={index === nodes.length - 1}
                    onSelect={() => move(index, index + 1)}
                  >
                    {tr('schedule.moveDown')}
                  </GlassMenuItem>
                  <GlassMenuItem
                    danger
                    onSelect={() => reorder(nodes.filter((n) => n.id !== node.id))}
                  >
                    {tr('common.delete')}
                  </GlassMenuItem>
                </GlassDropdownMenu>
              )}
            </header>
            <ActionConfigEditor
              node={node}
              dataPipelines={dataPipelines}
              rawTables={rawTables}
              resultTables={resultTables}
              appConfig={appConfig}
              workingDirectory={projects.find((p) => p.id === draft.projectId)?.cwd}
              onChange={update}
              onGeneratedPipelineSuccess={onGeneratedPipelineSuccess}
              tr={tr}
            />
            <FormRow label={tr('schedule.onFailureLabel')}>
              <GlassSelect
                value={node.failurePolicy?.onFailure === 'continue' ? 'continue' : 'stop'}
                ariaLabel={tr('schedule.onFailureLabel')}
                options={[
                  { value: 'stop', label: tr('schedule.onFailureStop') },
                  { value: 'continue', label: tr('schedule.onFailureContinue') },
                ]}
                onValueChange={(value) =>
                  update(withActionOnFailure(node, value === 'continue' ? 'continue' : 'stop'))
                }
              />
            </FormRow>
          </article>
        );
      })}
      <Dialog
        open={picking && !isSaving}
        onOpenChange={setPicking}
        closeOnOverlayClick
        ariaLabel={tr('automationUI.picker')}
        overlayClassName={`au-overlay ${window.electronAPI?.platform === 'darwin' ? 'au-mac' : ''}`}
        className="au-picker"
      >
        <header>
          <h2>{tr('automationUI.picker')}</h2>
          <button className="au-icon" title={tr('common.close')} onClick={() => setPicking(false)}>
            <X />
          </button>
        </header>
        <div>
          {available.map((type) => {
            const [Icon, title, hint] = choices[type as keyof typeof choices];
            return (
              <button key={type} onClick={() => add(type)}>
                <span className="au-tile">
                  <Icon size={24} />
                </span>
                <span>
                  <strong>{tr(title)}</strong>
                  <small>{tr(hint)}</small>
                </span>
                <ChevronRight size={19} />
              </button>
            );
          })}
        </div>
      </Dialog>
    </section>
  );
}

export function AutomationEditor(props: EditorProps) {
  const {
    draft,
    selectedAutomation,
    isDraftDirty,
    isSaving,
    unsavedParts,
    onEnabledChange,
    onDraftChange,
    onBack,
    onSave,
    onRun,
    onDiscardChanges,
    tr,
  } = props;
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const { contextValue, cloudError } = useCloudResourceErrorChannel();
  const persisted = selectedAutomation && !isDraftDirty;
  return (
    <CloudResourceErrorContext.Provider value={contextValue}>
      <header className="au-editor-toolbar">
        <button
          className="au-icon"
          disabled={isSaving}
          data-testid="automation-editor-back"
          title={tr('schedule.backToList')}
          onClick={onBack}
        >
          <ArrowLeft />
        </button>
        {editing ? (
          <input
            autoFocus
            aria-label={tr('automationUI.name')}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => {
              if (name.trim()) onDraftChange({ ...draft, name: name.trim() });
              setEditing(false);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'Enter') e.currentTarget.blur();
              if (e.key === 'Escape') setEditing(false);
            }}
          />
        ) : (
          <button
            className="au-title"
            title={tr('common.edit')}
            disabled={isSaving}
            onClick={() => {
              setName(draft.name);
              setEditing(true);
            }}
          >
            <h2 className="au-cut">{draft.name}</h2>
            <Pencil size={16} />
          </button>
        )}
        <span className={`au-tag ${persisted ? '' : 'au-draft'}`} title={unsavedParts.join(' · ')}>
          {tr(persisted ? 'automationUI.saved' : 'data.status.draft')}
        </span>
        {isDraftDirty && selectedAutomation && (
          <button
            className="au-icon"
            disabled={isSaving}
            title={tr('schedule.discardChanges')}
            onClick={onDiscardChanges}
          >
            <RotateCcw />
          </button>
        )}
        <label>
          <Switch
            className="au-switch"
            checked={draft.enabled}
            aria-label={tr('schedule.taskStatus')}
            onCheckedChange={onEnabledChange}
            disabled={isSaving}
          />
          {tr(draft.enabled ? 'schedule.headerEnabled' : 'schedule.headerDisabled')}
        </label>
        {selectedAutomation && (
          <button
            className="au-btn"
            disabled={isSaving || props.isRunning || !canRunAutomation(selectedAutomation)}
            data-testid="automation-run-now"
            onClick={onRun}
          >
            <Play />
            {tr('schedule.runNowDetail')}
          </button>
        )}
        <button
          className="au-btn au-primary"
          disabled={isSaving || (!!selectedAutomation && !isDraftDirty)}
          data-testid="automation-save"
          onClick={onSave}
        >
          <Save />
          {tr('schedule.save')}
        </button>
      </header>
      {cloudError && (
        <div className="au-alert" role="alert" data-testid="automation-cloud-error-pill">
          {cloudError.message}
          <button data-testid="cloud-retry" onClick={cloudError.onRetry}>
            {tr('schedule.cloudSync.retry')}
          </button>
        </div>
      )}
      <fieldset className="au-editor m-0 min-w-0 border-0 p-0" disabled={isSaving}>
        <AutomationTableProvider groups={props.tableGroups} rawTables={props.rawTables}>
          <BasicPanel {...props} />
          <ActionsPanel {...props} />
        </AutomationTableProvider>
      </fieldset>
    </CloudResourceErrorContext.Provider>
  );
}
