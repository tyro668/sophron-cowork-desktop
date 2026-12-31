import { markPersonalAnalysisKeyDisconnected } from './data/cloud-connection-state';
import { scriptFilesGenerator } from './automation/script-generator';
import { createRawTableReimporter } from '../automation/raw-table-reimport';
import { setSkillUsageSink } from '../skills/skill-usage';
import * as fs from 'fs';
import { join } from 'path';
import { APP_INTERNAL_NAME } from '../../shared/branding';
import { AutomationRunner } from '../automation/automation-runner';
import { AutomationScheduler } from '../automation/automation-scheduler';
import { AutomationService } from '../automation/automation-service';
import { createAutomationStore } from '../automation/automation-store';
import { AutomationActionRegistry } from '../automation/automation-action-registry';
import {
  createDefaultAutomationActionRegistry,
  registerPreviewAction,
} from '../automation/default-actions';
import { ScriptPackageService } from '../automation/script-packages/service';
import { setupExecGuard } from '../exec-guard/setup';
import { createSqliteScriptVersionStore } from '../automation/script-packages/version-store';
import { createScriptPackageAgentRuntimeExtension } from '../automation/script-packages/agent-tools';
import { createAutomationAgentRuntimeExtension } from '../automation/tools';
import { AutomationToolService } from '../automation/tools/service';
import { configStore } from '../config/config-store';
import { resumeLmbpGateway } from '../config/lmbp-gateway';
import { LmbpStorage } from '../config/lmbp-storage';
import { settingsStore } from '../config/settings-store';
import { setPermissionRules } from '../config/permission-rules-store';
import { getPermissionRulesForPolicy } from '../../shared/permission-policies';
import { createDataAgentRuntimeExtension } from '../data/data-agent-extension';
import { DataCommandService } from '../data/data-command-service';
import { createDataPipelineLlmUsageRecorder } from '../data/data-pipeline-llm-usage-recorder';
import { createDataPipelineStore } from '../data/data-pipeline-store';
import { DataToolService } from '../data/data-tool-service';
import { createLlmRawTableNormalizerProjectGenerator } from '../data/raw-table-normalizer-generator';
import { RequirementAnalysisReceiptStore } from '../data/requirement-analysis-receipt-store';
import { AgentRuntimeExtensionManager } from '../extensions/agent-runtime-extension-manager';
import { rescheduleAutomations } from './automation/service';
import { MemoryExtension } from '../memory/memory-extension';
import { MemoryLLMClient } from '../memory/memory-llm-client';
import { MemoryService } from '../memory/memory-service';
import { remoteConfigStore } from '../remote/remote-config-store';
import { remoteManager, type AgentExecutor } from '../remote/remote-manager';
import { startCloudDatasource } from './cloud-datasource/runtime';
import { SessionManager } from '../session/session-manager';
import { PluginCatalogService } from '../skills/plugin-catalog-service';
import { PluginRuntimeService } from '../skills/plugin-runtime-service';
import { SkillsManager } from '../skills/skills-manager';
import { log, logWarn, logError, setDevLogsEnabled } from '../utils/logger';
import { coreContext, desktopAuthService } from './context';
import {
  resolveAgentRuntimeConfigForAuth,
  resolveModelRuntimeConfigForAutomation,
  resolveAppConfigForAuth,
} from './runtime-config';
import {
  initializeWorkingDir,
  getSessionWorkspaceError,
  getWorkspacePathUnsupportedReason,
  setWorkingDir,
} from './workdir';
import { host } from '#sophorn-host';
import { initDatabase } from '../db/database';
import { publish } from './outputs';
import { routeEvent } from './events';

export interface StartupPolicy {
  paused: (service: 'automation' | 'connections' | 'gateway') => boolean;
  switchingLibraries: boolean;
}

/** One profile per process. Only start background work explicitly enabled by the host. */
export async function startCore({
  paused: isMigrationPaused,
  switchingLibraries,
}: StartupPolicy): Promise<void> {
  if (coreContext.appDatabase) throw new Error('Core already started');
  const db = initDatabase();
  coreContext.appDatabase = db;
  if (host.interactive && configStore.isConfigured()) configStore.applyToEnv();
  // Apply dev logs setting from config
  const enableDevLogs = configStore.get('enableDevLogs');
  setDevLogsEnabled(enableDevLogs);
  if (!isMigrationPaused('gateway')) {
    const gatewayStorage = new LmbpStorage(db.raw, settingsStore.secrets, host.userData);
    void resumeLmbpGateway(gatewayStorage).catch((error) =>
      logWarn('[LMBP] Could not resume local pairing:', error)
    );
  }
  setPermissionRules(
    getPermissionRulesForPolicy(configStore.get('permissionPolicy')),
    configStore.get('permissionPolicy')
  );

  log(`=== ${APP_INTERNAL_NAME} Starting ===`);
  log('Settings database:', configStore.getPath());
  log('Is configured:', configStore.isConfigured());
  log(`[Runtime] Using ${APP_INTERNAL_NAME} agent SDK for all providers`);
  log('Developer logs:', enableDevLogs ? 'Enabled' : 'Disabled');
  initializeWorkingDir(db);
  log('Working directory:', coreContext.currentWorkingDir || '(none)');
  remoteManager.setDefaultWorkingDirectory(coreContext.currentWorkingDir || undefined);
  setSkillUsageSink(db.skillInvocations ?? null);
  coreContext.recordDataPipelineLlmUsage = createDataPipelineLlmUsageRecorder(db);
  const initializedDataPipelineStore = createDataPipelineStore(
    join(host.userData, 'data', 'workspace.duckdb'),
    {
      metadataDb: db,
      normalizersRoot: join(host.userData, 'normalizers'),
    }
  );
  coreContext.dataPipelineStore = initializedDataPipelineStore;

  coreContext.pluginRuntimeService = new PluginRuntimeService(new PluginCatalogService());
  coreContext.memoryService = new MemoryService(db, {
    llmClient: new MemoryLLMClient(() => resolveAppConfigForAuth(configStore.getAll())),
  });
  const requirementAnalysisReceipts = new RequirementAnalysisReceiptStore();
  coreContext.dataCommandService = new DataCommandService(
    initializedDataPipelineStore,
    createLlmRawTableNormalizerProjectGenerator(() =>
      resolveAppConfigForAuth(configStore.getAll())
    ),
    () => configStore.get('personalAnalysis'),
    {
      onPipelineCompleted: (task) => publish('pipeline.completed', task),
      onPersonalAnalysisKeyRejected: markPersonalAnalysisKeyDisconnected,
      getPersonalAnalysisConnection: (rejectedToken) =>
        desktopAuthService.getPersonalAnalysisConnection(rejectedToken),
      recordLlmUsage: (event) => coreContext.recordDataPipelineLlmUsage?.(event),
      requirementAnalysisReceipts,
    }
  );
  const dataToolService = new DataToolService(
    coreContext.dataCommandService,
    requirementAnalysisReceipts
  );
  const extensionManager = new AgentRuntimeExtensionManager([
    new MemoryExtension(coreContext.memoryService),
    createDataAgentRuntimeExtension(dataToolService),
  ]);

  // Initialize session manager before creating an interactive window.
  // This avoids session.start racing the startup path and hitting a null manager.
  coreContext.sessionManager = new SessionManager(
    db,
    routeEvent,
    coreContext.pluginRuntimeService,
    extensionManager,
    (session) => publish('session.completed', session),
    resolveAgentRuntimeConfigForAuth,
    resolveModelRuntimeConfigForAutomation,
    host.interactive
  );
  coreContext.skillsManager = new SkillsManager(db, {
    getConfiguredGlobalSkillsPath: () => configStore.get('globalSkillsPath') || '',
    setConfiguredGlobalSkillsPath: (nextPath: string) => {
      configStore.update({ globalSkillsPath: nextPath });
    },
    watchStorage: !isMigrationPaused('connections'),
  });
  coreContext.skillsManager.onStorageChanged((event) => {
    routeEvent({
      type: 'skills.storageChanged',
      payload: event,
    });
  });
  // pi-ai handles model routing natively — no proxy warmup needed

  // Finish metadata upgrades (including legacy output-action migration) before scheduling.
  await initializedDataPipelineStore.initializeMetadata();
  coreContext.automationStore = createAutomationStore(db);
  coreContext.automationStore.migrateScheduledTasks();
  const recoveredAutomationRuns = coreContext.automationStore.recoverInterruptedRuns();
  if (
    recoveredAutomationRuns.failedRunningRuns > 0 ||
    recoveredAutomationRuns.cancelledQueuedRuns > 0 ||
    recoveredAutomationRuns.releasedAutomations > 0
  ) {
    log('[Automation] Recovered interrupted runs:', recoveredAutomationRuns);
  }
  const secretStore = setupExecGuard({
    userData: host.userData,
    appConfig: () => configStore.getAll(),
  });
  coreContext.scriptPackages = new ScriptPackageService({
    rootDir: join(host.userData, 'scripts'),
    versions: createSqliteScriptVersionStore(db.raw),
    secrets: secretStore,
  });
  const automationActionRegistry = host.interactive
    ? createDefaultAutomationActionRegistry({
        scriptPackages: coreContext.scriptPackages,
        scriptGenerator: scriptFilesGenerator,
        dataPipelineStore: initializedDataPipelineStore,
        automationStore: coreContext.automationStore,
        dataCommandService: coreContext.dataCommandService ?? undefined,
        sessionManager: coreContext.sessionManager,
        resolveProjectCwd: (projectId) => db.projects?.get(projectId)?.cwd ?? null,
        resolveModelRuntimeConfig: resolveModelRuntimeConfigForAutomation,
        sendSessionUpdate: (started) => {
          routeEvent({
            type: 'session.update',
            payload: { sessionId: started.id, updates: started },
          });
        },
      })
    : new AutomationActionRegistry();
  if (!host.interactive)
    registerPreviewAction(automationActionRegistry, {
      dataPipelineStore: initializedDataPipelineStore,
    });
  const automationRunner = new AutomationRunner({
    store: coreContext.automationStore,
    registry: automationActionRegistry,
    notifyRunFinished: (automation, run) => publish('automation.completed', { automation, run }),
  });
  coreContext.automationService = new AutomationService({
    store: coreContext.automationStore,
    runner: automationRunner,
    registry: automationActionRegistry,
  });
  initializedDataPipelineStore.setOutputCommitListener((ids) => {
    if (isMigrationPaused('automation')) return;
    void coreContext.automationService?.runForResultTables(ids).catch((error) => {
      logWarn('[Automation] Output change dispatch failed:', error);
    });
  });
  initializedDataPipelineStore.setTableCommitListener((tableId, operation) => {
    if (isMigrationPaused('automation')) return;
    const service = coreContext.automationService;
    const task =
      operation === 'rebind_output'
        ? service?.runForResultTables([tableId])
        : service?.runForRawTables([tableId]);
    void task?.catch((error) => {
      logWarn('[Automation] Table change dispatch failed:', error);
    });
    // A reimport may have moved the table to a new source file — re-resolve watches.
    coreContext.automationScheduler?.refreshTableWatchers();
  });
  coreContext.automationScheduler = new AutomationScheduler(coreContext.automationService, {
    resolveProjectCwd: (projectId) => db.projects?.get(projectId)?.cwd ?? null,
    resolveRawTableWatchTargets: async (rawTableIds) => {
      const targets = [];
      for (const rawTableId of rawTableIds) {
        const record = await initializedDataPipelineStore
          .getRawTableRecord(rawTableId)
          .catch(() => null);
        if (!record?.sourcePath || !['csv', 'excel', 'folder'].includes(record.sourceKind))
          continue;
        if (!fs.existsSync(record.sourcePath)) continue;
        targets.push({
          rawTableId,
          sourcePath: record.sourcePath,
          kind: (record.sourceKind === 'folder' ? 'dir' : 'file') as 'dir' | 'file',
        });
      }
      return targets;
    },
    reimportRawTable: createRawTableReimporter(initializedDataPipelineStore),
  });
  const automationToolService = new AutomationToolService({
    automationService: coreContext.automationService,
    dataPipelineStore: initializedDataPipelineStore,
    projectExists: (projectId) => Boolean(db.projects?.get(projectId)),
    onAutomationsChanged: rescheduleAutomations,
    scriptPackages: coreContext.scriptPackages ?? undefined,
  });
  extensionManager.register(createAutomationAgentRuntimeExtension(automationToolService));
  extensionManager.register(createScriptPackageAgentRuntimeExtension(coreContext.scriptPackages));

  if (!isMigrationPaused('connections')) coreContext.sessionManager.restorePendingTurns();
  if (!isMigrationPaused('automation')) {
    if (switchingLibraries) {
      db.raw.transaction(() => coreContext.automationService?.rescheduleAfterSwitch())();
    }
    coreContext.automationScheduler.start();
  }

  // 初始化远程管理器
  remoteManager.setEventSink(routeEvent);
  const agentExecutor: AgentExecutor = {
    getMcpTool: (name) => coreContext.sessionManager?.getMCPManager().getTool(name),
    startSession: async (title, prompt, cwd) => {
      if (!coreContext.sessionManager) throw new Error('Session manager not initialized');
      const workspaceError = getSessionWorkspaceError(cwd);
      if (workspaceError) throw new Error(workspaceError);
      return (await coreContext.sessionManager.startSession(title, prompt, cwd)).session;
    },
    continueSession: async (sessionId, prompt, content, cwd) => {
      if (!coreContext.sessionManager) throw new Error('Session manager not initialized');
      if (cwd) {
        const result = await setWorkingDir(cwd, sessionId);
        if (!result.success) {
          throw new Error(result.error || 'Failed to update working directory');
        }
      }
      await coreContext.sessionManager.continueSession(sessionId, prompt, content);
    },
    waitForSessionIdle: async (sessionId) => {
      if (!coreContext.sessionManager) throw new Error('Session manager not initialized');
      await coreContext.sessionManager.waitForSessionIdle(sessionId);
    },
    stopSession: async (sessionId) => {
      if (!coreContext.sessionManager) throw new Error('Session manager not initialized');
      await coreContext.sessionManager.stopSession(sessionId);
    },
    validateWorkingDirectory: async (cwd) => {
      const unsupportedReason = getWorkspacePathUnsupportedReason(cwd);
      if (unsupportedReason) {
        return unsupportedReason;
      }
      if (!fs.existsSync(cwd)) {
        return 'Directory does not exist';
      }
      return null;
    },
  };
  remoteManager.setAgentExecutor(agentExecutor);

  // 云数据源（本地宝）：配置有效且自动连接（默认开启）时在启动时连接云端
  try {
    if (!isMigrationPaused('connections')) startCloudDatasource();
  } catch (error) {
    logError('[App] Failed to start cloud connection:', error);
  }

  // 远程控制启用时启动
  if (!isMigrationPaused('connections') && remoteConfigStore.isEnabled()) {
    remoteManager.start().catch((error) => {
      logError('[App] Failed to start remote control:', error);
    });
  }
}
