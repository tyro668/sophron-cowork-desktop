import { useRestartBlocker } from '../../utils/leave-guard';
import { useWorkspaceTitle } from '../../hooks/use-workspace-title';
import { formatIpcError } from '../../utils/ipc-error';
import { loadDataPipelineResources } from '../../features/data/api/data-pipeline-resources';
import { automationClient } from '../../features/automation/api/automation-client';
import {
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { useConfirmDialog } from '../ConfirmDialog';
import { showToast } from '../../utils/toast';
import type {
  Automation,
  AutomationActionDefinitionSummary,
  AutomationCreateInput,
  AutomationGroup,
  DataDashboard,
} from '../../types';
import type { AssignGroupTarget, DataListGroup } from '../data-view/group-ui';
import { useAppStore } from '../../store';
import type { DataResourceTarget } from '../../../shared/data-resource-link';
import {
  type AutomationDraft,
  type AutomationRunLogEntry,
  type Banner,
  type ListTab,
  isElectron,
} from './schedule/types';
import {
  automationToDraft,
  createCloudTableAutomationDraft,
  createEmptyDraft,
  draftToPayload,
  draftToUpdate,
  parsePendingCloudAutomationTemplate,
} from './schedule/model';
import { AutomationDetailView } from './schedule/AutomationDetailView';
import { AutomationLogs as AutomationRunLogPanel } from '../../features/automation/ui/AutomationLogs';
import { defaultRunFilters, loadRunWindow, type RunFilters } from './schedule/run-log-window';
import '../../features/automation/ui/automation.css';
import { AutomationListPanel } from './schedule/listPanels';
import {
  buildTableNavigationDraft,
  computeUnsavedDraftParts,
  prependMissingCloudInputNode,
  validateAutomationDraft,
} from './schedule/draft-navigation';

export function SettingsSchedule({ isActive }: { isActive: boolean }) {
  const { t, i18n } = useTranslation();
  const { confirm, confirmDelete } = useConfirmDialog();
  const outputNavigation = useAppStore((state) => state.pendingTableAutomationNavigation);
  const clearOutputNavigation = useAppStore((state) => state.clearTableAutomationNavigation);
  const projects = useAppStore((state) => state.projects);
  const navigateToDataElement = useAppStore((state) => state.navigateToDataElement);
  const appConfig = useAppStore((state) => state.appConfig);
  const pendingCloudAutomationTemplateNavigation = useAppStore(
    (state) => state.pendingCloudAutomationTemplateNavigation
  );
  const clearCloudAutomationTemplateNavigation = useAppStore(
    (state) => state.clearCloudAutomationTemplateNavigation
  );
  const tr = useCallback(
    (key: string, fallback?: string) =>
      fallback !== undefined ? t(key, { defaultValue: fallback }) : t(key),
    [t]
  );
  const [automations, setAutomations] = useState<Automation[]>([]);
  const [automationGroups, setAutomationGroups] = useState<AutomationGroup[]>([]);
  const [actionDefinitions, setActionDefinitions] = useState<AutomationActionDefinitionSummary[]>(
    []
  );
  const [dataDashboard, setDataDashboard] = useState<DataDashboard | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'list' | 'detail'>('list');
  const [tableReturnTarget, setTableReturnTarget] = useState<DataResourceTarget | null>(null);
  const [activeListTab, setActiveListTab] = useState<ListTab>('automations');
  const [runFilters, setRunFilters] = useState(defaultRunFilters);
  const [runPage, setRunPage] = useState(1);
  const [moreRuns, setMoreRuns] = useState(false);
  const [runsFailed, setRunsFailed] = useState(false);
  const [automationRunLogs, setAutomationRunLogs] = useState<AutomationRunLogEntry[]>([]);
  const [picking, setPicking] = useState(false);
  const [draft, setDraft] = useState<AutomationDraft>(() =>
    createEmptyDraft(tr('schedule.newAutomation'))
  );
  const [search, setSearch] = useState('');
  const [isLoading, setIsLoading] = useState(isElectron);
  const [hasAllTasks, setHasAllTasks] = useState(false);
  const [isRunsLoading, setIsRunsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [banner, setBanner] = useState<Banner | null>(null);
  const automationsRef = useRef<Automation[]>([]);
  const isMountedRef = useRef(true);
  const searchRef = useRef(search);
  const loadRequestSeq = useRef(0);
  const loadRunsRequestSeq = useRef(0);
  const selectedIdRef = useRef<string | null>(selectedId);
  const skipNextAutoSelectRef = useRef(false);
  const skipSearchLoadRef = useRef(true);
  const suppressSelectedAutomationSyncRef = useRef(false);
  const consumedCloudTemplateNonceRef = useRef<number | null>(null);
  const transientBannerTimerRef = useRef<number | null>(null);
  const updateDraftEnabled = useCallback((enabled: boolean) => {
    startTransition(() => {
      setDraft((current) => ({ ...current, enabled }));
    });
  }, []);

  // A filtered or paginated list may not contain the record being edited.
  const [detail, setDetail] = useState<Automation | null>(null);
  const [focusRun, setFocusRun] = useState<
    (AutomationRunLogEntry & { automation: Automation }) | null
  >(null);
  const listedAutomation = automations.find((row) => row.id === selectedId) ?? null;
  const selectedAutomation =
    viewMode === 'detail' && detail?.id === selectedId ? detail : listedAutomation;
  // Poll the run lock independently of the saved baseline used to compare drafts.
  const liveAutomation = listedAutomation ?? selectedAutomation;
  // Keep the saved draft baseline, but do not hold on to a stale run lock after polling.
  const editorAutomation = useMemo(
    () =>
      selectedAutomation && liveAutomation
        ? {
            ...selectedAutomation,
            status: liveAutomation.status,
            lockedRunId: liveAutomation.lockedRunId,
          }
        : selectedAutomation,
    [selectedAutomation, liveAutomation]
  );
  const isRunning = liveAutomation?.status === 'running' || !!liveAutomation?.lockedRunId;
  // Save affordance is driven by whether the draft actually differs from what
  // would be persisted — compare normalized payloads, same as save().
  const draftSignature = useMemo(
    () => (viewMode === 'detail' ? JSON.stringify(draftToPayload(draft, appConfig)) : null),
    [viewMode, draft, appConfig]
  );
  const baselineSignature = useMemo(() => {
    if (viewMode !== 'detail') return null;
    if (selectedId && selectedAutomation) {
      return JSON.stringify(draftToPayload(automationToDraft(selectedAutomation), appConfig));
    }
    if (!selectedId) {
      return JSON.stringify(
        draftToPayload(createEmptyDraft(tr('schedule.newAutomation')), appConfig)
      );
    }
    return null;
  }, [viewMode, selectedId, selectedAutomation, appConfig, tr]);
  const isDraftDirty = draftSignature !== null && draftSignature !== baselineSignature;
  useRestartBlocker(isSaving || (viewMode === 'detail' && isDraftDirty));
  const confirmDiscard = () =>
    confirm({
      title: tr('schedule.unsavedChanges'),
      message: tr('schedule.discardOnLeave'),
      confirmLabel: tr('schedule.discardChanges'),
    });
  // A failed-run toast can outlive the editor that submitted it.
  const leaveGuard = useRef<() => Promise<boolean> | boolean>(() => false);
  useLayoutEffect(() => {
    leaveGuard.current = () => !isSaving && (!isDraftDirty || confirmDiscard());
  });
  const unsavedParts = useMemo(
    () => (isDraftDirty ? computeUnsavedDraftParts(selectedAutomation, draft, appConfig, tr) : []),
    [isDraftDirty, selectedAutomation, draft, appConfig, tr]
  );
  const dataPipelines = dataDashboard?.pipelines ?? [];
  const rawTables = dataDashboard?.rawTables ?? [];
  const resultTables = dataDashboard?.resultTables ?? [];

  const hasRunningAutomation = useMemo(
    () =>
      automations.some((automation) => automation.status === 'running' || !!automation.lockedRunId),
    [automations]
  );

  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  useEffect(() => {
    automationsRef.current = automations;
  }, [automations]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      loadRequestSeq.current += 1;
      loadRunsRequestSeq.current += 1;
      if (transientBannerTimerRef.current !== null) {
        window.clearTimeout(transientBannerTimerRef.current);
        transientBannerTimerRef.current = null;
      }
    };
  }, []);

  const showTransientBanner = useCallback((nextBanner: Banner, durationMs = 2400) => {
    if (transientBannerTimerRef.current !== null) {
      window.clearTimeout(transientBannerTimerRef.current);
    }
    setBanner(nextBanner);
    transientBannerTimerRef.current = window.setTimeout(() => {
      transientBannerTimerRef.current = null;
      setBanner((current) => (current === nextBanner ? null : current));
    }, durationMs);
  }, []);

  useEffect(() => {
    if (banner) {
      showToast(banner.tone, banner.text);
      setBanner(null);
    }
  }, [banner]);

  const load = useCallback(
    async ({ silent = false }: { silent?: boolean } = {}) => {
      if (!isElectron) return;
      const query = searchRef.current;
      const requestId = ++loadRequestSeq.current;
      if (!silent) {
        setIsLoading(true);
        setBanner(null);
      }
      try {
        const [{ automations: automationRows }, groups, actions, dashboard] = await Promise.all([
          automationClient.list({ query }),
          automationClient.groups.list(),
          automationClient.listActionDefinitions(),
          loadDataPipelineResources(),
        ]);
        if (!isMountedRef.current || requestId !== loadRequestSeq.current) return;
        setAutomationGroups(groups);
        setActionDefinitions(actions);
        setDataDashboard(dashboard);
        if (query !== searchRef.current) return;
        automationsRef.current = automationRows;
        setAutomations(automationRows);
        setHasAllTasks(!query);
        if (
          !skipNextAutoSelectRef.current &&
          !suppressSelectedAutomationSyncRef.current &&
          !selectedIdRef.current &&
          automationRows[0]
        ) {
          setSelectedId(automationRows[0].id);
          setDraft(automationToDraft(automationRows[0]));
        }
        skipNextAutoSelectRef.current = false;
      } catch (error) {
        if (!isMountedRef.current || requestId !== loadRequestSeq.current) return;
        if (!silent) {
          setHasAllTasks(false);
          setBanner({
            tone: 'error',
            text: formatIpcError(error, tr('schedule.loadFailed')),
          });
        }
      } finally {
        if (isMountedRef.current && requestId === loadRequestSeq.current) {
          setIsLoading(false);
        }
      }
    },
    [tr]
  );

  const loadAutomations = useCallback(
    async ({ silent = false }: { silent?: boolean } = {}) => {
      if (!isElectron) return;
      if (!silent) {
        setIsLoading(true);
      }
      try {
        const { automations: automationRows } = await automationClient.list({
          query: search,
        });
        if (!isMountedRef.current || search !== searchRef.current) return;
        automationsRef.current = automationRows;
        setAutomations(automationRows);
        setHasAllTasks(!search);
      } catch (error) {
        if (!isMountedRef.current) return;
        if (!silent) {
          setBanner({
            tone: 'error',
            text: formatIpcError(error, tr('schedule.loadFailed')),
          });
        }
      } finally {
        if (!silent && isMountedRef.current) {
          setIsLoading(false);
        }
      }
    },
    [search, tr]
  );

  useEffect(() => {
    if (skipSearchLoadRef.current) {
      skipSearchLoadRef.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      void loadAutomations({ silent: true });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [loadAutomations, search]);

  const changeRunFilters = (filters: RunFilters) => {
    // Invalidate even during debounce, including an A → B → A switch.
    ++loadRunsRequestSeq.current;
    setAutomationRunLogs([]);
    setIsRunsLoading(true);
    setRunsFailed(false);
    setMoreRuns(false);
    setRunPage(1);
    setRunFilters({ ...filters });
  };

  const applyCloudAutomationTemplate = useCallback(
    (rawTemplate: string, nonce?: number) => {
      if (nonce !== undefined) {
        if (consumedCloudTemplateNonceRef.current === nonce) return;
        consumedCloudTemplateNonceRef.current = nonce;
      }
      const template = parsePendingCloudAutomationTemplate(rawTemplate);
      if (nonce !== undefined) {
        clearCloudAutomationTemplateNavigation(nonce);
      }
      if (!template) return;
      skipNextAutoSelectRef.current = true;
      suppressSelectedAutomationSyncRef.current = true;
      setSelectedId(null);
      setPicking(false);
      setTableReturnTarget(null);
      setDraft(createCloudTableAutomationDraft(template, tr));
      setViewMode('detail');
      setActiveListTab('automations');
      setBanner({
        tone: 'success',
        text: tr('schedule.cloudTemplateLoaded'),
      });
    },
    [clearCloudAutomationTemplateNavigation, tr]
  );

  useLayoutEffect(() => {
    if (!pendingCloudAutomationTemplateNavigation) return;
    const { rawTemplate, nonce } = pendingCloudAutomationTemplateNavigation;
    applyCloudAutomationTemplate(rawTemplate, nonce);
  }, [applyCloudAutomationTemplate, pendingCloudAutomationTemplateNavigation]);

  useEffect(() => {
    if (!isActive) return;
    void load();
  }, [isActive, load]);

  useEffect(() => {
    if (!isElectron || !isActive || activeListTab !== 'runs' || search || isLoading) return;

    const requestId = ++loadRunsRequestSeq.current;
    const current = () => isMountedRef.current && requestId === loadRunsRequestSeq.current;
    setIsRunsLoading(true);
    setRunsFailed(false);
    const read = async () => {
      try {
        // A search on the configuration tab may have left a partial task list.
        // Never present that subset as a complete log result while it resets.
        const tasks = hasAllTasks
          ? automations
          : (await automationClient.list({ query: '' })).automations;
        if (!current()) return;
        const scope =
          focusRun && !tasks.some((task) => task.id === focusRun.automation.id)
            ? [...tasks, focusRun.automation]
            : tasks;
        const result = await loadRunWindow(
          scope,
          runFilters,
          runPage,
          tr,
          current,
          i18n.language.startsWith('zh') ? 'zh' : 'en'
        );
        if (!current()) return;
        setAutomationRunLogs(result.entries);
        setMoreRuns(result.hasMore);
      } catch (error) {
        if (!current()) return;
        // A partial scan is not proof of an empty history. Cancel remaining workers.
        ++loadRunsRequestSeq.current;
        setRunsFailed(true);
        setBanner({ tone: 'error', text: formatIpcError(error, tr('schedule.runsLoadFailed')) });
      }
      setIsRunsLoading(false);
    };
    const timer = runFilters.query.trim() ? window.setTimeout(() => void read(), 150) : null;
    if (timer === null) void read();
    return () => {
      ++loadRunsRequestSeq.current;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [
    i18n.language,
    activeListTab,
    isActive,
    automations,
    search,
    isLoading,
    hasAllTasks,
    focusRun,
    runFilters,
    runPage,
    tr,
  ]);

  useEffect(() => {
    // Silent polling must not continually cancel a long history search.
    if (!isActive || !hasRunningAutomation || (activeListTab === 'runs' && isRunsLoading)) return;
    if (isDraftDirty && !isRunning) return;
    const timer = window.setInterval(() => {
      void load({ silent: true });
    }, 2000);
    return () => window.clearInterval(timer);
  }, [hasRunningAutomation, isActive, isDraftDirty, isRunning, load, activeListTab, isRunsLoading]);

  // Short jobs can start and finish between renders without ever appearing as
  // running. Refresh the visible list just after the next scheduled firing.
  useEffect(() => {
    if (!isActive || viewMode !== 'list' || hasRunningAutomation) return;
    const next = Math.min(
      ...automations.flatMap((row) =>
        row.enabled && row.status !== 'paused' && row.nextRunAt != null ? [row.nextRunAt] : []
      )
    );
    if (!Number.isFinite(next)) return;
    const timer = window.setTimeout(
      () => {
        void loadAutomations({ silent: true });
      },
      Math.min(2_147_483_647, Math.max(2000, next - Date.now() + 1000))
    );
    return () => window.clearTimeout(timer);
  }, [
    automations,
    hasRunningAutomation,
    isActive,
    loadAutomations,
    viewMode,
    activeListTab,
    isRunsLoading,
  ]);

  useEffect(() => {
    if (!selectedAutomation) return;
    if (suppressSelectedAutomationSyncRef.current) return;
    setDraft(automationToDraft(selectedAutomation));
  }, [selectedAutomation]);

  useEffect(() => {
    if (!outputNavigation) return;
    clearOutputNavigation();
    setPicking(false);
    skipNextAutoSelectRef.current = true;
    suppressSelectedAutomationSyncRef.current = true;
    setTableReturnTarget(outputNavigation.returnTarget ?? null);
    setViewMode('detail');
    setActiveListTab('automations');
    setBanner(null);
    if (outputNavigation.automationId) {
      const id = outputNavigation.automationId;
      setSelectedId(id);
      void automationClient
        .get(id)
        .then((automation) => {
          if (!automation) throw new Error(tr('schedule.taskMissing'));
          setDetail(automation);
          setDraft(prependMissingCloudInputNode(automationToDraft(automation), outputNavigation));
        })
        .catch((error) => setBanner({ tone: 'error', text: String(error) }));
      return;
    }
    const nextDraft = buildTableNavigationDraft(outputNavigation, tr);
    if (nextDraft) {
      setSelectedId(null);
      setDraft(nextDraft);
    }
  }, [outputNavigation, clearOutputNavigation, tr]);

  const createNew = () => {
    setPicking(false);
    suppressSelectedAutomationSyncRef.current = true;
    skipNextAutoSelectRef.current = true;
    setDetail(null);
    setSelectedId(null);
    setDraft(createEmptyDraft(tr('schedule.newAutomation')));
    setViewMode('detail');
    setBanner(null);
  };

  const openSelectedDetail = (selectedAutomation: Automation) => {
    setPicking(false);
    setSelectedId(selectedAutomation.id);
    suppressSelectedAutomationSyncRef.current = false;
    setDetail(selectedAutomation);
    setDraft(automationToDraft(selectedAutomation));
    setViewMode('detail');
    setBanner(null);
  };

  const save = async () => {
    const validationError = validateAutomationDraft(draft, tr);
    if (validationError) {
      setBanner({ tone: 'error', text: validationError });
      return;
    }
    setIsSaving(true);
    setBanner(null);
    try {
      if (selectedId && !selectedAutomation) throw new Error(tr('schedule.taskMissing'));
      const payload = selectedAutomation
        ? draftToUpdate(draft, selectedAutomation, appConfig)
        : draftToPayload(draft, appConfig);
      let saved = selectedId
        ? await automationClient.update(selectedId, payload)
        : await automationClient.create(payload as AutomationCreateInput);
      if (saved?.status === 'paused' && payload.enabled) {
        saved = await automationClient.resume(saved.id);
      }
      if (!saved) {
        throw new Error(tr('schedule.taskMissing'));
      }
      selectedIdRef.current = saved.id;
      setSelectedId(saved.id);
      setDetail(saved);
      setDraft(automationToDraft(saved));
      await load({ silent: true });
      suppressSelectedAutomationSyncRef.current = false;
      setViewMode('detail');
    } catch (error) {
      setBanner({
        tone: 'error',
        text: formatIpcError(error, tr('schedule.saveFailed')),
      });
    } finally {
      setIsSaving(false);
    }
  };

  const toggleEnabled = async (automation: Automation, enabled: boolean) => {
    setAutomations((rows) =>
      rows.map((row) => (row.id === automation.id ? { ...row, enabled } : row))
    );
    try {
      let saved = await automationClient.update(automation.id, { enabled });
      if (saved?.status === 'paused' && enabled) {
        saved = await automationClient.resume(saved.id);
      }
      await load();
      setBanner({
        tone: 'success',
        text: enabled
          ? tr('schedule.enabledNotice').replace('{{name}}', automation.name)
          : tr('schedule.disabledNotice').replace('{{name}}', automation.name),
      });
    } catch (error) {
      await load();
      setBanner({
        tone: 'error',
        text: formatIpcError(error, tr('schedule.saveFailed')),
      });
    }
  };

  const runNow = async (selectedAutomation: Automation) => {
    try {
      showToast('info', tr('schedule.submittingRun'));
      const run = await automationClient.runNow(selectedAutomation.id);
      if (!run) throw new Error(tr('schedule.taskMissing'));
      const failed = run.status === 'failed';
      showToast(
        failed ? 'error' : run.status === 'succeeded' ? 'success' : 'info',
        selectedAutomation.name + ' · ' + tr(`schedule.runStatus.${run.status}`),
        failed && !isDraftDirty
          ? {
              actionLabel: tr('schedule.viewRun'),
              onAction: async () => {
                if (!isMountedRef.current || !(await leaveGuard.current())) return;
                if (!isMountedRef.current) return;
                setTableReturnTarget(null);
                suppressSelectedAutomationSyncRef.current = false;
                searchRef.current = '';
                setSearch('');
                changeRunFilters(defaultRunFilters);
                setFocusRun({ automation: selectedAutomation, run });
                setViewMode('list');
                setActiveListTab('runs');
              },
            }
          : undefined
      );
      await load();
    } catch (error) {
      setBanner({
        tone: 'error',
        text: formatIpcError(error, tr('schedule.runNowFailed')),
      });
    }
  };

  const remove = async (selectedAutomation: Automation) => {
    const confirmed = await confirmDelete({
      message: t('schedule.deleteConfirm', {
        title: selectedAutomation.name,
      }),
    });
    if (!confirmed) return;
    try {
      await automationClient.delete(selectedAutomation.id);
    } catch (error) {
      showToast('error', formatIpcError(error, String(error)));
      return;
    }
    setSelectedId(null);
    setAutomationRunLogs([]);
    setDraft(createEmptyDraft(tr('schedule.newAutomation')));
    setViewMode('list');
    await load();
  };

  const assignToGroup = async (target: AssignGroupTarget) => {
    if (!selectedAutomation) return;
    try {
      let groupId = target.groupId;
      if (target.newGroupName) {
        const group = await automationClient.groups.create({
          name: target.newGroupName,
        });
        groupId = group.id;
      }
      await automationClient.groups.assign({
        ids: [selectedAutomation.id],
        groupId,
      });
      await load({ silent: true });
    } catch (error) {
      showToast('error', formatIpcError(error, String(error)));
      await load({ silent: true });
    }
  };

  const renameGroup = async (group: DataListGroup, name: string) => {
    const trimmed = name.trim();
    if (!trimmed || trimmed === group.name) return;
    try {
      await automationClient.groups.rename({ id: group.id, name: trimmed });
      await load({ silent: true });
    } catch (error) {
      showToast('error', formatIpcError(error, String(error)));
      await load({ silent: true });
    }
  };

  const deleteGroup = async (group: DataListGroup) => {
    const confirmed = await confirmDelete({
      message: t('data.groups.deleteConfirm', { name: group.name }),
    });
    if (!confirmed) return;
    try {
      await automationClient.groups.delete(group.id);
      await load({ silent: true });
    } catch (error) {
      showToast('error', formatIpcError(error, String(error)));
      await load({ silent: true });
    }
  };

  const titleKey =
    viewMode === 'detail'
      ? picking
        ? 'pickerTitle'
        : selectedId
          ? 'configTitle'
          : 'newTitle'
      : activeListTab === 'runs'
        ? 'logsTitle'
        : automations.length || automationGroups.length || search.trim() || isLoading
          ? 'listTitle'
          : 'guideTitle';
  useWorkspaceTitle(tr(`automationUI.${titleKey}`));
  return (
    <div className={`au-root ${window.electronAPI?.platform === 'darwin' ? 'au-mac' : ''}`}>
      <main className="au-main">
        {viewMode === 'detail' ? (
          <AutomationDetailView
            isRunning={isRunning}
            picking={picking}
            setPicking={setPicking}
            selectedAutomation={editorAutomation}
            draft={draft}
            projects={projects}
            actionDefinitions={actionDefinitions}
            dataPipelines={dataPipelines}
            tableGroups={dataDashboard?.groups}
            rawTables={rawTables}
            resultTables={resultTables}
            appConfig={appConfig}
            isSaving={isSaving}
            isDraftDirty={isDraftDirty}
            unsavedParts={unsavedParts}
            onBindingsChange={() => {
              if (!selectedId) return;
              void automationClient
                .get(selectedId)
                .then((row) => {
                  if (!row || selectedIdRef.current !== row.id) return;
                  setDetail(row);
                  setDraft(automationToDraft(row));
                  void load({ silent: true });
                })
                .catch((error) =>
                  showToast('error', formatIpcError(error, tr('schedule.loadFailed')))
                );
            }}
            onDraftChange={setDraft}
            onActionDraftChange={(next) => {
              suppressSelectedAutomationSyncRef.current = true;
              setDraft(next);
            }}
            onEnabledChange={updateDraftEnabled}
            onDiscardChanges={() => {
              if (selectedAutomation) setDraft(automationToDraft(selectedAutomation));
            }}
            onSave={() => void save()}
            onRun={() => {
              if (selectedAutomation) void runNow(selectedAutomation);
            }}
            onBack={async () => {
              if (isSaving) return;
              if (isDraftDirty && !(await confirmDiscard())) return;
              suppressSelectedAutomationSyncRef.current = false;
              setViewMode('list');
              if (tableReturnTarget) {
                setTableReturnTarget(null);
                setBanner(null);
                navigateToDataElement(tableReturnTarget);
                return;
              }
              setBanner(null);
            }}
            onGeneratedPipelineSuccess={(workflowDslAvailable) => {
              void loadDataPipelineResources()
                .then((resources) => {
                  if (isMountedRef.current) setDataDashboard(resources);
                })
                .catch((error) => {
                  showTransientBanner({
                    tone: 'error',
                    text: formatIpcError(error, String(error)),
                  });
                });
              showTransientBanner({
                tone: workflowDslAvailable ? 'success' : 'warning',
                text: workflowDslAvailable
                  ? tr('schedule.generatedPipelineReady')
                  : tr('schedule.generatedPipelineReadyWithoutDsl'),
              });
            }}
            tr={tr}
          />
        ) : activeListTab === 'automations' ? (
          <AutomationListPanel
            automations={automations}
            groups={automationGroups}
            selectedId={selectedId}
            searchQuery={search}
            isLoading={isLoading}
            onCreate={createNew}
            onSearchChange={(query) => {
              searchRef.current = query;
              setSearch(query);
            }}
            onRefresh={() => void load()}
            onRun={(task) => void runNow(task)}
            onEdit={openSelectedDetail}
            onDelete={(task) => void remove(task)}
            onNewGroup={async (name) => {
              try {
                await automationClient.groups.create({ name });
                await load();
                return true;
              } catch (e) {
                setBanner({ tone: 'error', text: formatIpcError(e, tr('schedule.saveFailed')) });
                return false;
              }
            }}
            onToggleEnabled={(automation, enabled) => void toggleEnabled(automation, enabled)}
            onAssignToGroup={(target) => void assignToGroup(target)}
            onRenameGroup={(group, name) => void renameGroup(group, name)}
            onDeleteGroup={(group) => void deleteGroup(group)}
            onSelect={(automation) => {
              suppressSelectedAutomationSyncRef.current = false;
              setSelectedId(automation.id);
              setDraft(automationToDraft(automation));
            }}
            tr={tr}
          />
        ) : (
          <AutomationRunLogPanel
            key={focusRun?.run.id}
            initialRunId={focusRun?.run.id}
            history={{
              filters: runFilters,
              onChange: changeRunFilters,
              failed: runsFailed,
              more: moreRuns,
              onMore: () => setRunPage((page) => page + 1),
            }}
            automations={
              focusRun && !automations.some((a) => a.id === focusRun.automation.id)
                ? [...automations, focusRun.automation]
                : automations
            }
            entries={
              focusRun
                ? [
                    automationRunLogs.find((entry) => entry.run.id === focusRun.run.id) ?? focusRun,
                    ...automationRunLogs.filter((entry) => entry.run.id !== focusRun.run.id),
                  ]
                : automationRunLogs
            }
            isLoading={isRunsLoading || isLoading}
            onRefresh={() => {
              void load();
            }}
            tr={tr}
          />
        )}
      </main>
      <footer className="au-footer">
        <div className="au-segments">
          {(['automations', 'runs'] as const).map((tab) => (
            <button
              key={tab}
              aria-pressed={activeListTab === tab}
              disabled={isSaving}
              onClick={async () => {
                if (tab === activeListTab) return;
                if (viewMode === 'detail' && isDraftDirty && !(await confirmDiscard())) return;
                suppressSelectedAutomationSyncRef.current = false;
                setViewMode('list');
                setTableReturnTarget(null);
                setBanner(null);
                setActiveListTab(tab);
                if (tab === 'runs') {
                  changeRunFilters(defaultRunFilters);
                  searchRef.current = '';
                  setSearch('');
                } else setFocusRun(null);
              }}
            >
              {tr(tab === 'automations' ? 'schedule.configure' : 'automationUI.logs')}
            </button>
          ))}
        </div>
      </footer>
    </div>
  );
}
