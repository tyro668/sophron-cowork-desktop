import './script-editor.css';
import { scriptSnapshotKey } from '../../../shared/automation/script-package';
import { ScriptTimeline } from './ScriptTimeline';
import { ScriptReview } from './ScriptReview';
import { useScriptPackageVersions } from '../../features/automation/hooks/use-script-package-versions';
import { automationClient } from '../../features/automation/api/automation-client';
import { useGenerationLog } from '../../hooks/use-generation-log';
import { isCancelledError } from '../../../shared/cancel';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  Check,
  CalendarClock,
  PanelRight,
  Info,
  Clock3,
  PencilLine,
  Play,
  RefreshCw,
  Sparkles,
  XCircle,
  Trash2,
} from 'lucide-react';
import { useConfirmDialog } from '../ConfirmDialog';
import { ipcErrorMessage, formatIpcError } from '../../utils/ipc-error';
import { showToast } from '../../utils/toast';
import { useLeaveGuard } from '../../utils/leave-guard';
import type {
  ScriptPackageSummary,
  ScriptPackageVersion,
  ScriptPackageVersionDetail,
  ScriptRuntime,
  ScriptTestRunResult,
} from '../../../shared/automation/script-package';
import { SCRIPT_SOURCE_KEYS } from './labels';
import { DEFAULT_SCRIPT_TIMEOUT_MS } from '../../../shared/automation/script-package';
import type { Automation, DataRawTablePreview } from '../../../shared/contracts';
import { useAppStore, type ScriptEditorTarget } from '../../store';
import { useLmbpCatalog } from '../../features/config/lmbp-catalog';
import { getAgentModelDisplayId } from '../AgentModelSelector';
import {
  FixContinueActionCells,
  GenerateActionCells,
  WorkbenchStepBreadcrumb,
} from '../data-view/WorkbenchActionBarCells';
import { WorkbenchCodeReviewPane } from '../data-view/WorkbenchCodeReviewPane';
import { WorkbenchVersionsDialog } from '../data-view/WorkbenchVersionsDialog';
import { GlassDataGridPreview } from '../GlassDataGridPreview';
import { useSecretReview } from '../secrets/secrets-ui';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';
import {
  pillAccentClass,
  pillGhostClass,
  pillPrimaryClass,
  pillSecondaryClass,
  roundIconButtonClass,
} from '../ui/pill-styles';
import { RawTableGenerationConsole } from '../data-view/raw-table-generation-console';
import type { HistoryVersionDiff } from '../data-view/raw-table-version-history';
import { RawTablePreviewDialog } from '../data-view/raw-table-preview-dialog';
import { FixErrorPanel, type AutoFixRounds } from '../data-view/fix-error-panel';
import {
  createFixLog,
  failureHistoryItem,
  historyFromLog,
  runFixFlow,
  type FixFailure,
} from '../data-view/fix-error-flow';
import {
  changedFilePaths,
  describeConfigInput,
  evaluatePass,
  expectedColumnsFromManifest,
  parseErrorReport,
  predictFixDraft,
  type FixErrorReport,
} from '../../../shared/fix-error';
import { RawTableConfigRow } from '../data-view/ColumnTypeOverridesEditor';
import {
  applyNormalizerGenerationProgress,
  createNormalizerGenerationProgressId,
  markNormalizerGenerationCancelled,
  markNormalizerGenerationError,
  truncateGenerationLogText,
  type NormalizerGenerationLog,
} from '../data-view/raw-table-normalizer-utils';
import {
  bottomTabBarClass,
  bottomTabListClass,
  bottomTabTriggerClass,
  formatDateTime,
  DataMoreMenu,
  RawTableStatusBadge,
} from '../data-view/shared';
import { ScriptMetadataSection } from './ScriptMetadataSection';
import { ScriptResultPane } from './ScriptResultPane';
import { ScriptRulesStep } from './ScriptRulesStep';

type Step = 'rules' | 'generate' | 'review';
type HistoryVersion = ScriptPackageVersion & { id: string };

function shortTime(timestamp: number | undefined): string {
  return timestamp ? formatDateTime(timestamp).replace(/^\d{4}-/, '') : '';
}

function toPreview(result: {
  columns: string[];
  rows: Array<Record<string, string>>;
  total: number;
}): DataRawTablePreview {
  return {
    columns: result.columns,
    columnTypes: [],
    rows: result.rows,
    fileCount: 1,
    limit: Math.max(result.rows.length, 1),
    offset: 0,
    totalRows: result.rows.length,
  };
}

function versionDiff(version: HistoryVersion): HistoryVersionDiff | null {
  if (!version.diff) return null;
  return {
    changed: version.diff.modified.length,
    added: version.diff.added.length,
    removed: version.diff.removed.length,
  };
}

/**
 * Script package editor page: same shell and three steps as the raw-table 自定义
 * strategy (描述规则 → 生成代码 → 预览确认), backed by the package's git history.
 */
export function ScriptPackageWorkbench({
  target,
  onClose,
}: {
  target: ScriptEditorTarget;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { confirm, confirmDelete } = useConfirmDialog();
  const api = automationClient.scripts;
  const appConfig = useAppStore((state) => state.appConfig);
  const displayIds = useLmbpCatalog((state) => state.displayIds);
  const chat = target.chat;
  const sessions = useAppStore((state) => state.sessions);
  const setActiveSession = useAppStore((state) => state.setActiveSession);
  const navigateToTableAutomation = useAppStore((state) => state.navigateToTableAutomation);
  const [packageId, setPackageId] = useState<string | undefined>(
    target.packageId ?? chat?.packageId
  );
  const [step, setStep] = useState<Step>(
    chat ? 'generate' : (target.step ?? (target.packageId ? 'review' : 'rules'))
  );
  const previewOnEntry = useRef(!chat && target.step === 'review');
  const [name, setName] = useState('');
  const [panelHidden, setPanelHidden] = useState(false);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [nameEditing, setNameEditing] = useState(false);
  const [rulePrompt, setRulePrompt] = useState('');
  const [baseVersion, setBaseVersion] = useState<number | null>(null);
  const [runtime, setRuntime] = useState<ScriptRuntime>('python');
  const [modelConfigSetId, setModelConfigSetId] = useState<string | null>(null);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [generating, setGenerating] = useState(false);
  const secretReview = useSecretReview();
  const [secretsKey, setSecretsKey] = useState(0);
  const {
    generationLog,
    logRef,
    start: startLog,
    flush: flushLog,
    schedule: scheduleFlush,
  } = useGenerationLog(120);
  const [error, setError] = useState<string | null>(null);
  const {
    summary,
    setSummary,
    versions,
    versionsLoading,
    viewVersion,
    setViewVersion,
    detail,
    selectedPath,
    setSelectedPath,
    refresh,
  } = useScriptPackageVersions(packageId, target.version, setError);
  const [testing, setTesting] = useState(false);
  const [trial, setTrial] = useState<ScriptTestRunResult | null>(null);
  const [trialAt, setTrialAt] = useState<number>();
  const [trialKey, setTrialKey] = useState<string>();
  const [trialOpen, setTrialOpen] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [busyVersion, setBusyVersion] = useState<number | null>(null);
  const [deletingVersion, setDeletingVersion] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<'config' | 'data' | 'automation'>('config');
  const [lastOutput, setLastOutput] = useState<DataRawTablePreview | null>(null);
  const [automations, setAutomations] = useState<Automation[] | null>(null);
  // 报错修复: the version the trial ran, the panel's inputs, and the last fix result.
  const [trialVersion, setTrialVersion] = useState<number | null>(null);
  const [fixNote, setFixNote] = useState('');
  const [autoFixRounds, setAutoFixRounds] = useState<AutoFixRounds>(0);
  const [fixing, setFixing] = useState(false);
  const [trialSuspicious, setTrialSuspicious] = useState<{ reason: string; sample: string } | null>(
    null
  );
  const [fixInfo, setFixInfo] = useState<{
    version: number;
    baseVersion: number;
    rounds: number;
    passed: boolean;
    text: string;
  } | null>(null);
  const [codeView, setCodeView] = useState<'diff' | 'full'>('full');
  // 确认结果 step: the trial output first; the code is under 高级.
  const [reviewView, setReviewView] = useState<'result' | 'code'>('result');
  // Last saved name / rule, for the 离开前确认.
  const savedMetaRef = useRef<{ name: string; rulePrompt: string } | null>(null);
  const [diffBase, setDiffBase] = useState<ScriptPackageVersionDetail | null>(null);
  const [focusLine, setFocusLine] = useState<{ path: string; line: number } | null>(null);
  const [continueText, setContinueText] = useState('');
  const lastFailureRef = useRef<FixFailure | null>(null);
  // 补充 notes and follow-up requests from earlier fix turns on this draft: each turn resends
  // them (oldest first) so a later request does not undo an earlier fix.
  const fixNotesRef = useRef<string[]>([]);
  /** progressId of the running 规则生成 / AI 修复 agent, for 取消. */
  const activeProgressRef = useRef<string | null>(null);
  /** 取消 clicked during the current generation / fix turn. */
  const cancelRequestedRef = useRef(false);
  const initialised = useRef(false);

  // First load: pick the version to show and restore the rule draft.
  useEffect(() => {
    if (initialised.current) return;
    initialised.current = true;
    if (chat) {
      // 对话「转成脚本」: the confirmed key points are the rule prompt; generate right away.
      setName(chat.name);
      setRuntime(chat.runtime);
      setRulePrompt(chat.rulePrompt);
      setBaseVersion(chat.packageId ? (chat.baseVersion ?? null) : null);
      void (async () => {
        if (chat.packageId) await refresh(chat.packageId).catch(() => null);
        if (chat.paused) {
          setStep('rules');
          return;
        }
        void generate({
          prompt: chat.rulePrompt,
          packageId: chat.packageId,
          baseVersion: chat.packageId ? (chat.baseVersion ?? null) : null,
          name: chat.name,
          runtime: chat.runtime,
        });
      })();
      return;
    }
    if (!target.packageId) {
      setName(t('scripts.editor.newName'));
      setNameEditing(true);
      return;
    }
    void (async () => {
      try {
        const loaded = await refresh(target.packageId);
        const editor = await api.editorState(target.packageId!).catch(() => undefined);
        if (!loaded) return;
        const { summary: loadedSummary, versions: loadedVersions } = loaded;
        setName(loadedSummary.name);
        setRuntime(editor?.runtime ?? loadedSummary.runtime);
        setModelConfigSetId(editor?.modelConfigSetId ?? null);
        const lastRule = loadedVersions.find((version) => version.source === 'rule');
        setRulePrompt(editor?.rulePrompt ?? lastRule?.rulePrompt ?? '');
        savedMetaRef.current = {
          name: loadedSummary.name,
          rulePrompt: editor?.rulePrompt ?? lastRule?.rulePrompt ?? '',
        };
        // 基于 defaults to the current draft when there is one.
        setBaseVersion(loadedSummary.draft?.version ?? loadedSummary.published?.version ?? null);
        const initial =
          target.version ??
          loadedSummary.draft?.version ??
          loadedSummary.published?.version ??
          loadedVersions[0]?.version ??
          null;
        setViewVersion(initial);
        if (initial == null) setStep('rules');
      } catch (err) {
        setError(formatIpcError(err, String(err)));
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, refresh, t, target.packageId, target.version]);

  useEffect(() => {
    if (!packageId) return;
    if (tab === 'data') {
      void api
        .lastOutput(packageId)
        .then((output) => setLastOutput(output ? toPreview(output) : null));
    }
    if (tab === 'automation') {
      void automationClient
        .list({ status: 'all', limit: 500 })
        .then((result) =>
          setAutomations(
            result.automations.filter((automation) =>
              automation.actionGraph.nodes.some(
                (node) => node.type === 'script.run' && node.config?.packageId === packageId
              )
            )
          )
        )
        .catch(() => setAutomations([]));
    }
  }, [api, packageId, tab]);

  const published = summary?.published;
  const currentDraft = summary?.draft;
  const notes = { ...summary?.versionNotes, ...edits };
  const snapshot = detail ? scriptSnapshotKey(detail) : '';
  const viewedRecord = versions.find((v) => v.version === viewVersion);
  const currentSnapshot = viewedRecord ? scriptSnapshotKey(viewedRecord) : '';
  const noteDirty = Object.keys(edits).length > 0;
  const testVersion =
    step === 'review' ? viewVersion : (published?.version ?? currentDraft?.version);
  const showVersion = (version: number) => {
    previewOnEntry.current = false;
    setViewVersion(version);
    setReviewView('result');
    setStep('review');
  };
  const saveNotes = async () => {
    if (!packageId || !noteDirty) return;
    setSummary(await api.setMeta(packageId, { versionNotes: edits }));
    setEdits({});
  };
  const baseLabelFor = (version: number | null) =>
    version == null
      ? t('scripts.editor.baseScratch')
      : currentDraft && version === currentDraft.version
        ? t('fixError.baseDraft', { version })
        : t('scripts.editor.basePublished', { version });
  const baseOptions = [
    ...(currentDraft
      ? [
          {
            value: String(currentDraft.version),
            label: t('fixError.baseDraft', { version: currentDraft.version }),
          },
        ]
      : []),
    ...(published
      ? [
          {
            value: String(published.version),
            label: t('scripts.editor.basePublished', { version: published.version }),
          },
        ]
      : []),
    { value: 'scratch', label: t('scripts.editor.baseScratch') },
  ];
  const runtimeLabel = (value: ScriptRuntime) =>
    value === 'node'
      ? 'Node.js'
      : summary?.runtimeVersion?.startsWith('Python')
        ? summary.runtimeVersion
        : 'Python';
  const modelLabel =
    getAgentModelDisplayId(
      appConfig,
      modelConfigSetId ?? appConfig?.activeConfigSetId,
      displayIds
    ) || t('chat.noModel');

  const generate = async (
    override: {
      prompt: string;
      packageId?: string;
      baseVersion: number | null;
      name: string;
      runtime: ScriptRuntime;
    } | null = null
  ) => {
    const rawPrompt = (override?.prompt ?? rulePrompt).trim();
    if (!rawPrompt || generating) return;
    // Key-like strings are confirmed as secrets first; the model only sees ${SECRET:NAME}.
    const reviewed = await secretReview.review(
      rawPrompt,
      (chat?.references ?? []).map((item) => item.content)
    );
    if (!reviewed) return;
    const prompt = reviewed.text;
    if (!override && prompt !== rawPrompt) setRulePrompt(prompt);
    const pkgId = override ? override.packageId : packageId;
    const base = override ? override.baseVersion : baseVersion;
    const pkgName = override ? override.name : name;
    const lang = override ? override.runtime : runtime;
    const anchor = chat?.origin.messageId;
    const setJob = useAppStore.getState().setChatScriptJob;
    setStep('generate');
    setError(null);
    const log: NormalizerGenerationLog = {
      meta: [
        { label: t('scripts.editor.metaPackage'), value: pkgName || pkgId || '' },
        {
          label: t('scripts.editor.metaBase'),
          value: baseLabelFor(pkgId ? base : null),
        },
        {
          label: t('scripts.editor.metaLanguage'),
          value: lang === 'node' ? 'Node.js' : 'Python',
        },
        ...(chat
          ? [
              {
                label: t('chatScript.sourceLabel'),
                value: t('chatScript.sourceValue', {
                  title: chat.origin.sessionTitle,
                  turn: chat.origin.turn,
                }),
              },
            ]
          : []),
        { label: t('scripts.editor.ruleLabel'), value: truncateGenerationLogText(prompt, 160) },
      ],
      steps: [],
      startedAt: Date.now(),
    };
    startLog(log);
    setGenerating(true);
    fixNotesRef.current = [];
    const progressId = createNormalizerGenerationProgressId();
    activeProgressRef.current = progressId;
    cancelRequestedRef.current = false;
    const unsubscribe = api.onGenerateProgress((event) => {
      if (event.progressId !== progressId || event.phase === 'complete') return;
      applyNormalizerGenerationProgress(log, event);
      scheduleFlush();
    });
    if (anchor && chat) {
      setJob(anchor, { status: 'running', sessionId: chat.origin.sessionId, packageId: pkgId });
    }
    try {
      const result = await api.generateDraft({
        packageId: pkgId,
        name: pkgName.trim() || undefined,
        rulePrompt: prompt,
        baseVersion: pkgId ? base : null,
        runtime: lang,
        modelConfigSetId,
        progressId,
        secrets: reviewed.secrets,
        secretsReviewed: reviewed.secretsReviewed,
        ...(chat ? { origin: chat.origin, references: chat.references } : {}),
      });
      if (result.savedSecrets?.length) setSecretsKey((key) => key + 1);
      if (anchor) setJob(anchor, null);
      for (const item of log.steps) if (item.status === 'active') item.status = 'done';
      log.finishedAt = Date.now();
      const check = result.check;
      const checkText = check
        ? check.passed
          ? t('scripts.editor.generatedTrialPassed', {
              rows: check.rows ?? 0,
              cols: check.columns?.length ?? 0,
            })
          : t('scripts.editor.generatedTrialFailed', {
              reason: check.reason ?? '',
              rounds: result.autoFixRounds ?? 0,
            })
        : '';
      log.outcome = {
        status: check && !check.passed ? 'error' : check?.warnings?.length ? 'warning' : 'success',
        title: t('scripts.editor.generated', {
          version: result.version.version,
          count: result.version.files.length,
        }),
        details: [checkText, ...(check?.warnings ?? []), result.agentSummary ?? ''].filter(Boolean),
        files: result.version.files.map((file) => file.path),
      };
      if (!pkgId) target.onCreated?.(result.summary.id);
      savedMetaRef.current = { name: result.summary.name, rulePrompt: prompt };
      setPackageId(result.summary.id);
      setNameEditing(false);
      await refresh(result.summary.id);
      setViewVersion(result.version.version);
      if (check) {
        // The final trial run of the saved draft: a failure opens on the 报错 bar like 试运行.
        setTrialAt(Date.now());
        setTrialKey(scriptSnapshotKey(result.version));
        setTrialVersion(result.version.version);
        setTrialSuspicious(null);
        setTrial({
          ok: check.passed,
          version: result.version.version,
          rows: check.rows,
          columns: check.columns,
          durationMs: check.durationMs,
          installedDeps: false,
          preview: check.preview,
          previewRows: check.previewRows,
          log: check.log,
          ...(check.warnings?.length ? { warnings: check.warnings } : {}),
          ...(check.passed ? {} : { error: check.reason ?? '' }),
          ...(check.exitCode !== undefined ? { exitCode: check.exitCode } : {}),
        });
      }
      // A failed final check stays on the console so the reason is visible.
      if (!check || check.passed) {
        setReviewView('result');
        setStep('review');
      }
    } catch (err) {
      if (isCancelledError(err)) {
        markNormalizerGenerationCancelled(log, t('fixError.cancelled'));
        if (anchor && chat) setJob(anchor, null);
        return;
      }
      const message = formatIpcError(err, String(err));
      markNormalizerGenerationError(log, message);
      setError(message);
      if (anchor && chat) {
        setJob(anchor, {
          status: 'failed',
          sessionId: chat.origin.sessionId,
          packageId: pkgId,
          error: message,
        });
      }
    } finally {
      unsubscribe();
      if (activeProgressRef.current === progressId) activeProgressRef.current = null;
      setGenerating(false);
      flushLog();
    }
  };

  const cancelAgent = () => {
    cancelRequestedRef.current = true;
    const progressId = activeProgressRef.current;
    if (progressId) void api.cancelGenerate(progressId).catch(() => undefined);
  };

  const runTrial = async (version: number | 'published' | null = viewVersion, inline = false) => {
    if (!packageId || testing) return;
    setTesting(true);
    const record =
      version == null || version === 'published'
        ? published
        : versions.find((v) => v.version === version);
    setTrialKey(record ? scriptSnapshotKey(record) : undefined);
    setTrial(null);
    setTrialSuspicious(null);
    if (!inline) setTrialOpen(true);
    setTrialVersion(
      version == null || version === 'published' ? (published?.version ?? null) : version
    );
    try {
      const result = await api.testRun(
        packageId,
        DEFAULT_SCRIPT_TIMEOUT_MS,
        version ?? 'published'
      );
      setTrial(result);
      if (result.ok && result.version != null) {
        // 通过但结果异常 counts as a failure too (empty expected column, missing columns).
        const ran = await api.versionDetail(packageId, result.version).catch(() => null);
        const verdict = evaluatePass({
          ok: true,
          columns: result.columns,
          rows: result.previewRows,
          expectedColumns: expectedColumnsFromManifest(
            ran?.files.find((file) => file.path === 'manifest.json')?.content
          ),
        });
        if (!verdict.ok)
          setTrialSuspicious({
            reason: verdict.reason ?? '',
            sample: `${t('data.rawTables.outputPreview')}\n${result.preview ?? ''}`,
          });
      }
      void refresh();
    } catch (err) {
      setTrial({
        ok: false,
        durationMs: 0,
        installedDeps: false,
        error: formatIpcError(err, String(err)),
      });
    } finally {
      setTrialAt(Date.now());
      setTesting(false);
    }
  };

  /**
   * 交给 AI 修复 / 继续修改: a follow-up turn in the generation console that edits the current
   * draft, reruns the trial and (自动修复) repeats until it passes or hits the round limit.
   */
  const startFix = async (input: {
    failure: FixFailure;
    report: FixErrorReport;
    note?: string;
    request?: string;
    maxRounds: number;
    baseVersion: number;
  }) => {
    if (!packageId || fixing || generating) return;
    const id = packageId;
    setTrialOpen(false);
    setStep('generate');
    setError(null);
    setFixing(true);
    const baseRecord = versions.find((version) => version.version === input.baseVersion);
    const base = t(
      baseRecord?.status === 'published'
        ? 'fixError.baseLabelPublished'
        : 'fixError.baseLabelDraft',
      { version: input.baseVersion }
    );
    const previous = logRef.current;
    const history = previous
      ? historyFromLog(
          previous,
          t('fixError.historyVersion', {
            version: input.baseVersion,
            source: t(SCRIPT_SOURCE_KEYS[baseRecord?.source ?? 'rule']),
          })
        )
      : [
          {
            title: t('fixError.historyVersion', {
              version: input.baseVersion,
              source: t(SCRIPT_SOURCE_KEYS[baseRecord?.source ?? 'rule']),
            }),
            status: 'success' as const,
          },
        ];
    if (!input.request) {
      history.push(
        failureHistoryItem(
          t('fixError.historyTrialFailed', { version: input.baseVersion }),
          input.report
        )
      );
    }
    const log = createFixLog({
      history,
      turnTitle: input.request
        ? t('fixError.turnContinue', { base })
        : input.maxRounds > 1
          ? t('fixError.turnAutoFix', { count: input.maxRounds, base })
          : t('fixError.turnFix', { base }),
      report: input.report,
      note: input.note,
      request: input.request,
      verifyKind: 'trial',
      t,
    });
    startLog(log);
    const progressId = createNormalizerGenerationProgressId();
    activeProgressRef.current = progressId;
    cancelRequestedRef.current = false;
    const notes = [...fixNotesRef.current, (input.request ?? input.note ?? '').trim()].filter(
      Boolean
    );
    let forward:
      ((event: { phase: string; kind: 'message' | 'delta'; text: string }) => void) | null = null;
    const unsubscribe = api.onGenerateProgress((event) => {
      if (event.progressId === progressId) forward?.(event);
    });
    let target = input.baseVersion;
    try {
      // Snapshot of the files before this turn: the 差异 view compares against it.
      const baseDetail = await api.versionDetail(id, input.baseVersion);
      const result = await runFixFlow({
        log,
        flush: scheduleFlush,
        maxRounds: input.maxRounds,
        initial: input.failure,
        note: notes.join('\n') || undefined,
        verifyKind: 'trial',
        t,
        cancelled: () => cancelRequestedRef.current,
        fix: async (request, onProgress) => {
          forward = onProgress;
          const fixed = await api.generateDraft({
            packageId: id,
            name: name.trim() || undefined,
            rulePrompt: rulePrompt.trim() || t('fixError.fix'),
            baseVersion: target,
            runtime,
            modelConfigSetId,
            progressId,
            fix: request,
          });
          target = fixed.version.version;
          return {
            versionNumber: fixed.version.version,
            changedFiles: fixed.changedFiles ?? [],
            summary: fixed.fixSummary,
            replaced: fixed.replaced,
          };
        },
        verify: async (fixed) => {
          const run = await api.testRun(id, DEFAULT_SCRIPT_TIMEOUT_MS, fixed.versionNumber);
          const fixedDetail = await api.versionDetail(id, fixed.versionNumber);
          setTrialKey(scriptSnapshotKey(fixedDetail));
          setTrialAt(Date.now());
          setTrial(run);
          setTrialVersion(fixed.versionNumber);
          setTrialSuspicious(null);
          const verdict = evaluatePass({
            ok: run.ok,
            error: run.error,
            exitCode: run.exitCode,
            columns: run.columns,
            rows: run.previewRows,
            expectedColumns: expectedColumnsFromManifest(
              fixedDetail.files.find((file) => file.path === 'manifest.json')?.content
            ),
          });
          if (verdict.ok) return { passed: true, rows: run.rows, cols: run.columns?.length };
          if (run.ok)
            setTrialSuspicious({
              reason: verdict.reason ?? '',
              sample: `${t('data.rawTables.outputPreview')}\n${run.preview ?? ''}`,
            });
          return {
            passed: false,
            rows: run.rows,
            cols: run.columns?.length,
            failure: run.ok
              ? {
                  message: verdict.reason ?? '',
                  error: `${verdict.reason ?? ''}\n${t('data.rawTables.outputPreview')}\n${run.preview ?? ''}`,
                }
              : {
                  message: verdict.reason ?? run.error ?? '',
                  error: run.error ?? '',
                  log: run.log,
                  exitCode: run.exitCode,
                  durationMs: run.durationMs,
                },
          };
        },
      });
      flushLog();
      await refresh(id);
      if (result.last) {
        fixNotesRef.current = notes;
        const version = result.last.versionNumber;
        setDiffBase(baseDetail);
        setCodeView('diff');
        setFocusLine(null);
        setViewVersion(version);
        if (result.changedFiles[0]) setSelectedPath(result.changedFiles[0]);
        lastFailureRef.current = result.passed ? null : (result.lastVerify?.failure ?? null);
        const verdictText = result.passed
          ? t('fixError.trialPassed', {
              rows: result.lastVerify?.rows ?? 0,
              cols: result.lastVerify?.cols ?? 0,
            })
          : t('fixError.verifyFailed', { reason: result.lastVerify?.failure?.message ?? '' });
        setFixInfo({
          version,
          baseVersion: input.baseVersion,
          rounds: result.rounds,
          passed: result.passed,
          text: t('fixError.reviewFixed', { version, rounds: result.rounds, result: verdictText }),
        });
        if (result.passed) {
          setReviewView('result');
          setStep('review');
        }
      }
      if (result.error) setError(result.error);
    } catch (err) {
      if (isCancelledError(err)) {
        markNormalizerGenerationCancelled(log, t('fixError.cancelled'));
        return;
      }
      const message = formatIpcError(err, String(err));
      markNormalizerGenerationError(log, message);
      setError(message);
    } finally {
      unsubscribe();
      if (activeProgressRef.current === progressId) activeProgressRef.current = null;
      setFixing(false);
      flushLog();
    }
  };

  const publish = async (version: number) => {
    if (!packageId || saving || testing || busyVersion != null) return;
    setBusyVersion(version);
    setError(null);
    try {
      await saveNotes();
      const next = await api.publish(packageId, version);
      await refresh();
      setBaseVersion(version);
      if (chat?.afterPublish === 'create_automation') createAutomation(next);
    } catch (err) {
      setError(formatIpcError(err, String(err)));
    } finally {
      setBusyVersion(null);
    }
  };

  /** 创建自动化: the existing new-automation config, prefilled (执行脚本 + daily trigger). */
  const createAutomation = (pkg: ScriptPackageSummary | null = summary) => {
    if (!pkg) return;
    onClose();
    navigateToTableAutomation({
      scriptPackage: { id: pkg.id, name: pkg.name, time: chat?.scheduleTime ?? '09:00' },
    });
  };
  const origin = summary?.origin ?? chat?.origin;
  const originSessionExists = Boolean(
    origin && sessions.some((session) => session.id === origin.sessionId)
  );

  const deleteVersion = async (version: number) => {
    if (!packageId) return;
    setDeletingVersion(version);
    try {
      await api.deleteVersion(packageId, version);
      const loaded = await refresh();
      if (viewVersion === version)
        setViewVersion(loaded?.summary.published?.version ?? loaded?.versions[0]?.version ?? null);
    } catch (err) {
      setError(formatIpcError(err, String(err)));
    } finally {
      setDeletingVersion(null);
    }
  };

  const save = async () => {
    if (!packageId) return;
    setSaving(true);
    setError(null);
    try {
      setSummary(
        await api.setMeta(packageId, {
          displayName: name.trim(),
          versionNotes: noteDirty ? edits : undefined,
          editor: { rulePrompt, runtime, modelConfigSetId },
        })
      );
      setEdits({});
      savedMetaRef.current = { name: name.trim(), rulePrompt };
    } catch (err) {
      setError(formatIpcError(err, String(err)));
    } finally {
      setSaving(false);
    }
  };

  const files = detail?.files ?? [];
  const selectedFile = files.find((file) => file.path === selectedPath) ?? files[0];
  const showingFix = Boolean(diffBase && fixInfo && detail && detail.version === fixInfo.version);
  const diffBaseFile = diffBase?.files.find((file) => file.path === selectedFile?.path);
  const markers = useMemo(() => {
    const result: Record<string, string> = {};
    if (showingFix && diffBase && detail) {
      // After an AI 修复 the markers show what this fix changed against the version it edited.
      const before = new Set(diffBase.files.map((file) => file.path));
      for (const path of changedFilePaths(diffBase.files, detail.files))
        result[path] = before.has(path)
          ? t('scripts.editor.markerModified')
          : t('scripts.editor.markerAdded');
      return result;
    }
    if (!detail?.diff) return result;
    for (const file of detail.diff.modified) result[file] = t('scripts.editor.markerModified');
    for (const file of detail.diff.added) result[file] = t('scripts.editor.markerAdded');
    return result;
  }, [detail, diffBase, showingFix, t]);

  const trialVersionNumber = trial?.version ?? trialVersion;
  const trialRecord = versions.find((version) => version.version === trialVersionNumber);
  const trialVersionLabel = trialVersionNumber
    ? `v${trialVersionNumber}${trialRecord ? ` ${t(`scripts.status.${trialRecord.status}`)}` : ''}`
    : '';
  const trialFiles = detail && detail.version === trialVersionNumber ? detail.files : undefined;
  const trialReport = useMemo(
    (): FixErrorReport | null =>
      trial?.ok && trialSuspicious
        ? {
            ...parseErrorReport({ error: trialSuspicious.reason, durationMs: trial.durationMs }),
            message: trialSuspicious.reason,
            traceback: trialSuspicious.sample,
            exitCode: 0,
          }
        : trial && !trial.ok
          ? parseErrorReport(
              {
                error: trial.error ?? '',
                log: trial.log,
                exitCode: trial.exitCode,
                durationMs: trial.durationMs,
              },
              trialFiles?.map((file) => file.path)
            )
          : null,
    [trial, trialFiles, trialSuspicious]
  );
  const trialHere =
    trialVersionNumber === viewVersion && trialKey === currentSnapshot ? trial : null;
  const trialFailedHere = Boolean(trialHere && trialReport) && !testing;
  const fixTarget = predictFixDraft(versions);
  const fixBaseLabel = trialVersionNumber
    ? t(
        trialRecord?.status === 'published'
          ? 'fixError.baseLabelPublished'
          : 'fixError.baseLabelDraft',
        { version: trialVersionNumber }
      )
    : '';
  const startTrialFix = () => {
    if (!trial || !trialReport || trialVersionNumber == null) return;
    void startFix({
      failure: {
        message: trialReport.message,
        error: trial.ok
          ? `${trialReport.message}\n${trialSuspicious?.sample ?? ''}`
          : (trial.error ?? ''),
        log: trial.log,
        exitCode: trial.exitCode,
        durationMs: trial.durationMs,
      },
      report: trialReport,
      note: fixNote,
      maxRounds: Math.max(1, autoFixRounds),
      baseVersion: trialVersionNumber,
    });
  };
  const sendContinue = () => {
    const text = continueText.trim();
    if (!text || !fixInfo) return;
    const failure = lastFailureRef.current ?? {
      message: t('fixError.continueNoError'),
      error: t('fixError.continueNoError'),
    };
    setContinueText('');
    void startFix({
      failure,
      report: parseErrorReport({
        error: failure.error,
        log: failure.log,
        exitCode: failure.exitCode,
      }),
      request: text,
      maxRounds: Math.max(1, autoFixRounds),
      baseVersion: fixInfo.version,
    });
  };

  const metaDirty = packageId
    ? Boolean(
        savedMetaRef.current &&
        (name.trim() !== savedMetaRef.current.name.trim() ||
          rulePrompt.trim() !== savedMetaRef.current.rulePrompt.trim())
      )
    : Boolean(rulePrompt.trim());
  const leaveBusy = generating || fixing;
  const confirmOwnLeave = useLeaveGuard(noteDirty || metaDirty || leaveBusy, () =>
    confirm({
      title: t('data.rawTables.editor.leaveTitle'),
      message: t(leaveBusy ? 'scripts.editor.leaveBusyMessage' : 'scripts.editor.leaveMessage'),
      confirmLabel: t('data.editor.leaveWithoutSaving'),
      cancelLabel: t('common.cancel'),
    })
  );
  const handleClose = async () => {
    if (await confirmOwnLeave()) onClose();
  };

  const [deleting, setDeleting] = useState(false);
  /** 删除脚本包: versions, folder, git repo and secrets; refused while an automation runs it. */
  const deletePackage = async () => {
    if (!packageId) return;
    const ok = await confirmDelete({
      title: t('scripts.editor.deleteTitle'),
      message: t('scripts.editor.deleteTitle'),
      name: summary?.name ?? packageId,
      impact: t('scripts.editor.deleteImpact'),
    });
    if (!ok) return;
    setDeleting(true);
    try {
      await api.delete(packageId);
      showToast('success', t('scripts.editor.deleted', { name: summary?.name ?? packageId }));
      target.onDeleted?.(packageId);
      onClose();
    } catch (error) {
      showToast('error', ipcErrorMessage(error));
    } finally {
      setDeleting(false);
    }
  };

  // Browsing history must not execute a script. Generated and repaired drafts
  // carry their own check. When the user opens a pending draft directly
  // from the automation form, keep the original one-time preview.
  useEffect(() => {
    if (!previewOnEntry.current || !detail || step !== 'review') return;
    previewOnEntry.current = false;
    if (detail.status === 'draft' && !trialHere && !testing) void runTrial(detail.version, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail, step]);
  /** 不对: open the AI 修复 panel on the shown result, with the user's own description. */
  const openUserFix = () => {
    if (!trial?.ok) return;
    setTrialSuspicious({
      reason: t('fixError.userRejected'),
      sample: `${t('data.rawTables.outputPreview')}\n${trial.preview ?? ''}`,
    });
    setTrialOpen(true);
  };

  const trialPreview =
    trial?.ok && trial.columns
      ? toPreview({ columns: trial.columns, rows: trial.previewRows ?? [], total: trial.rows ?? 0 })
      : null;

  const statusBadge = published
    ? {
        label: t('scripts.editor.statusPublished', { version: published.version }),
        tone: 'success' as const,
      }
    : {
        label: packageId ? t('scripts.editor.statusDraft') : t('scripts.editor.statusNew'),
        tone: 'warning' as const,
      };

  const steps: Array<{ value: Step; label: string; reachable: boolean }> = [
    { value: 'rules', label: t('data.rawTables.editor.customizeStepPrompt'), reachable: true },
    {
      value: 'generate',
      label: t('scripts.editor.generate'),
      reachable: generating || fixing || generationLog !== null,
    },
    {
      value: 'review',
      label: t('data.rawTables.editor.customizeStepReview'),
      reachable: viewVersion != null,
    },
  ];
  const toolCell = `${pillSecondaryClass} h-8 flex-shrink-0 px-3 text-xs`;

  const noteCell = (text: ReactNode) =>
    error ? (
      <div
        role="alert"
        title={error}
        data-testid="script-editor-error"
        className="flex min-w-0 flex-1 items-center gap-1.5 text-xs font-medium text-error"
      >
        <XCircle className="h-3.5 w-3.5 flex-shrink-0" />
        <span className="truncate">{error}</span>
      </div>
    ) : (
      <div className="flex min-w-0 flex-1 items-center text-xs text-text-muted">
        {text && <Info size={16} className="mr-2 shrink-0" />}
        <span>{text}</span>
      </div>
    );
  const backCell = (
    <button
      type="button"
      disabled={generating || fixing}
      onClick={() => setStep('rules')}
      className={`${pillGhostClass} h-8 flex-shrink-0 px-3 text-xs`}
    >
      <ArrowLeft className="h-3.5 w-3.5" />
      {t('data.rawTables.editor.customizeStepBack')}
    </button>
  );

  let actionCells: ReactNode;
  if (step === 'rules') {
    actionCells = (
      <>
        {noteCell(
          published
            ? t('scripts.editor.activeHint', { version: published.version })
            : t('scripts.editor.rulesHint')
        )}
        <button
          type="button"
          disabled={
            !rulePrompt.trim() || generating || testing || saving || fixing || busyVersion != null
          }
          onClick={() => void generate()}
          data-testid="script-generate"
          className={`${pillPrimaryClass} h-8 flex-shrink-0 px-4 text-xs`}
        >
          {generating ? (
            <RefreshCw className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" />
          )}
          {generating
            ? t('data.rawTables.editor.generateProjectDrafting')
            : t('scripts.editor.generate')}
        </button>
      </>
    );
  } else if (step === 'generate' && fixing) {
    actionCells = (
      <>
        {backCell}
        {noteCell(t('fixError.fixingHintTrial'))}
        <button
          type="button"
          onClick={cancelAgent}
          data-testid="script-agent-cancel"
          className={`${pillSecondaryClass} h-8 flex-shrink-0 px-3.5 text-xs`}
        >
          <XCircle className="h-3.5 w-3.5" />
          {t('scripts.editor.cancelAgent')}
        </button>
      </>
    );
  } else if (step === 'generate' && fixInfo && !generating && generationLog?.turnTitle) {
    // After a fix turn: keep editing the same draft with a follow-up request.
    actionCells = (
      <FixContinueActionCells
        backCell={backCell}
        continueText={continueText}
        onContinueTextChange={(value) => setContinueText(value.slice(0, 2000))}
        onSendContinue={sendContinue}
        onViewChanges={() => {
          setReviewView('code');
          setStep('review');
        }}
        toolCellClassName={toolCell}
      />
    );
  } else if (step === 'generate') {
    const cancelled = !generating && generationLog?.outcome?.status === 'cancelled';
    const failed = cancelled || (!generating && generationLog?.outcome?.status === 'error');
    actionCells = (
      <GenerateActionCells
        backCell={backCell}
        note={noteCell(
          generating
            ? t('data.rawTables.editor.customizeGeneratingHint')
            : cancelled
              ? t('fixError.cancelled')
              : failed
                ? t('data.rawTables.editor.customizeErrorHint')
                : t('data.rawTables.editor.customizeDoneHint')
        )}
        generating={generating}
        showRegenerate={failed && viewVersion == null}
        canViewCode={!generating && viewVersion != null}
        cancelTestId="script-agent-cancel"
        onCancel={cancelAgent}
        onRegenerate={() => void generate()}
        onViewCode={() => {
          setReviewView('result');
          setStep('review');
        }}
      />
    );
  } else {
    const isPublished = detail?.status === 'published';
    const showCreateAutomation = isPublished && Boolean(origin);
    actionCells = (
      <>
        {trialFailedHere && !error && trialReport ? (
          // Step bar failure note: the reason plus the way back to the 报错 panel.
          <button
            type="button"
            role="alert"
            onClick={() => setTrialOpen(true)}
            title={trialReport.message}
            data-testid="script-trial-failure"
            className="flex min-w-0 flex-1 items-center gap-1.5 rounded-xl px-2.5 py-1 text-left text-xs font-medium text-error hover:bg-error/5"
          >
            <XCircle className="h-3.5 w-3.5 flex-shrink-0" />
            <span className="truncate">
              {t('fixError.trialFailed', { reason: trialReport.message })}
            </span>
            <span className="ml-auto flex-shrink-0 pl-2 text-accent">{t('fixError.fix')}</span>
          </button>
        ) : (
          noteCell(
            !isPublished && detail ? t('scripts.editor.nextHint', { version: detail.version }) : ''
          )
        )}
        <button
          type="button"
          className={`${pillSecondaryClass} se-secondary`}
          disabled={busyVersion != null}
          onClick={() => setStep('rules')}
        >
          {t('scripts.editor.editRules')}
        </button>
        {reviewView === 'code' && (
          <button
            type="button"
            onClick={() => setReviewView('result')}
            className={`${pillSecondaryClass} se-secondary`}
            data-testid="script-toggle-code"
          >
            {t('data.rawTables.editor.viewResult')}
          </button>
        )}
        {isPublished ? (
          <span className="inline-flex h-8 flex-shrink-0 items-center justify-center gap-1.5 rounded-full bg-success/10 px-3 text-xs font-medium text-success">
            <Check className="h-3.5 w-3.5" />
            {t('data.rawTables.editor.publishedVersion')}
          </span>
        ) : (
          <button
            type="button"
            disabled={
              !detail ||
              busyVersion != null ||
              saving ||
              testing ||
              trialFailedHere ||
              (detail.status === 'draft' && !trialHere)
            }
            onClick={() => detail && void publish(detail.version)}
            data-testid="script-publish"
            className={`${pillPrimaryClass} h-8 flex-shrink-0 px-4 text-xs`}
          >
            {busyVersion != null ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Check className="h-3.5 w-3.5" />
            )}
            {t('scripts.editor.publishVersion', { version: detail?.version ?? '' })}
          </button>
        )}
        {showCreateAutomation && (
          <button
            type="button"
            onClick={() => createAutomation()}
            data-testid="script-create-automation"
            className={`${pillAccentClass} h-8 flex-shrink-0 px-3.5 text-xs`}
          >
            <CalendarClock className="h-3.5 w-3.5" />
            {t('chatScript.createAutomation')}
          </button>
        )}
      </>
    );
  }

  const historyVersions: HistoryVersion[] = versions.map((version) => ({
    ...version,
    id: String(version.version),
  }));
  const currentHistory = historyVersions.find((version) => version.status === 'published');
  const lastRun =
    summary?.lastError && (!summary.lastSuccess || summary.lastError.at > summary.lastSuccess.at)
      ? t('scripts.editor.lastRunFailed', {
          time: shortTime(summary.lastError.at),
          reason: summary.lastError.message,
        })
      : summary?.lastSuccess
        ? t('scripts.editor.lastRunOk', {
            time: shortTime(summary.lastSuccess.at),
            count: summary.lastSuccess.rows,
          })
        : '';

  return (
    <section
      className="se-shell flex min-h-0 w-full flex-1 flex-col overflow-hidden bg-surface"
      data-testid="script-workbench"
    >
      <div className="se-header flex h-12 flex-shrink-0 items-center justify-between gap-3 border-b border-border-subtle bg-surface px-3">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <button
            type="button"
            onClick={() => void handleClose()}
            data-testid="script-editor-back"
            className={`${pillGhostClass} h-8 px-3 text-xs`}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {t('data.rawTables.editor.backShort')}
          </button>
          <div className="flex min-w-0 items-center gap-2">
            {nameEditing ? (
              <input
                autoFocus
                value={name}
                onChange={(event) => setName(event.target.value)}
                onBlur={() => setNameEditing(false)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') event.currentTarget.blur();
                }}
                maxLength={50}
                aria-label={t('scripts.editor.name')}
                className="h-8 min-w-0 max-w-[22rem] rounded-xl border border-accent bg-surface px-2.5 text-[14px] font-semibold text-text-primary outline-none ring-2 ring-accent/15"
              />
            ) : (
              <div className="flex h-8 min-w-0 max-w-[22rem] items-center truncate text-[14px] font-semibold text-text-primary">
                {name}
              </div>
            )}
            <button
              type="button"
              onClick={() => setNameEditing(true)}
              className={`${roundIconButtonClass} h-7 w-7`}
              aria-label={t('common.edit')}
            >
              <PencilLine className="h-3.5 w-3.5" />
            </button>
            <RawTableStatusBadge label={statusBadge.label} tone={statusBadge.tone} />
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            disabled={
              !packageId ||
              testing ||
              busyVersion != null ||
              generating ||
              fixing ||
              testVersion == null
            }
            onClick={() => void runTrial(testVersion, step === 'review' && reviewView === 'result')}
            data-testid="script-editor-trial"
            className={`${pillSecondaryClass} h-8 px-3.5 text-xs`}
          >
            <Play className="h-3.5 w-3.5" />
            {t('schedule.script.testRun')}
            {testVersion ? ` v${testVersion}` : ''}
          </button>
          <button
            type="button"
            disabled={!packageId || saving || busyVersion != null || generating || fixing}
            onClick={() => void save()}
            data-testid="script-editor-save"
            className={`${pillAccentClass} h-8 px-4 text-xs`}
          >
            <Check className="h-3.5 w-3.5" />
            {saving ? t('common.saving') : t('common.save')}
          </button>
          {packageId ? (
            <DataMoreMenu
              items={[
                {
                  key: 'delete',
                  label: t('scripts.editor.deletePackage'),
                  icon: <Trash2 className="h-3.5 w-3.5" />,
                  danger: true,
                  disabled: generating || fixing || deleting,
                  onClick: () => void deletePackage(),
                },
              ]}
            />
          ) : null}
          {tab === 'config' && (
            <button
              type="button"
              aria-label={t('scripts.editor.panel')}
              title={t('scripts.editor.panel')}
              aria-expanded={!panelHidden}
              onClick={() => setPanelHidden(!panelHidden)}
              className={`${roundIconButtonClass} ${!panelHidden ? 'text-accent' : ''}`}
            >
              <PanelRight size={17} />
            </button>
          )}
        </div>
      </div>

      {summary?.missing ? (
        <div
          className="flex flex-shrink-0 items-center gap-2 border-b border-border-subtle bg-error/10 px-3 py-1.5 text-[12.5px] text-error"
          data-testid="script-missing"
        >
          <XCircle className="h-3.5 w-3.5 flex-shrink-0" />
          {t('scripts.editor.missingBanner')}
        </div>
      ) : null}
      <Tabs
        value={tab}
        onValueChange={(value) => setTab(value as typeof tab)}
        className="flex min-h-0 flex-1 flex-col"
      >
        <TabsContent value="config" className="se-container min-h-0 flex-1">
          <div className="se-layout" data-panel={!panelHidden}>
            <main className="se-card se-main">
              <div className="se-steps">
                <WorkbenchStepBreadcrumb
                  steps={steps}
                  activeStep={step}
                  onSelectStep={setStep}
                  testId="script-steps"
                />
              </div>
              <section className="se-body" data-step={step}>
                {step === 'rules' ? (
                  <ScriptRulesStep
                    rulePrompt={rulePrompt}
                    generating={generating}
                    packageId={packageId}
                    baseVersion={baseVersion}
                    baseOptions={baseOptions}
                    runtime={runtime}
                    summary={summary}
                    appConfig={appConfig}
                    modelMenuOpen={modelMenuOpen}
                    modelConfigSetId={modelConfigSetId}
                    onRulePromptChange={setRulePrompt}
                    onBaseVersionChange={setBaseVersion}
                    onRuntimeChange={setRuntime}
                    onModelMenuOpenChange={setModelMenuOpen}
                    onModelConfigSetSelect={setModelConfigSetId}
                  />
                ) : null}

                {step === 'generate' ? (
                  <RawTableGenerationConsole
                    isStreaming={generating || fixing}
                    log={generationLog}
                    modelLabel={modelLabel}
                    stepTitles={{
                      source_summary: t('scripts.editor.stepBase'),
                      source_analysis: t('scripts.editor.stepExplore'),
                      code_generation: t('scripts.editor.stepCode'),
                      verify: t('scripts.editor.stepVerify'),
                      saving: t('scripts.editor.stepSave'),
                    }}
                    t={t}
                  />
                ) : null}

                {step === 'review' && reviewView === 'result' ? (
                  <ScriptReview
                    key={currentSnapshot}
                    trial={trialHere}
                    failed={trialFailedHere}
                    time={shortTime(trialAt)}
                    onFix={openUserFix}
                    testing={testing}
                    version={detail}
                    note={notes[snapshot] ?? ''}
                    disabled={saving || busyVersion != null}
                    onChange={(text) => setEdits((prev) => ({ ...prev, [snapshot]: text }))}
                    onCode={() => setReviewView('code')}
                  >
                    <ScriptResultPane
                      testing={testing}
                      trial={trialHere}
                      trialFailedHere={trialFailedHere}
                      trialReport={trialReport}
                      trialPreview={trialHere ? trialPreview : null}
                      fixInfoText={showingFix && fixInfo ? fixInfo.text : undefined}
                      onOpenTrialFixDialog={() => setTrialOpen(true)}
                      onRun={() => void runTrial(viewVersion, true)}
                    />
                  </ScriptReview>
                ) : step === 'review' ? (
                  <WorkbenchCodeReviewPane
                    files={files}
                    selectedFile={selectedFile}
                    selectedFilePath={selectedPath}
                    showingFix={showingFix}
                    diffBaseContent={diffBaseFile?.content}
                    codeView={codeView}
                    codeCopied={copied}
                    focusLine={focusLine}
                    changeMarkers={markers}
                    testId="script-review"
                    treeWidth="narrow"
                    onCodeViewChange={setCodeView}
                    onCopyCode={() => {
                      if (!selectedFile) return;
                      void navigator.clipboard?.writeText(selectedFile.content);
                      setCopied(true);
                      window.setTimeout(() => setCopied(false), 1500);
                    }}
                    onSelectFilePath={setSelectedPath}
                  />
                ) : null}
              </section>

              <div className="se-actions" data-testid="script-actions">
                {actionCells}
              </div>
            </main>
            <aside className="se-aside" hidden={panelHidden}>
              <ScriptMetadataSection
                packageId={packageId}
                summary={summary}
                secretsKey={secretsKey}
                generating={generating}
                origin={origin}
                originSessionExists={originSessionExists}
                runtimeLabel={runtimeLabel}
                onOpenFolder={() => {
                  if (packageId) void api.open(packageId);
                }}
                onOpenOriginSession={async (sessionId) => {
                  if (!(await confirmOwnLeave())) return;
                  onClose();
                  setActiveSession(sessionId);
                }}
              />

              <ScriptTimeline
                versions={versions}
                notes={notes}
                editing={step === 'rules'}
                disabled={generating || fixing || testing || busyVersion != null || saving}
                selected={viewVersion}
                prompt={rulePrompt}
                base={baseVersion}
                onOpen={showVersion}
                onManage={() => setVersionsOpen(true)}
                shortTime={shortTime}
              />
            </aside>
          </div>
        </TabsContent>
        <TabsContent value="data" className="flex min-h-0 flex-1 flex-col">
          <GlassDataGridPreview
            preview={lastOutput}
            isLoading={false}
            error={null}
            currentPage={1}
            onPageChange={() => undefined}
            labels={{
              loading: t('data.rawTables.editor.previewLoading'),
              empty: t('scripts.editor.noOutput'),
              total: (count) => t('data.rawTables.editor.previewTotal', { count }),
              pageSize: (count) => t('data.rawTables.editor.previewPageSize', { count }),
            }}
            edgeToEdge
            rowHeight={32}
            headerHeight={34}
          />
        </TabsContent>
        <TabsContent value="automation" className="min-h-0 flex-1 overflow-y-auto bg-surface">
          <div className="ui-group ui-form-flush bg-surface">
            <div className="ui-group-title">{t('scripts.editor.usedBy')}</div>
            {automations && automations.length === 0 ? (
              <div className="px-3 py-6 text-center text-xs text-text-muted">
                {t('scripts.editor.notUsed')}
              </div>
            ) : (
              (automations ?? []).map((automation) => (
                <RawTableConfigRow
                  key={automation.id}
                  label={
                    automation.enabled ? t('scripts.editor.enabled') : t('scripts.editor.disabled')
                  }
                >
                  <span className="ui-flush-text">
                    {automation.name}
                    {automation.lastRunAt ? ` · ${shortTime(automation.lastRunAt)}` : ''}
                  </span>
                </RawTableConfigRow>
              ))
            )}
          </div>
        </TabsContent>
        <div className={`${bottomTabBarClass} justify-between`}>
          <TabsList className={bottomTabListClass}>
            <TabsTrigger value="config" className={bottomTabTriggerClass}>
              {t('data.rawTables.editor.tabs.config')}
            </TabsTrigger>
            <TabsTrigger value="data" className={bottomTabTriggerClass} disabled={!packageId}>
              {t('data.rawTables.editor.tabs.data')}
            </TabsTrigger>
            <TabsTrigger value="automation" className={bottomTabTriggerClass} disabled={!packageId}>
              {t('data.rawTables.editor.tabs.automation')}
            </TabsTrigger>
          </TabsList>
          <div className="flex min-w-0 items-center gap-2 px-4 text-xs text-text-muted">
            <span className="truncate" data-testid="script-last-run">
              {lastRun && <Clock3 className="mr-1 inline" size={14} />}
              {lastRun}
            </span>
          </div>
        </div>
      </Tabs>

      <WorkbenchVersionsDialog<HistoryVersion>
        open={versionsOpen}
        onOpenChange={setVersionsOpen}
        versions={historyVersions}
        currentVersion={currentHistory}
        currentVersionId={viewVersion != null ? String(viewVersion) : undefined}
        loading={versionsLoading}
        deletingVersionId={deletingVersion != null ? String(deletingVersion) : null}
        publishingVersionId={busyVersion != null ? String(busyVersion) : null}
        maxWidthClassName="max-w-[820px]"
        onDelete={(version) => void deleteVersion(version.version)}
        onPublish={(version) => {
          // Use the same draft checks in both the timeline and the full dialog.
          if (
            version.status === 'draft' &&
            (scriptSnapshotKey(version) !== currentSnapshot || !trialHere?.ok || trialFailedHere)
          ) {
            setVersionsOpen(false);
            showVersion(version.version);
            return;
          }
          void publish(version.version);
        }}
        sourceOf={(version) =>
          notes[scriptSnapshotKey(version)] || t(SCRIPT_SOURCE_KEYS[version.source])
        }
        diffOf={(version) => versionDiff(version)}
        onOpen={(version) => {
          showVersion(version.version);
          setVersionsOpen(false);
        }}
      />
      {secretReview.dialog}

      {trialOpen ? (
        <RawTablePreviewDialog
          title={
            trialReport
              ? t(
                  trialSuspicious?.reason === t('fixError.userRejected')
                    ? 'fixError.userRejectedTitle'
                    : 'fixError.trialFailedTitle',
                  { version: trialVersionLabel }
                )
              : t('scripts.editor.trialTitle', {
                  version: trialVersionNumber ? `v${trialVersionNumber}` : '',
                  status: trialRecord ? t(`scripts.status.${trialRecord.status}`) : '',
                })
          }
          subtitle={
            trialReport
              ? undefined
              : trial
                ? trial.ok
                  ? t('scripts.editor.trialOk', {
                      count: trial.rows ?? 0,
                      seconds: (trial.durationMs / 1000).toFixed(1),
                    }) + (trial.installedDeps ? ` · ${t('scripts.editor.depsInstalled')}` : '')
                  : undefined
                : t('schedule.script.testing')
          }
          warnings={trial?.ok && !trialSuspicious ? trial.warnings : undefined}
          preview={
            trial?.ok && trial.columns && !trialSuspicious
              ? toPreview({
                  columns: trial.columns,
                  rows: trial.previewRows ?? [],
                  total: trial.rows ?? 0,
                })
              : null
          }
          isLoading={testing}
          error={
            trialReport ? trialReport.message : trial && !trial.ok ? (trial.error ?? '') : null
          }
          errorContent={
            trialReport ? (
              <FixErrorPanel
                report={trialReport}
                inputLabel={describeConfigInput(
                  trialFiles?.find((file) => file.path === 'config.json')?.content
                )}
                note={fixNote}
                onNoteChange={setFixNote}
                autoFixRounds={autoFixRounds}
                onAutoFixRoundsChange={setAutoFixRounds}
                onOpenLocation={(location) => {
                  setTrialOpen(false);
                  setStep('review');
                  setReviewView('code');
                  if (trialVersionNumber != null) setViewVersion(trialVersionNumber);
                  setSelectedPath(location.file);
                  setCodeView('full');
                  setFocusLine({ path: location.file, line: location.line });
                }}
                onFix={startTrialFix}
                busy={fixing}
                disabled={generating || trialVersionNumber == null}
                title={t(
                  trialSuspicious?.reason === t('fixError.userRejected')
                    ? 'fixError.userRejectedTitle'
                    : 'fixError.trialFailedTitle',
                  { version: trialVersionLabel }
                )}
                footerNote={
                  fixTarget.overwrite
                    ? t('fixError.footerOverwrite', { base: fixBaseLabel })
                    : t('fixError.footerNew', { base: fixBaseLabel, next: fixTarget.version })
                }
                t={t}
              />
            ) : undefined
          }
          currentPage={1}
          onPageChange={() => undefined}
          onClose={() => setTrialOpen(false)}
        />
      ) : null}
    </section>
  );
}
