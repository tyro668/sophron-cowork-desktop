import { FieldPreview } from './field-preview';
import { SourcePath } from './source-path';
import { getAutomationTableBindings } from '../../../shared/automation/table-bindings';
import { useNormalizerVersions } from '../../features/data/hooks/use-normalizer-versions';
import { useGenerationLog } from '../../hooks/use-generation-log';
import { formatIpcError, ipcErrorMessage } from '../../utils/ipc-error';
import { cancelledError, isCancelledError } from '../../../shared/cancel';
import { isRawTableUnavailable } from '../../../shared/contracts';
import { modesForSource } from './raw-source-detail';
import { useInlineModeChange } from './raw-source-mode-change';
import { formatDataErrorMessage } from '../../features/data/model/errors';
import { RawTableCloudSourceDialog } from './raw-table-cloud-source-dialog';
import { RawTableAutomations } from './table-automations';
import { RawTableConfigRow } from './ColumnTypeOverridesEditor';
export { RawTableConfigRow };
import {
  FixContinueActionCells,
  GenerateActionCells,
  WorkbenchStepBreadcrumb,
} from './WorkbenchActionBarCells';
import { WorkbenchCodeReviewPane } from './WorkbenchCodeReviewPane';
import { WorkbenchVersionsDialog } from './WorkbenchVersionsDialog';
import { CustomizeRulesStep } from './raw-table-editor/CustomizeRulesStep';
import { ParsingDetailSection } from './raw-table-editor/ParsingDetailSection';
import { useSecretReview } from '../secrets/secrets-ui';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  Check,
  Eye,
  EyeOff,
  FileCode2,
  History,
  PencilLine,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Table2,
  Trash2,
  TriangleAlert,
  Upload,
  Wand2,
  X,
  XCircle,
} from 'lucide-react';
import type {
  DataColumnTypeInfo,
  DataRawTable,
  DataRawSource,
  DataRawSourceBuildMode,
  DataRawSourceCreateResult,
  DataRawTableConfig,
  DataNormalizerProjectFile,
  DataRawTableNormalizerArtifactVersion,
  DataRawTableNormalizerDraftProgressEvent,
  DataRawTablePreview,
  DataRawTableProcessingConfig,
  DataRawTableSourceKind,
  DataNormalizerLanguage,
} from '../../../shared/contracts';
import { useAppStore } from '../../store';
import { GlassSelect } from '../GlassSelect';
import {
  pillAccentClass,
  pillGhostClass,
  pillPrimaryClass,
  pillSecondaryClass,
  roundIconButtonClass,
} from '../ui/pill-styles';
import { useLmbpCatalog } from '../../features/config/lmbp-catalog';
import { getAgentModelDisplayId, getAgentModelId } from '../AgentModelSelector';
import { useLeaveGuard, useRestartBlocker } from '../../utils/leave-guard';
import { useConfirmDialog } from '../ConfirmDialog';
import type { RawTableDraft } from '../../features/data/model/types';
import { dataClient } from '../../features/data/api/data-client';
import {
  RAW_TABLE_PREVIEW_PAGE_SIZE,
  RawTableStatusBadge,
  formatCloudMirrorLocation,
  formatDateTime,
  DataMoreMenu,
  getCloudMirror,
  getRawTableSourceMeta,
  bottomTabBarClass,
  bottomTabListClass,
  bottomTabTriggerClass,
  configFlushBodyClass,
} from './shared';
import { GlassDataGridPreview } from '../GlassDataGridPreview';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';
import { RawTableGenerationConsole } from './raw-table-generation-console';
import { RawTablePreviewDialog } from './raw-table-preview-dialog';
import { FixErrorPanel, type AutoFixRounds } from './fix-error-panel';
import {
  createFixLog,
  failureHistoryItem,
  historyFromLog,
  runFixFlow,
  type FixFailure,
} from './fix-error-flow';
import {
  changedFilePaths,
  evaluatePass,
  expectedColumnsFromAnalysis,
  parseErrorReport,
  predictFixDraft,
  summarizeError,
  type FixErrorReport,
} from '../../../shared/fix-error';
import {
  applyNormalizerGenerationProgress,
  createNormalizerGenerationLog,
  createNormalizerGenerationProgressId,
  getDefaultExcelRawTableConfig,
  getDefaultFolderRawTableConfig,
  getDefaultRawTableConfig,
  getRawTableDataProcessing,
  getNormalizerChangeMarkers,
  getPreferredNormalizerFilePath,
  inferNormalizerLanguageFromRulePrompt,
  isRawTableConfigEqual,
  markNormalizerGenerationCancelled,
  markNormalizerGenerationError,
  markNormalizerGenerationSuccess,
  withRawTableDataProcessing,
} from './raw-table-normalizer-utils';

import { previewJournal, previewScope, type CheckBlock } from './preview-checks';
export type RawTableEditorProps = {
  draft?: RawTableDraft;
  rawTable?: DataRawTable;
  isBusy: boolean;
  onBack: () => void;
  onRenameDraft?: (id: string, name: string) => void;
  onRenameRawTable?: (rawTable: DataRawTable, name: string) => void | Promise<void>;
  onChooseDraftSource?: (
    draft: RawTableDraft,
    sourceKind: DataRawTableSourceKind,
    config: DataRawTableConfig,
    name?: string
  ) => void | Promise<void | string | null>;
  onChooseRawTableSource?: (
    rawTable: DataRawTable,
    sourceKind: DataRawTableSourceKind,
    config: DataRawTableConfig,
    name?: string
  ) => void | Promise<void | string | null>;
  onUpdateRawTableConfig?: (
    rawTable: DataRawTable,
    config: DataRawTableConfig,
    name?: string
  ) => void | Promise<void | boolean>;
  onSyncCloudSource?: (rawTable: DataRawTable) => Promise<DataRawTable | undefined>;
  /** 刷新 a local file / folder table from its source (runs the refresh checks). */
  onRefreshSource?: (rawTable: DataRawTable) => Promise<DataRawTable | undefined>;
  /** Opens the delete confirmation (never deletes without the dialog). */
  onDelete?: (rawTable: DataRawTable) => void | Promise<void>;
  /** Tab to show first (the source wizard opens a new table on its Data tab). */
  initialViewTab?: 'config' | 'data' | 'automation';
  /** The table's source; Excel / folder sources can switch build mode (rebuild wizard). */
  rawSource?: DataRawSource | null;
  /** Enables the inline 组织方式 change; called after it was saved (tables rebuilt). */
  onBuildModeRebuilt?: (result: DataRawSourceCreateResult) => void;
};

export type RawTableCustomizeStep = 'rules' | 'generate' | 'review';

/** Electron strips error types on IPC; inspect the exact command code, not a model/code error. */
function isPreviewDenied(error: unknown): boolean {
  return /^(?:DataCommandError: )?\[SANDBOX_DENIED\]/.test(ipcErrorMessage(error));
}

function initialCustomizeStepFor(config: DataRawTableConfig): RawTableCustomizeStep {
  const processing = config.dataProcessing;
  return processing?.strategy === 'customize' && processing.artifactVersionId ? 'review' : 'rules';
}

export function RawTableEditorWorkbench({
  draft,
  rawTable,
  isBusy,
  onBack,
  onRenameDraft,
  onRenameRawTable,
  onChooseDraftSource,
  onChooseRawTableSource,
  onUpdateRawTableConfig,
  onSyncCloudSource,
  onRefreshSource,
  onDelete,
  initialViewTab,
  rawSource,
  onBuildModeRebuilt,
}: RawTableEditorProps) {
  const { t } = useTranslation();
  const { confirm, confirmDelete } = useConfirmDialog();
  const appConfig = useAppStore((state) => state.appConfig);
  const displayIds = useLmbpCatalog((state) => state.displayIds);
  const targetId = draft?.id ?? rawTable?.id ?? '';
  const initialName = draft?.name ?? rawTable?.name ?? '';
  const savedCloudSource = getCloudMirror(rawTable);
  const initialSourceKind = savedCloudSource ? 'cloud' : (rawTable?.sourceKind ?? 'excel');
  const initialConfig = useMemo<DataRawTableConfig>(
    () =>
      savedCloudSource
        ? {
            sourceKind: 'cloud',
            cloudMirror: savedCloudSource,
            dataProcessing: rawTable?.inputConfig.dataProcessing,
          }
        : (rawTable?.inputConfig ?? getDefaultRawTableConfig(initialSourceKind)),
    [rawTable?.inputConfig, savedCloudSource, initialSourceKind]
  );
  // Keyed on serialized content, not object identity: a rawTable refetch after a
  // failed save produces an equal config object, and must not reset in-progress
  // edits (an unpublished customize draft lives in localConfig).
  const initialConfigKey = useMemo(() => JSON.stringify(initialConfig), [initialConfig]);
  const [localName, setLocalName] = useState(initialName);
  const [isNameEditing, setIsNameEditing] = useState(false);
  const [localSourceKind, setLocalSourceKind] = useState<DataRawTableSourceKind>(initialSourceKind);
  const [localConfig, setLocalConfig] = useState<DataRawTableConfig>(initialConfig);

  const [previewOnly, setPreviewOnly] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const modeChange = useInlineModeChange(rawSource, (result) => onBuildModeRebuilt?.(result));
  const changingMode = modeChange.pending !== null;
  const [activeViewTab, setActiveViewTab] = useState<'config' | 'data' | 'automation'>(
    initialViewTab ?? 'config'
  );
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const updatesFile = Boolean(rawTable?.sourceId && !savedCloudSource && onRefreshSource);
  const [triggerCount, setTriggerCount] = useState<number | null>(null);
  useEffect(() => {
    if (!updatesFile || previewOnly || activeViewTab !== 'data') return;
    let active = true;
    setTriggerCount(null);
    void dataClient
      .listAutomations({ status: 'all' })
      .then(({ automations }) => {
        if (active)
          setTriggerCount(
            automations.filter(
              (task) =>
                task.enabled &&
                task.status !== 'paused' &&
                getAutomationTableBindings(task).some(
                  (binding) =>
                    binding.kind === 'raw' &&
                    binding.tableId === rawTable?.id &&
                    binding.runOnChange
                )
            ).length
          );
      })
      .catch(() => {
        if (active) setTriggerCount(null);
      });
    return () => {
      active = false;
    };
  }, [previewOnly, updatesFile, activeViewTab, rawTable?.id]);
  // Import / source-change failure, shown inline under the source row (B11).
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [previewData, setPreviewData] = useState<DataRawTablePreview | null>(null);
  const [previewPage, setPreviewPage] = useState(1);
  const [customizeGenerating, setCustomizeGenerating] = useState(false);
  const secretReview = useSecretReview();
  const {
    generationLog,
    logRef: generationLogRef,
    start: startLog,
    flush: flushGenerationLog,
    schedule: scheduleGenerationLogFlush,
  } = useGenerationLog(50);
  const [codeCopied, setCodeCopied] = useState(false);
  const [customizeVersionActionId, setCustomizeVersionActionId] = useState<string | null>(null);
  const [deletingNormalizerVersionId, setDeletingNormalizerVersionId] = useState<string | null>(
    null
  );
  const [customizeGenerationError, setCustomizeGenerationError] = useState<string | null>(null);
  const [customizeModelMenuOpen, setCustomizeModelMenuOpen] = useState(false);
  const [customizeStep, setCustomizeStep] = useState<RawTableCustomizeStep>(() =>
    initialCustomizeStepFor(initialConfig)
  );
  const [versionsDialogOpen, setVersionsDialogOpen] = useState(false);
  const [selectedNormalizerFilePath, setSelectedNormalizerFilePath] = useState('');
  // 报错修复: which version the last preview ran, how long it took, a 通过但结果异常 verdict,
  // the panel inputs, and the result of the last fix turn (for the 差异 view and step bar).
  const [previewRun, setPreviewRun] = useState<{
    versionId: string;
    durationMs: number;
    suspicious?: { reason: string; sample: string };
  } | null>(null);
  const [fixNote, setFixNote] = useState('');
  const [autoFixRounds, setAutoFixRounds] = useState<AutoFixRounds>(0);
  const [fixing, setFixing] = useState(false);
  const [fixInfo, setFixInfo] = useState<{
    versionId: string;
    version: number;
    rounds: number;
    passed: boolean;
    text: string;
    baseFiles: DataNormalizerProjectFile[];
  } | null>(null);
  const [codeView, setCodeView] = useState<'diff' | 'full'>('full');
  const [focusLine, setFocusLine] = useState<{ path: string; line: number } | null>(null);
  const [continueText, setContinueText] = useState('');
  const lastFixFailureRef = useRef<FixFailure | null>(null);
  // 补充 notes and follow-up requests from earlier fix turns on this draft: each turn resends
  // them (oldest first) so a later request does not undo an earlier fix.
  const fixNotesRef = useRef<string[]>([]);
  /** progressId of the running generation / fix agent, for 取消. */
  const activeAgentProgressRef = useRef<string | null>(null);
  /** 取消 clicked during the current generation / fix turn. */
  const cancelRequestedRef = useRef(false);
  const nameBeforeEdit = useRef('');
  const previewRequest = useRef(0);
  const previewSource = useRef<{ id: string; path: string; config: DataRawTableConfig } | null>(
    null
  );
  const refreshRequest = useRef(0);
  const sourceRequest = useRef(0);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  // Last customize config seen while editing — restored when the strategy
  // select toggles back to 自定义, so the generated-draft linkage survives
  // accidental switches and failed saves.
  const customizeDraftBackupRef = useRef<Extract<
    DataRawTableProcessingConfig,
    { strategy: 'customize' }
  > | null>(null);
  const autoPreviewArmed = useRef(false);
  const lastSourcePath = useRef<string | null>(rawTable?.sourcePath ?? null);
  const trimmedName = localName.trim();
  const isConfigured = Boolean(rawTable);
  const cloudMirror =
    localConfig.sourceKind === 'cloud' && localConfig.cloudMirror.tableId
      ? localConfig.cloudMirror
      : undefined;
  const [cloudSourceDialogOpen, setCloudSourceDialogOpen] = useState(false);
  const localFileSource =
    rawTable && !savedCloudSource && localSourceKind === initialSourceKind
      ? rawTable.sourcePath
      : undefined;
  const [cloudSyncBusy, setCloudSyncBusy] = useState(false);
  const sourceMeta = getRawTableSourceMeta(localSourceKind);
  const SourceIcon = sourceMeta.Icon;
  const excelConfig =
    localConfig.sourceKind === 'excel' ? localConfig : getDefaultExcelRawTableConfig();
  const folderConfig =
    localConfig.sourceKind === 'folder' ? localConfig : getDefaultFolderRawTableConfig();
  const dataProcessing = getRawTableDataProcessing(localConfig);
  const normalizerLanguage: DataNormalizerLanguage =
    dataProcessing.strategy === 'customize'
      ? inferNormalizerLanguageFromRulePrompt(dataProcessing.rulePrompt)
      : 'python';
  const hasNameChanges = Boolean(rawTable && trimmedName && trimmedName !== rawTable.name);
  const canSaveConfig =
    Boolean(rawTable) &&
    localSourceKind === initialSourceKind &&
    !isRawTableConfigEqual(localConfig, rawTable?.inputConfig);
  const hasUnsavedWork = Boolean(draft ? false : hasNameChanges || canSaveConfig);
  const canPreview = Boolean(
    rawTable &&
    localSourceKind === initialSourceKind &&
    !isBusy &&
    dataClient.has('previewRawTableSource')
  );
  const canGenerateCustomizeDraft = Boolean(
    rawTable &&
    dataProcessing.strategy === 'customize' &&
    dataProcessing.rulePrompt.trim() &&
    !customizeGenerating
  );
  const customizeArtifactId =
    dataProcessing.strategy === 'customize' ? dataProcessing.artifactId : undefined;
  const { normalizerVersions, normalizerVersionsLoading, refreshNormalizerVersions } =
    useNormalizerVersions(customizeArtifactId, setCustomizeGenerationError);
  const currentNormalizerVersion =
    dataProcessing.strategy === 'customize'
      ? normalizerVersions.find((version) => version.id === dataProcessing.artifactVersionId)
      : undefined;
  const customizeArtifactVersionId =
    dataProcessing.strategy === 'customize' ? dataProcessing.artifactVersionId : undefined;
  const [, refreshChecks] = useState(0);
  const [storageError, setStorageError] = useState(false);
  const scopeFor = useCallback(
    (version?: DataRawTableNormalizerArtifactVersion) =>
      previewScope(rawTable?.sourcePath ?? '', localSourceKind, localConfig, version),
    [rawTable?.sourcePath, localConfig, localSourceKind]
  );
  const currentScope = useMemo(
    () => scopeFor(currentNormalizerVersion),
    [scopeFor, currentNormalizerVersion]
  );
  // A→B→A must not revive an in-flight run started in the first A.
  const identity = useMemo(
    () => ({ targetId, customizeArtifactVersionId, currentScope }),
    [targetId, customizeArtifactVersionId, currentScope]
  );
  const activeCheck = useRef<typeof identity | null>(null);
  useLayoutEffect(() => {
    activeCheck.current = identity;
    const changed = () => refreshChecks((n) => n + 1);
    window.addEventListener('storage', changed);
    return () => {
      activeCheck.current = null;
      window.removeEventListener('storage', changed);
    };
  }, [identity]);
  const blockedVersions = (() => {
    const blocks = new Map<string, CheckBlock>();
    const check = (id: string, scope: string) => {
      const reason = storageError ? 'storage' : previewJournal(targetId, id).block(scope);
      if (reason) blocks.set(id, reason);
    };
    if (customizeArtifactVersionId) check(customizeArtifactVersionId, currentScope);
    if (versionsDialogOpen)
      for (const version of normalizerVersions)
        if (version.id !== customizeArtifactVersionId) check(version.id, scopeFor(version));
    return blocks;
  })();
  const checkBlock = customizeArtifactVersionId
    ? blockedVersions.get(customizeArtifactVersionId)
    : undefined;
  const recordCheck = (id: string, reason: 'denied' | 'failed') => {
    if (activeCheck.current !== identity) return;
    if (!previewJournal(targetId, id).start(currentScope, reason)) setStorageError(true);
    refreshChecks((n) => n + 1);
  };
  const canSave = Boolean(
    rawTable &&
    trimmedName &&
    !isBusy &&
    !customizeGenerating &&
    !fixing &&
    !checkBlock &&
    (hasNameChanges || canSaveConfig)
  );
  const normalizerProjectFiles = useMemo(() => {
    if (dataProcessing.strategy !== 'customize') return [];
    // Code is read from the normalizer's git repo (via the version list), never from config.
    return currentNormalizerVersion?.files ?? [];
  }, [currentNormalizerVersion, dataProcessing]);
  const showingFix = Boolean(
    fixInfo && currentNormalizerVersion && currentNormalizerVersion.id === fixInfo.versionId
  );
  const normalizerChangeMarkers = useMemo(
    () =>
      showingFix && fixInfo && currentNormalizerVersion
        ? // After an AI 修复 the markers show what this fix changed against the version it edited.
          Object.fromEntries(
            changedFilePaths(fixInfo.baseFiles, currentNormalizerVersion.files).map((path) => [
              path,
              fixInfo.baseFiles.some((file) => file.path === path)
                ? t('scripts.editor.markerModified')
                : t('scripts.editor.markerAdded'),
            ])
          )
        : getNormalizerChangeMarkers(
            currentNormalizerVersion,
            normalizerVersions.find((version) => version.status === 'published'),
            {
              modified: t('scripts.editor.markerModified'),
              added: t('scripts.editor.markerAdded'),
            }
          ),
    [currentNormalizerVersion, fixInfo, normalizerVersions, showingFix, t]
  );
  const normalizerProjectFileSignature = useMemo(
    () => normalizerProjectFiles.map((file) => file.path).join('\n'),
    [normalizerProjectFiles]
  );
  const selectedNormalizerFile = useMemo(() => {
    if (normalizerProjectFiles.length === 0) return undefined;
    return (
      normalizerProjectFiles.find((file) => file.path === selectedNormalizerFilePath) ??
      normalizerProjectFiles.find(
        (file) =>
          file.path === getPreferredNormalizerFilePath(normalizerProjectFiles, normalizerLanguage)
      ) ??
      normalizerProjectFiles[0]
    );
  }, [normalizerLanguage, normalizerProjectFiles, selectedNormalizerFilePath]);

  useEffect(() => {
    const persistedConfig = JSON.parse(initialConfigKey) as DataRawTableConfig;
    // A refresh can load the new source before the parent commits that same record.
    // Invalidate stale replies, not the pending or completed preview for this exact update.
    const current = previewSource.current;
    if (
      !current ||
      current.id !== targetId ||
      current.path !== rawTable?.sourcePath ||
      !isRawTableConfigEqual(current.config, persistedConfig)
    ) {
      previewRequest.current++;
      previewSource.current = null;
      setPreviewLoading(false);
      setPreviewData(null);
      setPreviewError(null);
      setPreviewPage(1);
    }
    activeAgentProgressRef.current = null;
    setFixing(false);
    setLocalName(initialName);
    setIsNameEditing(false);
    setLocalSourceKind(initialSourceKind);
    setLocalConfig(persistedConfig);
    customizeDraftBackupRef.current =
      persistedConfig.dataProcessing?.strategy === 'customize'
        ? persistedConfig.dataProcessing
        : null;
    setCustomizeGenerationError(null);
    startLog(null);
    setCustomizeGenerating(false);
    setCodeCopied(false);
    setCustomizeVersionActionId(null);
    setDeletingNormalizerVersionId(null);
    setCustomizeStep(initialCustomizeStepFor(persistedConfig));
    setVersionsDialogOpen(false);
    setSelectedNormalizerFilePath('');
    setPreviewRun(null);
  }, [initialConfigKey, initialName, initialSourceKind, targetId, startLog, rawTable?.sourcePath]);

  const initialViewTabRef = useRef(initialViewTab);
  useEffect(() => {
    setPreviewOnly(false);
    sourceRequest.current++;
    refreshRequest.current++;
    setSourceError(null);
    setCloudSyncBusy(false);
    if (initialViewTabRef.current === 'data' && rawTable) {
      // Opened from the source wizard's "打开数据页": show the data tab with page 1 loaded.
      void previewRawTableRef.current();
    } else {
      setActiveViewTab('config');
    }
    initialViewTabRef.current = undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetId]);

  useEffect(() => {
    if (!isNameEditing) return;
    nameInputRef.current?.focus();
    nameInputRef.current?.select();
  }, [isNameEditing]);

  useEffect(() => {
    if (dataProcessing.strategy === 'customize') {
      customizeDraftBackupRef.current = dataProcessing;
    }
  }, [dataProcessing]);

  useEffect(() => {
    const preferredPath = getPreferredNormalizerFilePath(
      normalizerProjectFiles,
      normalizerLanguage
    );
    setSelectedNormalizerFilePath((current) => {
      if (current && normalizerProjectFiles.some((file) => file.path === current)) {
        return current;
      }
      return preferredPath;
    });
  }, [normalizerLanguage, normalizerProjectFileSignature, normalizerProjectFiles]);

  // Reads the real materialized column list from the source file on demand —
  // forced to the auto strategy so names reflect the raw source, not
  // normalizer output. Triggered by the column-type editor's picker button.
  const loadSourceColumns = useCallback(async (): Promise<DataColumnTypeInfo[]> => {
    if (!rawTable || !dataClient.has('previewRawTableSource')) return [];
    const preview = await dataClient.previewRawTableSource({
      filePath: rawTable.sourcePath,
      sourceKind: localSourceKind,
      config: { ...localConfig, dataProcessing: { strategy: 'auto' } } as DataRawTableConfig,
      limit: 1,
      offset: 0,
    });
    if (preview.columnTypes && preview.columnTypes.length > 0) {
      return preview.columnTypes;
    }
    return preview.columns.map((name) => ({ name, type: 'text' as const, storageType: '' }));
  }, [rawTable, localSourceKind, localConfig]);

  const handleNameChange = (value: string) => {
    setLocalName(value);
    if (draft && onRenameDraft) {
      onRenameDraft(draft.id, value);
    }
  };

  const chooseSource = (sourceKind: DataRawTableSourceKind, config = localConfig) => {
    const nextConfig =
      config.sourceKind === sourceKind ? config : getDefaultRawTableConfig(sourceKind);
    autoPreviewArmed.current = true;
    setSourceError(null);
    const request = ++sourceRequest.current;
    const pending =
      draft && onChooseDraftSource
        ? onChooseDraftSource(draft, sourceKind, nextConfig, localName)
        : rawTable && onChooseRawTableSource
          ? onChooseRawTableSource(rawTable, sourceKind, nextConfig, localName)
          : undefined;
    const failed = (message: string) => {
      if (request !== sourceRequest.current) return;
      autoPreviewArmed.current = false;
      setSourceError(message);
    };
    void Promise.resolve(pending).then(
      (result) => {
        if (typeof result === 'string' && result) failed(result);
      },
      (error) => failed(formatDataErrorMessage(error, t))
    );
  };

  const handleSourceKindChange = (sourceKind: DataRawTableSourceKind) => {
    const nextConfig =
      sourceKind === initialSourceKind ? initialConfig : getDefaultRawTableConfig(sourceKind);
    setLocalSourceKind(sourceKind);
    setLocalConfig(nextConfig);
  };

  const updateConfig = (config: DataRawTableConfig) => {
    setLocalConfig(config);
  };

  const updateDataProcessing = useCallback(
    (dataProcessing: DataRawTableProcessingConfig) => {
      setLocalConfig(withRawTableDataProcessing(localConfig, dataProcessing));
    },
    [localConfig]
  );

  const customizeSelectedSkillNames = useMemo(() => {
    if (dataProcessing.strategy !== 'customize') return [];
    return Array.isArray(dataProcessing.selectedSkillNames)
      ? dataProcessing.selectedSkillNames.filter((name): name is string => typeof name === 'string')
      : [];
  }, [dataProcessing]);

  const selectedCustomizeModelConfigSetId =
    dataProcessing.strategy === 'customize' &&
    typeof dataProcessing.modelConfigSetId === 'string' &&
    dataProcessing.modelConfigSetId.trim()
      ? dataProcessing.modelConfigSetId
      : appConfig?.activeConfigSetId;

  const patchCustomizeDataProcessing = useCallback(
    (patch: Partial<Extract<DataRawTableProcessingConfig, { strategy: 'customize' }>>) => {
      if (dataProcessing.strategy !== 'customize') return;
      updateDataProcessing({
        ...dataProcessing,
        ...patch,
      });
    },
    [dataProcessing, updateDataProcessing]
  );

  // No second execution or repair from this request. Leave the saved project open for an
  // explicit retry of this exact version, never the stale error/report from an older run.
  const stopDeniedPreview = (versionId: string, persist = true) => {
    if (persist) recordCheck(versionId, 'denied');
    setPreviewOpen(false);
    setPreviewRun(null);
    setPreviewData(null);
    setPreviewError(null);
    setFixInfo(null);
    lastFixFailureRef.current = null;
    setCustomizeStep('review');
  };

  // Progress deltas arrive per token — buffer them in the mutable log ref and
  // flush snapshots at ~20fps so the console repaints smoothly instead of
  // re-rendering once per IPC event.
  const generateCustomizeDraft = async () => {
    if (dataProcessing.strategy !== 'customize') return;
    const rawRulePrompt = dataProcessing.rulePrompt.trim();
    if (!rawRulePrompt || !rawTable) {
      return;
    }
    // Key-like strings are confirmed as secrets first; the model only sees ${SECRET:NAME}.
    const reviewed = await secretReview.review(rawRulePrompt);
    if (!reviewed) return;
    const rulePrompt = reviewed.text;
    setCustomizeStep('generate');
    const log = createNormalizerGenerationLog({
      rawTableName: rawTable.name,
      sourceKind: localSourceKind,
      language: normalizerLanguage,
      rulePrompt,
      t,
    });
    startLog(log);
    setCustomizeGenerating(true);
    fixNotesRef.current = [];
    setCustomizeGenerationError(null);
    const progressId = createNormalizerGenerationProgressId();
    activeAgentProgressRef.current = progressId;
    cancelRequestedRef.current = false;
    const stopped = () =>
      cancelRequestedRef.current || activeAgentProgressRef.current !== progressId;
    const unsubscribeProgress = dataClient.onRawTableNormalizerDraftProgress(
      (event: DataRawTableNormalizerDraftProgressEvent) => {
        if (event.progressId !== progressId || stopped()) return;
        if (typeof event.text !== 'string' || event.text.length === 0) return;
        applyNormalizerGenerationProgress(log, event);
        scheduleGenerationLogFlush();
      }
    );
    try {
      const result = await dataClient.generateRawTableNormalizerDraft({
        artifactId: dataProcessing.artifactId,
        name: `${rawTable.name} normalizer`,
        sourcePath: rawTable.sourcePath,
        sourceKind: localSourceKind,
        config: localConfig,
        rulePrompt,
        selectedSkillNames: customizeSelectedSkillNames,
        modelConfigSetId: selectedCustomizeModelConfigSetId,
        model: getAgentModelId(appConfig, selectedCustomizeModelConfigSetId),
        primaryLanguage: normalizerLanguage,
        progressId,
        secrets: reviewed.secrets,
        secretsReviewed: reviewed.secretsReviewed,
      });
      if (stopped()) throw cancelledError();
      updateDataProcessing({
        ...dataProcessing,
        rulePrompt: result.version.rulePrompt,
        artifactId: result.artifact.id,
        artifactVersionId: result.version.id,
        artifactVersionStatus: result.version.status,
        fileTreeHash: result.version.fileTreeHash,
        dependencyLockHash: result.version.dependencyLockHash ?? undefined,
        runtime: result.version.runtime,
        entrypoint: result.version.entrypoint,
        dependencyPrepare: result.version.dependencyPrepare,
        sourceSummaryHash: result.version.sourceSummaryHash ?? result.summary.hash,
      });
      setSelectedNormalizerFilePath(
        getPreferredNormalizerFilePath(result.version.files, result.version.runtime.language)
      );
      void refreshNormalizerVersions(result.artifact.id);
      if (result.previewDenied) {
        stopDeniedPreview(result.version.id);
        markNormalizerGenerationCancelled(log, t('data.rawTables.editor.previewDenied'));
        return;
      }
      markNormalizerGenerationSuccess(log, {
        versionNumber: result.version.version,
        files: result.version.files,
        t,
      });
      setCustomizeStep('review');
    } catch (err) {
      if (activeAgentProgressRef.current !== progressId) return;
      if (cancelRequestedRef.current || isCancelledError(err)) {
        markNormalizerGenerationCancelled(log, t('fixError.cancelled'));
        return;
      }
      const message = formatIpcError(err, String(err));
      setCustomizeGenerationError(message);
      markNormalizerGenerationError(log, message);
    } finally {
      unsubscribeProgress?.();
      if (activeAgentProgressRef.current === progressId) {
        activeAgentProgressRef.current = null;
        setCustomizeGenerating(false);
        flushGenerationLog();
      }
    }
  };

  const cancelNormalizerAgent = () => {
    const progressId = activeAgentProgressRef.current;
    if (!progressId || cancelRequestedRef.current) return;
    cancelRequestedRef.current = true;
    void dataClient.cancelRawTableNormalizerDraft(progressId).catch(() => undefined);
  };

  const previewVersion = previewRun
    ? normalizerVersions.find((version) => version.id === previewRun.versionId)
    : undefined;
  const previewVersionLabel = previewVersion
    ? t(
        previewVersion.status === 'published'
          ? 'fixError.baseLabelPublished'
          : 'fixError.baseLabelDraft',
        { version: previewVersion.version }
      )
    : '';
  const normalizerReport = useMemo((): FixErrorReport | null => {
    if (!previewRun || previewLoading) return null;
    if (previewRun.suspicious)
      return {
        ...parseErrorReport({
          error: previewRun.suspicious.reason,
          durationMs: previewRun.durationMs,
        }),
        message: previewRun.suspicious.reason,
        traceback: previewRun.suspicious.sample,
        exitCode: 0,
      };
    if (!previewError) return null;
    return parseErrorReport(
      { error: previewError, durationMs: previewRun.durationMs },
      previewVersion?.files.map((file) => file.path)
    );
  }, [previewError, previewLoading, previewRun, previewVersion]);
  const previewFailedHere = Boolean(
    normalizerReport && previewRun && previewRun.versionId === customizeArtifactVersionId
  );
  const normalizerFixTarget = predictFixDraft(normalizerVersions);
  const sourceInputLabel = rawTable
    ? [
        rawTable.sourcePath.split(/[\\/]/).filter(Boolean).pop() ?? rawTable.sourcePath,
        localSourceKind === 'excel'
          ? 'Excel'
          : localSourceKind === 'folder'
            ? t('data.rawTables.editor.sourceKindFolder')
            : localSourceKind.toUpperCase(),
      ].join(' · ')
    : '';
  /** 数据异常 → 交给 AI 修复: open the fix panel on the published version with the refresh reason. */
  const openHealthFix = (reason: string) => {
    if (dataProcessing.strategy !== 'customize' || !dataProcessing.artifactVersionId) return;
    setPreviewData(null);
    setPreviewError(null);
    recordCheck(dataProcessing.artifactVersionId, 'failed');
    setPreviewRun({
      versionId: dataProcessing.artifactVersionId,
      durationMs: 0,
      suspicious: { reason: t('data.rawTables.refreshCheckFailed', { reason }), sample: '' },
    });
    setPreviewOpen(true);
  };
  const scriptPackageOfTable = rawTable
    ? (/[\\/]scripts[\\/]([^\\/]+)[\\/]\.sophron[\\/]output\.csv$/.exec(rawTable.sourcePath)?.[1] ??
      null)
    : null;
  const startPreviewFix = () => {
    if (!normalizerReport || !previewRun) return;
    void startNormalizerFix({
      failure: {
        message: normalizerReport.message,
        error: previewRun.suspicious
          ? `${previewRun.suspicious.reason}\n${previewRun.suspicious.sample}`
          : (previewError ?? ''),
        durationMs: previewRun.durationMs,
      },
      report: normalizerReport,
      note: fixNote,
      maxRounds: Math.max(1, autoFixRounds),
      baseVersionId: previewRun.versionId,
    });
  };
  const sendNormalizerContinue = () => {
    const text = continueText.trim();
    if (!text || !fixInfo) return;
    const failure = lastFixFailureRef.current ?? {
      message: t('fixError.continueNoError'),
      error: t('fixError.continueNoError'),
    };
    setContinueText('');
    void startNormalizerFix({
      failure,
      report: parseErrorReport({ error: failure.error, log: failure.log }),
      request: text,
      maxRounds: Math.max(1, autoFixRounds),
      baseVersionId: fixInfo.versionId,
    });
  };

  const saveRawTable = () => {
    if (
      !rawTable ||
      !canSave ||
      (customizeArtifactVersionId &&
        previewJournal(targetId, customizeArtifactVersionId).block(currentScope))
    )
      return;
    setCustomizeGenerationError(null);
    if (canSaveConfig && onUpdateRawTableConfig) {
      // A customize config backed by an unpublished draft cannot reimport — the
      // server rejects it. Fail fast with a localized hint and route the user
      // to the versions tab where publishing lives, instead of wiping state.
      if (
        dataProcessing.strategy === 'customize' &&
        dataProcessing.artifactVersionStatus !== 'published'
      ) {
        // 保存 = 确认使用 the draft the table points at (publish it, then reimport).
        const versionId = dataProcessing.artifactVersionId;
        const artifactId = dataProcessing.artifactId;
        void (async () => {
          const version =
            currentNormalizerVersion ??
            (versionId && artifactId
              ? (
                  await dataClient
                    .listRawTableNormalizerVersions({ artifactId })
                    .catch(() => ({ versions: [] }))
                ).versions.find((item) => item.id === versionId)
              : undefined);
          if (version) {
            await applyNormalizerVersion(version, { keepRule: true });
            return;
          }
          setCustomizeGenerationError(t('data.rawTables.editor.saveRequiresPublishedVersion'));
          setCustomizeStep('review');
        })();
        return;
      }
      void onUpdateRawTableConfig(rawTable, localConfig, localName);
      return;
    }
    if (hasNameChanges && onRenameRawTable) {
      void onRenameRawTable(rawTable, localName);
    }
  };

  const leaveBusy = customizeGenerating || fixing;
  // The data page stays mounted while hidden; only ask while it is the page on screen.
  const dataPageVisible = useAppStore((s) => s.mainView === 'data' && !s.showSettings);
  useRestartBlocker(Boolean(draft));
  const confirmOwnLeave = useLeaveGuard(
    hasUnsavedWork || leaveBusy,
    () =>
      confirm({
        title: t('data.rawTables.editor.leaveTitle'),
        message: t(
          leaveBusy
            ? 'data.rawTables.editor.leaveBusyMessage'
            : 'data.rawTables.editor.leaveMessage'
        ),
        confirmLabel: t('data.editor.leaveWithoutSaving'),
        cancelLabel: t('common.cancel'),
      }),
    {
      active: dataPageVisible,
      // 放弃修改 from the sidebar: the result would not be applied anyway, so stop the AI run
      // and close the editor instead of keeping the discarded edits around on the hidden page.
      onDiscard: () => {
        if (leaveBusy) cancelNormalizerAgent();
        onBack();
      },
    }
  );
  const handleBack = async () => {
    if (await confirmOwnLeave()) onBack();
  };

  const loadPreviewPage = async (page: number, source = rawTable, config = localConfig) => {
    if (!source || !dataClient.has('previewRawTableSource')) return;
    const request = ++previewRequest.current;
    previewSource.current = { id: source.id, path: source.sourcePath, config };
    setPreviewLoading(true);
    setPreviewError(null);
    setPreviewPage(page);
    try {
      // 数据异常: the table kept the previous rows — show those, not the broken source file.
      if (
        source.health &&
        dataClient.has('previewRawTable') &&
        isRawTableConfigEqual(config, source.inputConfig)
      ) {
        const stored = await dataClient.previewRawTable({
          id: source.id,
          limit: RAW_TABLE_PREVIEW_PAGE_SIZE,
          offset: (page - 1) * RAW_TABLE_PREVIEW_PAGE_SIZE,
        });
        if (request === previewRequest.current) setPreviewData(stored);
        return;
      }
      const nextPreview = await dataClient.previewRawTableSource({
        filePath: source.sourcePath,
        sourceKind: config.sourceKind,
        config,
        limit: RAW_TABLE_PREVIEW_PAGE_SIZE,
        offset: (page - 1) * RAW_TABLE_PREVIEW_PAGE_SIZE,
      });
      if (request === previewRequest.current) setPreviewData(nextPreview);
    } catch (err) {
      if (request === previewRequest.current) setPreviewError(formatDataErrorMessage(err, t));
    } finally {
      if (request === previewRequest.current) setPreviewLoading(false);
    }
  };

  const refreshData = async () => {
    const request = ++refreshRequest.current;
    if (rawTable && !savedCloudSource && rawTable.sourceId && onRefreshSource) {
      setCloudSyncBusy(true);
      setPreviewError(null);
      try {
        const refreshed = await onRefreshSource(rawTable);
        if (request === refreshRequest.current) await loadPreviewPage(1, refreshed ?? rawTable);
      } catch (error) {
        if (request === refreshRequest.current) setPreviewError(formatDataErrorMessage(error, t));
      } finally {
        if (request === refreshRequest.current) setCloudSyncBusy(false);
      }
      return;
    }
    if (!rawTable || !savedCloudSource || !onSyncCloudSource) {
      await loadPreviewPage(previewPage);
      return;
    }
    setCloudSyncBusy(true);
    setPreviewError(null);
    try {
      const refreshed = await onSyncCloudSource(rawTable);
      if (request === refreshRequest.current && refreshed) {
        await loadPreviewPage(1, refreshed, refreshed.inputConfig);
      }
    } catch (error) {
      if (request === refreshRequest.current) setPreviewError(formatDataErrorMessage(error, t));
    } finally {
      if (request === refreshRequest.current) setCloudSyncBusy(false);
    }
  };

  // The data tab is the preview surface — open it and load page 1.
  const previewRawTable = async () => {
    setActiveViewTab('data');
    setPreviewData(null);
    await loadPreviewPage(1);
  };

  // Header preview toggle: enter preview (data tab + reload) or exit back to
  // the config tab.
  const handlePreviewToggle = async () => {
    if (activeViewTab === 'data') {
      setPreviewOnly(false);
      setActiveViewTab('config');
      return;
    }
    setPreviewOnly(true);
    await previewRawTable();
  };

  const previewRawTableRef = useRef(previewRawTable);
  previewRawTableRef.current = previewRawTable;

  // Switching to another draft/rawTable drops a pending auto-preview. A
  // draft→rawTable transition is the import completing — keep it armed so the
  // newly materialized source still previews.
  const prevTargetRef = useRef({ draftId: draft?.id ?? null, rawTableId: rawTable?.id ?? null });
  useEffect(() => {
    const prev = prevTargetRef.current;
    const next = { draftId: draft?.id ?? null, rawTableId: rawTable?.id ?? null };
    prevTargetRef.current = next;
    const draftImported = Boolean(prev.draftId && next.rawTableId && !next.draftId);
    if (!draftImported && (prev.draftId !== next.draftId || prev.rawTableId !== next.rawTableId)) {
      autoPreviewArmed.current = false;
    }
  }, [draft?.id, rawTable?.id]);

  // After the user picks a file/folder, automatically open the sample preview
  // (inferred column types + errors) once the imported/updated rawTable lands.
  useEffect(() => {
    const path = rawTable?.sourcePath ?? null;
    const changed = path !== lastSourcePath.current;
    lastSourcePath.current = path;
    if (autoPreviewArmed.current && path && changed) {
      autoPreviewArmed.current = false;
      void previewRawTableRef.current();
    }
  }, [rawTable?.sourcePath]);

  /** Pass check on a normalizer preview: 通过但结果异常 (missing / all-empty columns, 0 行) fails. */
  const judgeNormalizerPreview = (
    preview: DataRawTablePreview,
    files: DataNormalizerProjectFile[] | undefined
  ) => {
    const verdict =
      preview.totalRows === 0 && preview.columns.length > 0
        ? { ok: false, reason: t('fixError.emptyOutput') }
        : evaluatePass({
            ok: true,
            columns: preview.columns,
            rows: preview.rows,
            totalRows: preview.totalRows,
            expectedColumns: expectedColumnsFromAnalysis(
              files?.find((file) => file.path === 'docs/source-structure-analysis.json')?.content
            ),
          });
    if (verdict.ok) return null;
    const head = preview.columns.join(',');
    const lines = preview.rows
      .slice(0, 5)
      .map((row) => preview.columns.map((column) => String(row[column] ?? '')).join(','));
    return {
      reason: verdict.reason ?? '',
      sample: `${t('data.rawTables.outputPreviewWithRows', { count: preview.totalRows })}\n${[head, ...lines].join('\n')}`,
    };
  };

  const previewCustomizeDraft = async (page = 1) => {
    if (dataProcessing.strategy !== 'customize' || !dataProcessing.artifactVersionId || !rawTable) {
      return;
    }
    if (previewLoading || activeCheck.current !== identity) return;
    const versionId = dataProcessing.artifactVersionId;
    const journal = previewJournal(targetId, versionId);
    const ticket = page === 1 ? journal.start(currentScope) : null;
    if (page === 1 && !ticket) {
      setStorageError(true);
      return;
    }
    setStorageError(false);
    refreshChecks((n) => n + 1);
    setPreviewOpen(true);
    setPreviewLoading(true);
    setPreviewError(null);
    setPreviewData(null);
    setPreviewPage(page);
    if (page === 1) setPreviewRun(null);
    const startedAt = Date.now();
    try {
      const result = await dataClient.previewRawTableNormalizerVersion({
        versionId,
        sourcePath: rawTable.sourcePath,
        sourceKind: localSourceKind,
        config: localConfig,
        prepareDependencies: true,
        limit: RAW_TABLE_PREVIEW_PAGE_SIZE,
        offset: (page - 1) * RAW_TABLE_PREVIEW_PAGE_SIZE,
      });

      if (activeCheck.current !== identity) return;
      setPreviewData(result.preview);
      if (ticket) {
        const suspicious = judgeNormalizerPreview(
          result.preview,
          normalizerVersions.find((version) => version.id === versionId)?.files
        );
        if (!journal.finish(ticket, suspicious ? 'failed' : 'passed')) {
          setPreviewData(null);
          setPreviewOpen(false);
          refreshChecks((n) => n + 1);
          return;
        }
        refreshChecks((n) => n + 1);
        setPreviewRun({
          versionId,
          durationMs: Date.now() - startedAt,
          suspicious: suspicious ?? undefined,
        });
      }
    } catch (err) {
      if (activeCheck.current !== identity) return;
      const reason = isPreviewDenied(err) ? 'denied' : 'failed';
      if (ticket) {
        const saved = journal.finish(ticket, reason);
        refreshChecks((n) => n + 1);
        if (!saved) return;
      } else recordCheck(versionId, reason);
      if (reason === 'denied') {
        stopDeniedPreview(versionId, false);
        return;
      }
      // Keep the raw message: the 报错 panel strips the IPC prefix and absolute paths itself.
      setPreviewError(formatDataErrorMessage(err, t));
      setPreviewRun({ versionId, durationMs: Date.now() - startedAt });
    } finally {
      setPreviewLoading(false);
    }
  };

  /**
   * 交给 AI 修复 / 继续修改: a follow-up turn on the current draft — fix → rerun the preview →
   * pass check, repeated up to the 自动修复 limit. Fixes overwrite the same AI 修复 draft and the
   * result stays a draft until 发布.
   */
  const startNormalizerFix = async (input: {
    failure: FixFailure;
    report: FixErrorReport;
    note?: string;
    request?: string;
    maxRounds: number;
    baseVersionId: string;
  }) => {
    if (dataProcessing.strategy !== 'customize' || !rawTable || fixing || customizeGenerating)
      return;
    const processing = dataProcessing;
    const table = rawTable;
    const config = localConfig;
    const baseRecord = normalizerVersions.find((version) => version.id === input.baseVersionId);
    if (!baseRecord) return;
    setPreviewOpen(false);
    setCustomizeStep('generate');
    setCustomizeGenerationError(null);
    setFixing(true);
    const base = t(
      baseRecord.status === 'published' ? 'fixError.baseLabelPublished' : 'fixError.baseLabelDraft',
      { version: baseRecord.version }
    );
    const versionTitle = t('fixError.historyVersion', {
      version: baseRecord.version,
      source: t(
        baseRecord.source === 'manual'
          ? 'scripts.source.manual'
          : baseRecord.source === 'ai_repair'
            ? 'scripts.source.ai_repair'
            : 'scripts.source.rule'
      ),
    });
    const previous = generationLogRef.current;
    const history = previous
      ? historyFromLog(
          previous,
          previous.turnTitle
            ? versionTitle
            : t('fixError.historyRule', { version: baseRecord.version })
        )
      : [{ title: versionTitle, status: 'success' as const }];
    if (!input.request) {
      history.push(
        failureHistoryItem(
          t('fixError.historyPreviewFailed', { version: baseRecord.version }),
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
      verifyKind: 'preview',
      t,
    });
    startLog(log);
    const progressId = createNormalizerGenerationProgressId();
    activeAgentProgressRef.current = progressId;
    cancelRequestedRef.current = false;
    const stopped = () =>
      cancelRequestedRef.current || activeAgentProgressRef.current !== progressId;
    const notes = [...fixNotesRef.current, (input.request ?? input.note ?? '').trim()].filter(
      Boolean
    );
    let forward:
      ((event: { phase: string; kind: 'message' | 'delta'; text: string }) => void) | null = null;
    const unsubscribe = dataClient.onRawTableNormalizerDraftProgress(
      (event: DataRawTableNormalizerDraftProgressEvent) => {
        if (event.progressId !== progressId || stopped()) return;
        if (typeof event.text !== 'string' || event.text.length === 0) return;
        forward?.(event);
      }
    );
    let targetId = input.baseVersionId;
    let denied = false;
    const checkDenial = (error: unknown): never => {
      if (isPreviewDenied(error)) denied = true;
      throw error;
    };
    let saved: Awaited<ReturnType<typeof dataClient.generateRawTableNormalizerDraft>> | null = null;
    try {
      const result = await runFixFlow({
        log,
        flush: scheduleGenerationLogFlush,
        maxRounds: input.maxRounds,
        initial: input.failure,
        note: notes.join('\n') || undefined,
        verifyKind: 'preview',
        t,
        cancelled: () => denied || stopped(),
        fix: async (request, onProgress) => {
          forward = onProgress;
          const fixed = await dataClient
            .generateRawTableNormalizerDraft({
              artifactId: processing.artifactId,
              name: `${table.name} normalizer`,
              sourcePath: table.sourcePath,
              sourceKind: localSourceKind,
              config,
              rulePrompt: processing.rulePrompt.trim() || baseRecord.rulePrompt,
              selectedSkillNames: customizeSelectedSkillNames,
              modelConfigSetId: selectedCustomizeModelConfigSetId,
              model: getAgentModelId(appConfig, selectedCustomizeModelConfigSetId),
              primaryLanguage: normalizerLanguage,
              progressId,
              fix: {
                baseVersionId: targetId,
                error: [request.error, request.log].filter(Boolean).join('\n'),
                note: request.note,
                durationMs: request.durationMs,
                round: request.round,
                maxRounds: request.maxRounds,
                previousAttempts: request.previousAttempts,
              },
            })
            .catch(checkDenial);
          if (stopped()) throw cancelledError();
          saved = fixed;
          targetId = fixed.version.id;
          return {
            versionNumber: fixed.version.version,
            changedFiles: fixed.changedFiles ?? [],
            summary: fixed.fixSummary,
            replaced: fixed.replaced,
          };
        },
        verify: async () => {
          if (stopped()) throw cancelledError();
          const version = saved!.version;
          const startedAt = Date.now();
          try {
            const run = await dataClient.previewRawTableNormalizerVersion({
              versionId: version.id,
              sourcePath: table.sourcePath,
              sourceKind: localSourceKind,
              config,
              prepareDependencies: true,
              limit: RAW_TABLE_PREVIEW_PAGE_SIZE,
              offset: 0,
            });
            if (stopped()) throw cancelledError();
            setPreviewData(run.preview);
            setPreviewError(null);
            setPreviewPage(1);
            const suspicious = judgeNormalizerPreview(run.preview, version.files);
            // An automatic repair cannot clear an outstanding manual check.
            if (suspicious) recordCheck(version.id, 'failed');
            setPreviewRun({
              versionId: version.id,
              durationMs: Date.now() - startedAt,
              suspicious: suspicious ?? undefined,
            });
            return suspicious
              ? {
                  passed: false,
                  rows: run.preview.totalRows,
                  cols: run.preview.columns.length,
                  failure: {
                    message: suspicious.reason,
                    error: `${suspicious.reason}\n${suspicious.sample}`,
                  },
                }
              : { passed: true, rows: run.preview.totalRows, cols: run.preview.columns.length };
          } catch (err) {
            if (stopped()) throw cancelledError();
            if (isPreviewDenied(err)) checkDenial(err);
            const message = formatIpcError(err, String(err));
            setPreviewData(null);
            setPreviewError(message);
            recordCheck(version.id, 'failed');
            setPreviewRun({ versionId: version.id, durationMs: Date.now() - startedAt });
            return {
              passed: false,
              failure: {
                message: summarizeError(message),
                error: message,
                durationMs: Date.now() - startedAt,
              },
            };
          }
        },
      });
      if (stopped()) throw cancelledError();
      const last = saved as Awaited<
        ReturnType<typeof dataClient.generateRawTableNormalizerDraft>
      > | null;
      if (last) {
        fixNotesRef.current = notes;
        const version = last.version;
        updateDataProcessing({
          ...processing,
          artifactId: last.artifact.id,
          artifactVersionId: version.id,
          artifactVersionStatus: version.status,
          fileTreeHash: version.fileTreeHash,
          dependencyLockHash: version.dependencyLockHash ?? undefined,
          runtime: version.runtime,
          entrypoint: version.entrypoint,
          dependencyPrepare: version.dependencyPrepare,
          sourceSummaryHash: version.sourceSummaryHash ?? last.summary.hash,
        });
        await refreshNormalizerVersions(last.artifact.id);
      }
      if (denied) {
        stopDeniedPreview(targetId);
        markNormalizerGenerationCancelled(log, t('data.rawTables.editor.previewDenied'));
        return;
      }
      if (last) {
        const version = last.version;
        lastFixFailureRef.current = result.passed ? null : (result.lastVerify?.failure ?? null);
        const verdictText = result.passed
          ? t('fixError.verifyPassed', {
              rows: result.lastVerify?.rows ?? 0,
              cols: result.lastVerify?.cols ?? 0,
            })
          : t('fixError.verifyFailed', { reason: result.lastVerify?.failure?.message ?? '' });
        setFixInfo({
          versionId: version.id,
          version: version.version,
          rounds: result.rounds,
          passed: result.passed,
          text: t('fixError.reviewFixed', {
            version: version.version,
            rounds: result.rounds,
            result: verdictText,
          }),
          baseFiles: baseRecord.files,
        });
        setCodeView('diff');
        setFocusLine(null);
        if (result.changedFiles[0]) setSelectedNormalizerFilePath(result.changedFiles[0]);
        if (result.passed) {
          setCustomizeStep('review');
        }
      }
      if (result.error) setCustomizeGenerationError(result.error);
    } catch (err) {
      if (activeAgentProgressRef.current !== progressId) return;
      if (cancelRequestedRef.current || isCancelledError(err)) {
        markNormalizerGenerationCancelled(log, t('fixError.cancelled'));
        return;
      }
      const message = formatIpcError(err, String(err));
      markNormalizerGenerationError(log, message);
      setCustomizeGenerationError(message);
    } finally {
      unsubscribe?.();
      if (activeAgentProgressRef.current === progressId) {
        activeAgentProgressRef.current = null;
        setFixing(false);
        flushGenerationLog();
      }
    }
  };

  /**
   * 确认使用: publish the version (if it is still a draft) and apply it to the table right away,
   * so a published version is always the one the table's data came from.
   */
  const applyNormalizerVersion = async (
    version: DataRawTableNormalizerArtifactVersion,
    options: { keepRule?: boolean } = {}
  ) => {
    if (dataProcessing.strategy !== 'customize' || !rawTable) {
      return;
    }
    if (
      activeCheck.current !== identity ||
      blockedVersions.has(version.id) ||
      previewJournal(targetId, version.id).block(scopeFor(version))
    )
      return;
    setCustomizeVersionActionId(version.id);
    setCustomizeGenerationError(null);
    try {
      const published =
        version.status === 'published'
          ? { artifactId: version.artifactId, version }
          : await dataClient
              .publishRawTableNormalizerVersion({ versionId: version.id })
              .then((result) => ({ artifactId: result.artifact.id, version: result.version }));
      // The choice, receipt or revision may have changed while the service was busy.
      if (
        activeCheck.current !== identity ||
        published.version.id !== version.id ||
        previewJournal(targetId, version.id).block(scopeFor(published.version))
      ) {
        refreshChecks((n) => n + 1);
        return;
      }
      const next: Extract<DataRawTableProcessingConfig, { strategy: 'customize' }> = {
        ...dataProcessing,
        artifactId: published.artifactId,
        artifactVersionId: published.version.id,
        // A rollback also brings back that version's rule; 保存 keeps the rule being edited.
        rulePrompt: options.keepRule ? dataProcessing.rulePrompt : published.version.rulePrompt,
        artifactVersionStatus: 'published',
        fileTreeHash: published.version.fileTreeHash,
        dependencyLockHash: published.version.dependencyLockHash ?? undefined,
        runtime: published.version.runtime,
        entrypoint: published.version.entrypoint,
        dependencyPrepare: published.version.dependencyPrepare,
        sourceSummaryHash: published.version.sourceSummaryHash ?? undefined,
      };
      const nextConfig = withRawTableDataProcessing(localConfig, next);
      setLocalConfig(nextConfig);
      void refreshNormalizerVersions(published.artifactId);
      if (onUpdateRawTableConfig && !isRawTableConfigEqual(nextConfig, rawTable.inputConfig)) {
        const ok = await onUpdateRawTableConfig(rawTable, nextConfig, localName);
        if (ok === false) setCustomizeGenerationError(t('data.rawTables.editor.applyFailed'));
      }
    } catch (err) {
      setCustomizeGenerationError(formatIpcError(err, String(err)));
    } finally {
      setCustomizeVersionActionId(null);
    }
  };

  /** 不对: open the AI 修复 panel on the shown result, with the user's own description. */
  const openUserFix = () => {
    if (dataProcessing.strategy !== 'customize' || !dataProcessing.artifactVersionId) return;
    const head = previewData ? previewData.columns.join(',') : '';
    const lines = (previewData?.rows ?? [])
      .slice(0, 5)
      .map((row) => (previewData?.columns ?? []).map((c) => String(row[c] ?? '')).join(','));
    recordCheck(dataProcessing.artifactVersionId, 'failed');
    setPreviewRun({
      versionId: dataProcessing.artifactVersionId,
      durationMs: previewRun?.durationMs ?? 0,
      suspicious: {
        reason: t('fixError.userRejected'),
        sample: previewData
          ? `${t('data.rawTables.outputPreviewWithRows', { count: previewData.totalRows })}\n${[head, ...lines].join('\n')}`
          : '',
      },
    });
    setPreviewOpen(true);
  };

  const deleteSpecificNormalizerVersion = async (
    version: DataRawTableNormalizerArtifactVersion
  ) => {
    if (dataProcessing.strategy !== 'customize' || !rawTable) {
      return;
    }
    if (version.status === 'published') {
      setCustomizeGenerationError(t('data.rawTables.editor.deletePublishedVersionBlocked'));
      return;
    }
    const confirmed = await confirmDelete({
      message: t('data.rawTables.editor.deleteVersionConfirm', {
        version: version.version,
      }),
    });
    if (!confirmed) return;
    setDeletingNormalizerVersionId(version.id);
    setCustomizeGenerationError(null);
    try {
      await dataClient.deleteRawTableNormalizerVersion({
        versionId: version.id,
      });
      if (dataProcessing.artifactVersionId === version.id) {
        updateDataProcessing({
          ...dataProcessing,
          artifactVersionId: undefined,
          artifactVersionStatus: undefined,
          fileTreeHash: undefined,
          dependencyLockHash: undefined,
          runtime: undefined,
          entrypoint: undefined,
          dependencyPrepare: undefined,
          sourceSummaryHash: undefined,
        });
        setSelectedNormalizerFilePath('');
      }
      void refreshNormalizerVersions(dataProcessing.artifactId);
    } catch (err) {
      setCustomizeGenerationError(formatIpcError(err, String(err)));
    } finally {
      setDeletingNormalizerVersionId(null);
    }
  };

  const isCustomizeConfirmed =
    dataProcessing.strategy === 'customize' && dataProcessing.artifactVersionStatus === 'published';

  const customizeSteps: Array<{
    value: RawTableCustomizeStep;
    label: string;
    reachable: boolean;
  }> = [
    {
      value: 'rules',
      label: t('data.rawTables.editor.customizeStepPrompt'),
      reachable: !isCustomizeConfirmed,
    },
    {
      value: 'generate',
      label: t('data.rawTables.editor.customizeStepGenerate'),
      reachable: !isCustomizeConfirmed && (customizeGenerating || generationLog !== null),
    },
    {
      value: 'review',
      label: t('data.rawTables.editor.customizeStepReview'),
      reachable: normalizerProjectFiles.length > 0,
    },
  ];

  const splitConfig =
    !!rawTable &&
    !changingMode &&
    dataProcessing.strategy !== 'customize' &&
    !!localFileSource &&
    (localConfig.sourceKind === 'csv' || localConfig.sourceKind === 'excel');
  const fileRow = (
    <RawTableConfigRow
      label={
        localSourceKind === 'cloud'
          ? t('data.rawTables.sources.cloud')
          : localSourceKind === 'folder'
            ? t('data.rawTables.editor.folderPath')
            : t('data.rawTables.editor.file')
      }
    >
      <div className="flex min-h-[36px] min-w-0 flex-1 items-center gap-2">
        <div
          className={`flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1 ${sourceError ? 'bg-error/6 ring-1 ring-inset ring-error/40' : ''}`}
        >
          <span
            className={`flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-md ${sourceMeta.className}`}
          >
            <SourceIcon className="h-3.5 w-3.5" />
          </span>
          {localFileSource && !cloudMirror ? (
            <SourcePath key={localFileSource} path={localFileSource} />
          ) : (
            <span className="truncate text-sm">
              {cloudMirror
                ? formatCloudMirrorLocation(cloudMirror)
                : t('data.rawTables.editor.noSource')}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() =>
            localSourceKind === 'cloud'
              ? setCloudSourceDialogOpen(true)
              : chooseSource(localSourceKind)
          }
          disabled={isBusy || !trimmedName}
          data-testid="raw-source-change"
          className={`${pillAccentClass} h-8 flex-shrink-0 px-3 text-xs`}
        >
          <RefreshCw className="h-3.5 w-3.5" />
          {localSourceKind === 'cloud'
            ? t(
                cloudMirror
                  ? 'data.rawTables.editor.cloudSource.change'
                  : 'data.rawTables.editor.cloudSource.choose'
              )
            : localFileSource
              ? localSourceKind === 'folder'
                ? t('data.rawTables.editor.changeFolder')
                : t('data.rawTables.editor.changeFile')
              : localSourceKind === 'folder'
                ? t('data.rawTables.editor.chooseFolder')
                : t('data.rawTables.editor.chooseFile')}
        </button>
      </div>
      {sourceError && (
        <div
          role="alert"
          className="mt-2 flex items-start gap-2 rounded-lg border border-error/25 bg-error/6 px-2.5 py-2 text-[12.5px] leading-[18px] text-text-primary"
        >
          <XCircle className="mt-px h-3.5 w-3.5 flex-shrink-0 text-error" />
          <div className="min-w-0 flex-1">
            <span className="font-semibold text-error">
              {t('data.rawTables.editor.importFailedInline')}
            </span>
            {sourceError}
          </div>
          <button
            type="button"
            aria-label={t('common.close')}
            onClick={() => setSourceError(null)}
            className="flex-shrink-0 text-text-muted hover:text-text-secondary"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </RawTableConfigRow>
  );
  const parsingDetail = (
    <ParsingDetailSection
      localSourceKind={localSourceKind}
      localConfig={localConfig}
      excelConfig={excelConfig}
      folderConfig={folderConfig}
      disabled={isBusy || !rawTable}
      onUpdateConfig={updateConfig}
      loadSourceColumns={loadSourceColumns}
    />
  );
  const readOnly = activeViewTab === 'data' && previewOnly;
  return (
    <>
      <section className="dw-editor flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="flex h-12 flex-shrink-0 items-center justify-between gap-3 border-b border-border-subtle bg-surface px-3">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <button
              onClick={() => (readOnly ? void handlePreviewToggle() : void handleBack())}
              className={`${pillGhostClass} h-8 px-3 text-xs`}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              {t('data.rawTables.editor.backShort')}
            </button>
            <div className="flex min-w-0 items-center gap-2">
              <RawTableStatusBadge
                label={
                  rawTable?.materialized === false
                    ? t('migration.reconnect')
                    : rawTable?.health
                      ? t('data.rawTables.status.abnormal')
                      : isRawTableUnavailable(rawTable)
                        ? t('data.rawTables.status.unavailable')
                        : isConfigured
                          ? t('data.rawTables.status.available')
                          : t('data.rawTables.status.draft')
                }
                title={
                  rawTable?.health?.reason ??
                  (isRawTableUnavailable(rawTable)
                    ? t('data.rawSources.missing.inline')
                    : undefined)
                }
                tone={
                  rawTable?.materialized === false
                    ? 'warning'
                    : rawTable?.health || isRawTableUnavailable(rawTable)
                      ? 'error'
                      : isConfigured
                        ? 'success'
                        : 'warning'
                }
              />
              {isNameEditing ? (
                <input
                  ref={nameInputRef}
                  value={localName}
                  onChange={(event) => handleNameChange(event.target.value)}
                  onBlur={() => setIsNameEditing(false)}
                  onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                    if (event.key === 'Enter') {
                      event.currentTarget.blur();
                    }
                    if (event.key === 'Escape') {
                      handleNameChange(nameBeforeEdit.current);
                      setIsNameEditing(false);
                    }
                  }}
                  disabled={isBusy}
                  maxLength={50}
                  aria-label={t('data.rawTables.editor.name')}
                  className="h-8 min-w-0 max-w-[22rem] truncate rounded-xl border border-accent bg-surface px-2.5 text-[14px] font-semibold text-text-primary outline-none ring-2 ring-accent/15 placeholder:text-text-muted disabled:cursor-not-allowed disabled:opacity-60"
                  placeholder={t('data.rawTables.editor.title')}
                />
              ) : (
                <div
                  className="flex h-8 min-w-0 max-w-[22rem] items-center truncate text-[14px] font-semibold text-text-primary"
                  title={localName || t('data.rawTables.editor.title')}
                >
                  {localName || t('data.rawTables.editor.title')}
                </div>
              )}
              <button
                type="button"
                hidden={readOnly}
                onClick={() => {
                  nameBeforeEdit.current = localName;
                  setIsNameEditing(true);
                }}
                disabled={isBusy || isNameEditing}
                className={`${roundIconButtonClass} h-7 w-7`}
                aria-label={t('common.edit')}
                title={t('common.edit')}
              >
                <PencilLine className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          {readOnly ? (
            <span className="text-sm text-text-secondary">
              {previewData &&
                t('data.rawSources.excel.sheetMeta', {
                  rows: previewData.totalRows,
                  cols: previewData.columns.length,
                })}
            </span>
          ) : (
            <div className="flex shrink-0 items-center gap-1.5">
              {modeChange.actions}
              {changingMode ? null : activeViewTab === 'data' ? (
                <button
                  type="button"
                  onClick={() => void refreshData()}
                  disabled={!canPreview || previewLoading || cloudSyncBusy}
                  data-testid="raw-editor-refresh"
                  className={`${pillSecondaryClass} h-8 px-3.5 text-xs`}
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${previewLoading || cloudSyncBusy ? 'animate-spin' : ''}`}
                  />
                  {updatesFile
                    ? triggerCount === null
                      ? t('data.updateMayTrigger')
                      : t('data.updateFile', { count: triggerCount })
                    : t('data.actions.refresh')}
                </button>
              ) : null}
              <button
                type="button"
                hidden={activeViewTab === 'data' || changingMode}
                onClick={() => void handlePreviewToggle()}
                disabled={!canPreview && activeViewTab !== 'data'}
                aria-pressed={activeViewTab === 'data'}
                className={`${activeViewTab === 'data' ? pillAccentClass : pillSecondaryClass} h-8 px-3.5 text-xs`}
              >
                {activeViewTab === 'data' ? (
                  <EyeOff className="h-3.5 w-3.5" />
                ) : (
                  <Eye className="h-3.5 w-3.5" />
                )}
                {activeViewTab === 'data'
                  ? t('data.rawTables.actions.exitPreview')
                  : t('data.rawTables.actions.preview')}
              </button>
              <button
                type="button"
                onClick={saveRawTable}
                hidden={activeViewTab === 'data' || changingMode}
                disabled={!canSave}
                data-testid="raw-editor-save"
                className={`${pillPrimaryClass} h-8 px-4 text-xs`}
              >
                <Check className="h-3.5 w-3.5" />
                {isBusy ? t('common.saving') : t('common.save')}
              </button>
              {rawTable && onDelete ? (
                <DataMoreMenu
                  items={[
                    {
                      key: 'delete',
                      label: t('data.rawTables.actions.deleteEllipsis'),
                      icon: <Trash2 className="h-3.5 w-3.5" />,
                      danger: true,
                      onClick: () => void onDelete(rawTable),
                    },
                  ]}
                />
              ) : null}
            </div>
          )}
        </div>
        {rawTable?.health && !readOnly ? (
          <div
            className="flex flex-shrink-0 items-center gap-2 border-b border-border-subtle bg-error/10 px-3 py-1.5 text-[12.5px] text-error"
            data-testid="raw-table-abnormal"
          >
            <TriangleAlert className="h-3.5 w-3.5 flex-shrink-0" />
            <span className="min-w-0 flex-1 truncate" title={rawTable.health.reason}>
              {t('data.rawTables.editor.abnormalBanner', { reason: rawTable.health.reason })}
            </span>
            {dataProcessing.strategy === 'customize' && dataProcessing.artifactVersionId ? (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => openHealthFix(rawTable.health?.reason ?? '')}
                className="inline-flex h-7 flex-shrink-0 items-center gap-1 rounded-full border border-error/30 bg-surface px-3 text-[12px] font-medium text-error hover:bg-error/10 disabled:opacity-50"
              >
                <Wand2 className="h-3.5 w-3.5" />
                {t('data.rawTables.editor.abnormalFix')}
              </button>
            ) : scriptPackageOfTable ? (
              <button
                type="button"
                onClick={() =>
                  useAppStore.getState().openScriptEditor({ packageId: scriptPackageOfTable })
                }
                className="inline-flex h-7 flex-shrink-0 items-center gap-1 rounded-full border border-error/30 bg-surface px-3 text-[12px] font-medium text-error hover:bg-error/10"
              >
                <FileCode2 className="h-3.5 w-3.5" />
                {t('data.rawTables.editor.abnormalOpenScript')}
              </button>
            ) : null}
          </div>
        ) : null}

        <Tabs
          value={activeViewTab}
          onValueChange={(value) => {
            const next = value as 'config' | 'data' | 'automation';
            if (next !== 'data') setPreviewOnly(false);
            setActiveViewTab(next);
            // previewData may currently hold a customize-draft preview — always
            // reload the raw source preview when entering the data tab.
            if (next === 'data' && canPreview && !previewLoading) {
              void loadPreviewPage(1);
            }
          }}
          className="flex min-h-0 flex-1 flex-col"
        >
          <TabsContent
            value="config"
            className={`ui-config-flush flex min-h-0 flex-1 flex-col overflow-hidden bg-surface ${splitConfig ? 'dw-config' : ''}`}
          >
            {splitConfig && <div className="dw-card dw-file">{fileRow}</div>}
            <div className={splitConfig ? 'dw-card dw-options' : 'flex-shrink-0'}>
              <div className="grid">
                <section className="ui-group ui-form-flush bg-surface">
                  <div className="ui-group-title">{t('data.rawTables.editor.sectionSource')}</div>
                  {!splitConfig && fileRow}

                  {rawSource && onBuildModeRebuilt && modesForSource(rawSource).length > 1 && (
                    <RawTableConfigRow label={t('data.rawSources.detail.buildMode')}>
                      <GlassSelect
                        ariaLabel={t('data.rawSources.detail.buildMode')}
                        value={modeChange.value ?? rawSource.buildMode}
                        onValueChange={(value) =>
                          modeChange.choose(value as DataRawSourceBuildMode)
                        }
                        options={modesForSource(rawSource).map((mode) => ({
                          value: mode,
                          label: t(`data.rawSources.modes.${mode}`),
                        }))}
                        disabled={isBusy}
                        triggerClassName="w-full justify-between text-text-primary disabled:opacity-60"
                        contentClassName="w-[var(--radix-select-trigger-width)]"
                      />
                    </RawTableConfigRow>
                  )}
                  <RawTableConfigRow label={t('data.rawTables.editor.sourceType')}>
                    <GlassSelect
                      value={localSourceKind}
                      onValueChange={(value) =>
                        handleSourceKindChange(value as DataRawTableSourceKind)
                      }
                      options={[
                        { value: 'excel', label: t('data.rawTables.editor.excel') },
                        { value: 'csv', label: t('data.rawTables.editor.csv') },
                        { value: 'folder', label: t('data.rawTables.editor.folder') },
                        { value: 'cloud', label: t('data.rawTables.sources.cloud') },
                      ]}
                      disabled={isBusy}
                      triggerIcon={
                        <span
                          className={`flex h-5 w-5 items-center justify-center rounded-md ${sourceMeta.className}`}
                        >
                          <SourceIcon className="h-3.5 w-3.5" />
                        </span>
                      }
                      triggerClassName="w-full justify-between text-text-primary disabled:opacity-60"
                      contentClassName="w-[var(--radix-select-trigger-width)]"
                    />
                  </RawTableConfigRow>
                </section>
                <div className="grid" hidden={changingMode}>
                  <section className="ui-group ui-form-flush bg-surface">
                    <div className="ui-group-title">
                      {t('data.rawTables.editor.sectionParsing')}
                    </div>
                    <RawTableConfigRow label={t('data.rawTables.editor.processingStrategy')}>
                      <GlassSelect
                        value={dataProcessing.strategy}
                        onValueChange={(value) => {
                          if (value === 'customize') {
                            const restored = customizeDraftBackupRef.current ?? {
                              strategy: 'customize' as const,
                              rulePrompt: '',
                            };
                            updateDataProcessing(restored);
                            setCustomizeStep(
                              restored.artifactVersionStatus === 'published' &&
                                restored.artifactVersionId
                                ? 'review'
                                : 'rules'
                            );
                            return;
                          }
                          updateDataProcessing({ strategy: 'auto' });
                        }}
                        options={[
                          { value: 'auto', label: t('data.rawTables.editor.processingAuto') },
                          {
                            value: 'customize',
                            label: t('data.rawTables.editor.processingCustomize'),
                          },
                        ]}
                        disabled={isBusy || !rawTable}
                        triggerClassName="w-full justify-between text-text-primary disabled:opacity-60"
                        contentClassName="w-[var(--radix-select-trigger-width)]"
                      />
                    </RawTableConfigRow>
                  </section>
                </div>
              </div>
              {splitConfig && parsingDetail}
            </div>

            {changingMode ? (
              <div className="min-h-0 flex-1 overflow-auto bg-surface p-2">{modeChange.editor}</div>
            ) : dataProcessing.strategy === 'customize' ? (
              <div
                className="flex min-h-0 flex-1 flex-col overflow-hidden"
                data-testid="raw-customize-flow"
              >
                <section
                  className="ui-group ui-form-flush flex-shrink-0 bg-surface"
                  data-testid="raw-customize-steps"
                >
                  <RawTableConfigRow label={t('data.rawTables.editor.customizeFlowLabel')}>
                    <div className="flex min-h-[36px] min-w-0 flex-1 items-center justify-between gap-2">
                      <WorkbenchStepBreadcrumb
                        steps={customizeSteps}
                        activeStep={customizeStep}
                        onSelectStep={setCustomizeStep}
                      />
                      {customizeStep === 'review' && !isCustomizeConfirmed ? (
                        <button
                          type="button"
                          disabled={previewLoading || !customizeArtifactVersionId}
                          data-testid="raw-customize-preview-result"
                          onClick={() => void previewCustomizeDraft(1)}
                          className={`${pillAccentClass} h-8 flex-shrink-0 px-3 text-xs`}
                        >
                          {previewLoading ? (
                            <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Table2 className="h-3.5 w-3.5" />
                          )}
                          {t('data.rawTables.editor.viewResult')}
                        </button>
                      ) : null}
                    </div>
                  </RawTableConfigRow>
                </section>

                <section
                  className="ui-group ui-form-flush flex min-h-0 flex-1 flex-col overflow-hidden bg-surface"
                  data-testid="raw-customize-pane"
                >
                  {customizeStep === 'rules' ? (
                    <CustomizeRulesStep
                      dataProcessing={dataProcessing}
                      selectedSkillNames={customizeSelectedSkillNames}
                      appConfig={appConfig}
                      disabled={isBusy || !rawTable}
                      modelMenuOpen={customizeModelMenuOpen}
                      selectedModelConfigSetId={selectedCustomizeModelConfigSetId}
                      onModelMenuOpenChange={setCustomizeModelMenuOpen}
                      onPatchProcessing={patchCustomizeDataProcessing}
                    />
                  ) : null}

                  {customizeStep === 'generate' ? (
                    <RawTableGenerationConsole
                      isStreaming={customizeGenerating || fixing}
                      log={generationLog}
                      modelLabel={
                        getAgentModelDisplayId(
                          appConfig,
                          selectedCustomizeModelConfigSetId ?? appConfig?.activeConfigSetId,
                          displayIds
                        ) || t('chat.noModel')
                      }
                      t={t}
                    />
                  ) : null}

                  {customizeStep === 'review' ? (
                    <WorkbenchCodeReviewPane
                      files={normalizerProjectFiles}
                      selectedFile={selectedNormalizerFile}
                      selectedFilePath={selectedNormalizerFilePath}
                      showingFix={showingFix}
                      diffBaseContent={
                        fixInfo?.baseFiles.find(
                          (file) => file.path === selectedNormalizerFile?.path
                        )?.content
                      }
                      codeView={codeView}
                      codeCopied={codeCopied}
                      focusLine={focusLine}
                      changeMarkers={normalizerChangeMarkers}
                      testId="raw-customize-review"
                      copyButtonTestId="raw-customize-copy-code"
                      emptySubtitle={t('data.rawTables.editor.selectedFileEmpty')}
                      treeWidth="wide"
                      onCodeViewChange={setCodeView}
                      onCopyCode={() => {
                        if (selectedNormalizerFile) {
                          void navigator.clipboard?.writeText(selectedNormalizerFile.content);
                          setCodeCopied(true);
                          window.setTimeout(() => setCodeCopied(false), 1500);
                        }
                      }}
                      onSelectFilePath={setSelectedNormalizerFilePath}
                    />
                  ) : null}
                </section>

                {checkBlock && customizeStep === 'review' ? (
                  <div
                    role="alert"
                    data-testid={
                      checkBlock === 'denied' ? 'raw-preview-denied' : 'raw-preview-blocked'
                    }
                    className="px-4 py-2 text-xs text-text-secondary"
                  >
                    {checkBlock === 'denied'
                      ? t('data.rawTables.editor.previewDenied')
                      : checkBlock === 'storage'
                        ? t('data.rawTables.editor.previewStorageError')
                        : t('data.rawTables.editor.previewRetryRequired')}
                  </div>
                ) : null}
                {(() => {
                  const backCell = (
                    <button
                      type="button"
                      disabled={customizeGenerating || fixing}
                      onClick={() => setCustomizeStep('rules')}
                      data-testid="raw-customize-back"
                      className={`${pillGhostClass} h-8 flex-shrink-0 px-3 text-xs`}
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      {t('data.rawTables.editor.customizeStepBack')}
                    </button>
                  );
                  // Non-generation errors (save / publish / delete / version list) show in the
                  // action row's note cell; generation errors live in the log only.
                  const noticeError =
                    customizeGenerationError &&
                    !(
                      generationLog?.outcome?.status === 'error' &&
                      customizeGenerationError.includes(generationLog.outcome.title)
                    )
                      ? customizeGenerationError
                      : null;
                  const noteCell = (text: ReactNode) =>
                    noticeError ? (
                      <div
                        role="alert"
                        data-testid="raw-customize-notice"
                        title={noticeError}
                        className="flex min-w-0 flex-1 items-center gap-1.5 text-xs font-medium text-error"
                      >
                        <XCircle className="h-3.5 w-3.5 flex-shrink-0" />
                        <span className="truncate">{noticeError}</span>
                      </div>
                    ) : (
                      <div className="flex min-w-0 flex-1 items-center text-xs text-text-muted">
                        <span className="truncate">{text}</span>
                      </div>
                    );
                  const toolCell = `${pillSecondaryClass} h-8 flex-shrink-0 px-3 text-xs`;
                  const generateCancelled =
                    !customizeGenerating && generationLog?.outcome?.status === 'cancelled';
                  const generateFailed =
                    generateCancelled ||
                    (!customizeGenerating && generationLog?.outcome?.status === 'error');
                  let cells: ReactNode;
                  if (customizeStep === 'rules') {
                    cells = (
                      <>
                        {noteCell(t('data.rawTables.editor.customizeRulesHint'))}
                        <button
                          type="button"
                          disabled={!canGenerateCustomizeDraft}
                          onClick={() => void generateCustomizeDraft()}
                          data-testid="raw-customize-generate"
                          className={`${pillPrimaryClass} h-8 flex-shrink-0 px-4 text-xs`}
                          title={t('data.rawTables.editor.generateProjectDisabled')}
                        >
                          {customizeGenerating ? (
                            <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="h-3.5 w-3.5" />
                          )}
                          {customizeGenerating
                            ? t('data.rawTables.editor.generateProjectDrafting')
                            : t('data.rawTables.editor.generateProjectDraft')}
                        </button>
                      </>
                    );
                  } else if (customizeStep === 'generate' && fixing) {
                    cells = (
                      <>
                        {backCell}
                        {noteCell(t('fixError.fixingHint'))}
                        <button
                          type="button"
                          onClick={cancelNormalizerAgent}
                          data-testid="raw-agent-cancel"
                          className={`${pillSecondaryClass} h-8 flex-shrink-0 px-3.5 text-xs`}
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          {t('scripts.editor.cancelAgent')}
                        </button>
                      </>
                    );
                  } else if (
                    customizeStep === 'generate' &&
                    fixInfo &&
                    !customizeGenerating &&
                    generationLog?.turnTitle
                  ) {
                    // After a fix turn: keep editing the same draft with a follow-up request.
                    cells = (
                      <FixContinueActionCells
                        backCell={backCell}
                        continueText={continueText}
                        onContinueTextChange={(value) => setContinueText(value.slice(0, 2000))}
                        onSendContinue={sendNormalizerContinue}
                        onViewChanges={() => {
                          setCustomizeStep('review');
                        }}
                        toolCellClassName={toolCell}
                      />
                    );
                  } else if (customizeStep === 'generate') {
                    cells = (
                      <GenerateActionCells
                        backCell={backCell}
                        note={noteCell(
                          customizeGenerating
                            ? t('data.rawTables.editor.customizeGeneratingHint')
                            : generateCancelled
                              ? t('fixError.cancelled')
                              : generateFailed
                                ? t('data.rawTables.editor.customizeErrorHint')
                                : generationLog?.outcome
                                  ? t('data.rawTables.editor.customizeDoneHint')
                                  : t('data.rawTables.editor.generatedStatusEmpty')
                        )}
                        generating={customizeGenerating}
                        showRegenerate={generateFailed}
                        canRegenerate={canGenerateCustomizeDraft}
                        canViewCode={!customizeGenerating && normalizerProjectFiles.length > 0}
                        cancelTestId="raw-agent-cancel"
                        regenerateTestId="raw-customize-regenerate"
                        viewCodeTestId="raw-customize-view-code"
                        onCancel={cancelNormalizerAgent}
                        onRegenerate={() => void generateCustomizeDraft()}
                        onViewCode={() => {
                          setCustomizeStep('review');
                        }}
                      />
                    );
                  } else {
                    const isPublished =
                      dataProcessing.artifactVersionStatus === 'published' && !canSaveConfig;
                    const summaryStatus = currentNormalizerVersion
                      ? currentNormalizerVersion.status === 'published'
                        ? t('data.rawTables.editor.publishedVersion')
                        : currentNormalizerVersion.status === 'archived'
                          ? t('data.rawTables.editor.versionStatusArchived')
                          : t('data.rawTables.editor.versionStatusDraft')
                      : '';
                    const showBackCell = !isCustomizeConfirmed;
                    cells = (
                      <>
                        {showBackCell ? backCell : null}
                        {previewFailedHere && normalizerReport && !previewOpen ? (
                          // Step bar failure note: the reason plus the way back to the 报错 panel.
                          <button
                            type="button"
                            role="alert"
                            onClick={() => setPreviewOpen(true)}
                            title={normalizerReport.message}
                            data-testid="raw-customize-preview-failure"
                            className="flex min-w-0 flex-1 items-center gap-1.5 rounded-xl px-2.5 py-1 text-left text-xs font-medium text-error hover:bg-error/5"
                          >
                            <XCircle className="h-3.5 w-3.5 flex-shrink-0" />
                            <span className="truncate">
                              {t('fixError.previewFailed', { reason: normalizerReport.message })}
                            </span>
                            <span className="ml-auto flex-shrink-0 pl-2 text-accent">
                              {t('fixError.fix')}
                            </span>
                          </button>
                        ) : (
                          noteCell(
                            currentNormalizerVersion ? (
                              <span data-testid="raw-customize-version-summary">
                                {showingFix &&
                                fixInfo &&
                                currentNormalizerVersion.status === 'draft'
                                  ? fixInfo.text
                                  : [
                                      t('data.rawTables.editor.versionNumber', {
                                        version: currentNormalizerVersion.version,
                                      }),
                                      summaryStatus,
                                      formatDateTime(currentNormalizerVersion.updatedAt).replace(
                                        /^\d{4}-/,
                                        ''
                                      ),
                                    ].join(' · ')}
                              </span>
                            ) : (
                              ''
                            )
                          )
                        )}
                        <button
                          type="button"
                          onClick={() => setVersionsDialogOpen(true)}
                          data-testid="raw-customize-versions"
                          className={`${versionsDialogOpen ? pillAccentClass : pillSecondaryClass} h-8 flex-shrink-0 px-3 text-xs`}
                        >
                          <History className="h-3.5 w-3.5" />
                          {t('data.rawTables.editor.versionHistory')}
                        </button>
                        {isCustomizeConfirmed ? (
                          <button
                            type="button"
                            disabled={isBusy || !rawTable}
                            onClick={() => setCustomizeStep('rules')}
                            data-testid="raw-customize-reedit"
                            className={toolCell}
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            {t('data.rawTables.editor.regenerateProjectDraft')}
                          </button>
                        ) : null}
                        {isPublished ? (
                          <span
                            data-testid="raw-customize-published"
                            className="inline-flex h-8 flex-shrink-0 items-center justify-center gap-1.5 rounded-full bg-success/10 px-3 text-xs font-medium text-success"
                          >
                            <Check className="h-3.5 w-3.5" />
                            {t('data.rawTables.editor.publishedVersion')}
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={
                              !!checkBlock ||
                              !currentNormalizerVersion ||
                              !!customizeVersionActionId
                            }
                            onClick={() => {
                              if (currentNormalizerVersion) {
                                void applyNormalizerVersion(currentNormalizerVersion);
                              }
                            }}
                            data-testid="raw-customize-publish"
                            className={`${pillPrimaryClass} h-8 flex-shrink-0 px-4 text-xs`}
                          >
                            {customizeVersionActionId ? (
                              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Upload className="h-3.5 w-3.5" />
                            )}
                            {customizeVersionActionId
                              ? t('data.rawTables.editor.publishingNormalizer')
                              : t('data.rawTables.editor.publishNormalizer')}
                          </button>
                        )}
                      </>
                    );
                  }
                  return (
                    <div
                      className="ui-group flex min-h-[48px] flex-shrink-0 items-center gap-2.5 px-4 py-2"
                      data-testid="raw-customize-actions"
                    >
                      {cells}
                    </div>
                  );
                })()}
              </div>
            ) : (
              <>
                {rawTable &&
                  localFileSource &&
                  (localConfig.sourceKind === 'csv' || localConfig.sourceKind === 'excel') && (
                    <FieldPreview
                      key={rawTable.id}
                      disabled={
                        isBusy ||
                        (localConfig.sourceKind === 'excel' &&
                          localConfig.fieldStrategy === 'all_text')
                      }
                      target={
                        canSaveConfig &&
                        !(localConfig.sourceKind === 'excel' && localConfig.hasPassword)
                          ? {
                              filePath: localFileSource,
                              config: {
                                ...localConfig,
                                dataProcessing: { strategy: 'auto' },
                              },
                            }
                          : { id: rawTable.id, updatedAt: rawTable.updatedAt }
                      }
                      overrides={localConfig.columnTypeOverrides}
                      onChange={(columnTypeOverrides) =>
                        updateConfig({ ...localConfig, columnTypeOverrides })
                      }
                    />
                  )}
                {!splitConfig && parsingDetail}
              </>
            )}
          </TabsContent>
          <TabsContent value="data" className="flex min-h-0 flex-1 flex-col">
            <GlassDataGridPreview
              preview={previewData}
              isLoading={previewLoading}
              error={previewError}
              currentPage={previewPage}
              onPageChange={(page) => void loadPreviewPage(page)}
              onRetry={() => void loadPreviewPage(previewPage)}
              labels={{
                loading: t('data.rawTables.editor.previewLoading'),
                empty: t('data.rawTables.editor.previewEmpty'),
                total: (count) => t('data.rawTables.editor.previewTotal', { count }),
                errorTitle: t('data.preview.loadFailed'),
                retry: t('data.preview.retry'),
                pageSize: (count) => t('data.rawTables.editor.previewPageSize', { count }),
              }}
              edgeToEdge
              plainTable
              rowHeight={42}
              headerHeight={46}
            />
          </TabsContent>
          {rawTable ? (
            <TabsContent value="automation" className={configFlushBodyClass}>
              <RawTableAutomations key={rawTable.id} rawTable={rawTable} embedded grid />
            </TabsContent>
          ) : null}
          <div className={`${bottomTabBarClass} justify-between`}>
            <TabsList className={bottomTabListClass}>
              <TabsTrigger value="config" className={bottomTabTriggerClass}>
                {t('data.rawTables.editor.tabs.config')}
              </TabsTrigger>
              <TabsTrigger value="data" className={bottomTabTriggerClass} disabled={!canPreview}>
                {t('data.rawTables.editor.tabs.data')}
              </TabsTrigger>
              {rawTable ? (
                <TabsTrigger value="automation" className={bottomTabTriggerClass}>
                  {t('data.rawTables.editor.tabs.automation')}
                </TabsTrigger>
              ) : null}
            </TabsList>
            <div className="flex items-center gap-2 px-4 text-xs text-text-muted">
              {activeViewTab === 'config' && rawTable && (
                <span data-testid="raw-editor-updated-meta">
                  {t('data.rawTables.editor.updatedAtMeta', {
                    time: formatDateTime(savedCloudSource?.syncedAt ?? rawTable.updatedAt),
                  })}
                </span>
              )}
              {activeViewTab === 'data' && previewData && rawTable && (
                <span>
                  {t('data.resultTables.editor.dataMeta', {
                    rows: previewData.totalRows,
                    time: formatDateTime(savedCloudSource?.syncedAt ?? rawTable.updatedAt),
                  })}
                </span>
              )}
            </div>
          </div>
        </Tabs>
      </section>
      {cloudSourceDialogOpen && (
        <RawTableCloudSourceDialog
          initialSource={cloudMirror}
          onClose={() => setCloudSourceDialogOpen(false)}
          onSelect={(source) =>
            chooseSource('cloud', { sourceKind: 'cloud', cloudMirror: source, dataProcessing })
          }
        />
      )}
      <WorkbenchVersionsDialog
        open={versionsDialogOpen}
        onOpenChange={setVersionsDialogOpen}
        versions={normalizerVersions}
        currentVersion={currentNormalizerVersion}
        currentVersionId={customizeArtifactVersionId}
        loading={normalizerVersionsLoading}
        deletingVersionId={deletingNormalizerVersionId}
        publishingVersionId={customizeVersionActionId}
        blockedVersions={blockedVersions}
        headerTestId="normalizer-versions-header"
        sourceOf={(version) =>
          t(
            version.source === 'manual'
              ? 'scripts.source.manual'
              : version.source === 'ai_repair'
                ? 'scripts.source.ai_repair'
                : 'scripts.source.rule'
          )
        }
        onDelete={(version) => void deleteSpecificNormalizerVersion(version)}
        onOpen={(version) => {
          if (
            dataProcessing.strategy !== 'customize' ||
            previewLoading ||
            fixing ||
            customizeGenerating
          )
            return;
          if (version.id !== customizeArtifactVersionId)
            updateDataProcessing({
              ...dataProcessing,
              artifactId: version.artifactId,
              artifactVersionId: version.id,
              artifactVersionStatus: version.status,
              rulePrompt: version.rulePrompt,
              fileTreeHash: version.fileTreeHash,
              dependencyLockHash: version.dependencyLockHash ?? undefined,
              runtime: version.runtime,
              entrypoint: version.entrypoint,
              dependencyPrepare: version.dependencyPrepare,
              sourceSummaryHash: version.sourceSummaryHash ?? undefined,
            });
          setPreviewRun(null);
          setPreviewData(null);
          setPreviewError(null);
          setFixInfo(null);
          setCustomizeStep('review');
          setVersionsDialogOpen(false);
        }}
        onPublish={(version) => void applyNormalizerVersion(version)}
      />
      {secretReview.dialog}
      {previewOpen && (
        <RawTablePreviewDialog
          tableKind="raw"
          title={
            normalizerReport
              ? t(
                  previewRun?.suspicious?.reason === t('fixError.userRejected')
                    ? 'fixError.userRejectedTitle'
                    : 'fixError.previewFailedTitle',
                  { version: previewVersionLabel }
                )
              : localName.trim() || rawTable?.name || undefined
          }
          preview={normalizerReport ? null : previewData}
          isLoading={previewLoading}
          error={normalizerReport ? normalizerReport.message : previewError}
          errorContent={
            normalizerReport && previewRun ? (
              <FixErrorPanel
                report={normalizerReport}
                inputLabel={sourceInputLabel}
                note={fixNote}
                onNoteChange={setFixNote}
                autoFixRounds={autoFixRounds}
                onAutoFixRoundsChange={setAutoFixRounds}
                onOpenLocation={(location) => {
                  setPreviewOpen(false);
                  setCustomizeStep('review');
                  setSelectedNormalizerFilePath(location.file);
                  setCodeView('full');
                  setFocusLine({ path: location.file, line: location.line });
                }}
                onFix={startPreviewFix}
                busy={fixing}
                disabled={customizeGenerating || !previewVersion}
                title={t(
                  previewRun?.suspicious?.reason === t('fixError.userRejected')
                    ? 'fixError.userRejectedTitle'
                    : 'fixError.previewFailedTitle',
                  { version: previewVersionLabel }
                )}
                footerNote={
                  normalizerFixTarget.overwrite
                    ? t('fixError.footerOverwrite', { base: previewVersionLabel })
                    : t('fixError.footerNew', {
                        base: previewVersionLabel,
                        next: normalizerFixTarget.version,
                      })
                }
                t={t}
              />
            ) : undefined
          }
          currentPage={previewPage}
          onPageChange={(page) => void previewCustomizeDraft(page)}
          onClose={() => setPreviewOpen(false)}
          subtitle={
            !normalizerReport && currentNormalizerVersion
              ? `${t('data.rawTables.editor.versionNumber', {
                  version: currentNormalizerVersion.version,
                })} · ${t(
                  currentNormalizerVersion.status === 'published'
                    ? 'data.rawTables.editor.publishedVersion'
                    : currentNormalizerVersion.status === 'archived'
                      ? 'data.rawTables.editor.versionStatusArchived'
                      : 'data.rawTables.editor.versionStatusDraft'
                )}`
              : undefined
          }
          footer={
            !normalizerReport && !previewLoading && previewData ? (
              <>
                <span
                  className="flex min-w-0 flex-1 items-center gap-1.5 truncate px-3 text-[12px] text-text-primary"
                  data-testid="raw-result-explain"
                >
                  <Check className="h-3.5 w-3.5 flex-shrink-0 text-success" />
                  <span className="truncate">
                    {showingFix && fixInfo
                      ? fixInfo.text
                      : t('data.rawTables.editor.resultExplain', {
                          rows: previewData.totalRows,
                          cols: previewData.columns.length,
                        })}
                  </span>
                </span>
                <div className="flex flex-shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={openUserFix}
                    data-testid="raw-result-wrong"
                    className={`${pillSecondaryClass} h-8 px-3.5 text-xs`}
                  >
                    <Wand2 className="h-3.5 w-3.5" />
                    {t('data.rawTables.editor.resultWrong')}
                  </button>
                  {currentNormalizerVersion && !isCustomizeConfirmed ? (
                    <button
                      type="button"
                      disabled={!!customizeVersionActionId || !!checkBlock}
                      onClick={() => {
                        setPreviewOpen(false);
                        void applyNormalizerVersion(currentNormalizerVersion);
                      }}
                      data-testid="raw-preview-publish"
                      className={`${pillPrimaryClass} h-8 px-4 text-xs`}
                    >
                      <Upload className="h-3.5 w-3.5" />
                      {t('data.rawTables.editor.publishNormalizer')}
                    </button>
                  ) : null}
                </div>
              </>
            ) : undefined
          }
        />
      )}
    </>
  );
}
