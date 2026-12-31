import { host } from '#sophorn-host';
import { isMigrationPaused } from '../migration/libraries';
/**
 * @module main/session/session-manager
 *
 * Session lifecycle manager (957 lines).
 *
 * Responsibilities:
 * - Session CRUD: create, continue, stop, delete, list
 * - Chat history persistence to SQLite via DatabaseInstance
 * - Workspace-scoped sessions with sandbox integration
 * - Delegates AI execution to AgentRunner
 *
 * Dependencies: database, agent-runner, config-store, mcp-manager, sandbox-adapter
 */
import { v4 as uuidv4 } from 'uuid';
import * as fs from 'fs';
import * as path from 'path';
import type {
  Session,
  Message,
  ServerEvent,
  PermissionResult,
  ContentBlock,
  TextContent,
  TraceStep,
  FileAttachmentContent,
  CloudTableAttachmentContent,
  AgentRuntimeConfig,
  QueuedTurn,
  QueuedTurnMode,
} from '../../shared/contracts';
import type {
  DatabaseInstance,
  MessageRow,
  ProjectRow,
  SessionRow,
  TraceStepRow,
} from '../db/database';
import { SessionSearch } from './session-search-client';
import { PathResolver } from '../sandbox/path-resolver';
import {
  SandboxAdapter,
  getSandboxAdapter,
  initializeSandbox,
  reinitializeSandbox,
} from '../sandbox/sandbox-adapter';
import { SandboxSync } from '../sandbox/sandbox-sync';
import { AgentRunner, type PendingSteerEntry } from '../agent/agent-runner';
import { toPiImageContent } from '../agent/agent-protocol-safety';
import { configStore } from '../config/config-store';
import { MCPManager } from '../mcp/mcp-manager';
import { mcpConfigStore } from '../mcp/mcp-config-store';
import { PluginRuntimeService } from '../skills/plugin-runtime-service';
import { AgentRuntimeExtensionManager } from '../extensions/agent-runtime-extension-manager';
import {
  buildCloudTableAttachmentPrompt,
  buildFileAttachmentPrompt,
} from '../prompts/conversation-context';
import {
  clearSessionPermissionRules,
  forgetSessionPermissions,
  setSessionPermissionRules,
} from '../config/permission-rules-store';
import {
  log,
  logError,
  logWarn,
  logCtx,
  logCtxError,
  runWithLogContext,
  generateTraceId,
} from '../utils/logger';
import { maybeGenerateSessionTitle } from './session-title-flow';
import {
  buildTitlePrompt,
  getDefaultTitleFromPrompt,
  normalizeGeneratedTitle,
} from './session-title-utils';
import { generateTitleWithPiAi } from '../agent/pi-ai-one-shot';
import { buildScheduledTaskTitle } from '../../shared/schedule/task-title';
import { getPermissionRulesForPolicy } from '../../shared/permission-policies';
import { waitWithSignal } from '../utils/wait-with-signal';
import { SessionTurnStore, type AcceptedTurn, type TurnSettings } from './session-turn-store';
import { createSessionTurn, type SessionTurn, type SessionTurnOutcome } from './session-turn';

interface AgentRunnerLike {
  run(
    session: Session,
    prompt: string,
    existingMessages: Message[],
    runtimeConfig: AgentRuntimeConfig | undefined,
    options: QueuedTurnOptions
  ): Promise<SessionTurnOutcome>;
  cancel(sessionId: string): void;
  syncSteeringQueue?(sessionId: string, entries: PendingSteerEntry[]): boolean;
  clearSteeringQueue?(sessionId: string): void;
  clearSdkSession?(sessionId: string): void;
  clearAllSdkSessions?(): void;
  invalidateSkillsSetup?(): void;
}

interface QueuedTurnOptions extends TurnSettings {
  acceptedAt: number;
  turnId: string;
  messageId: string;
}

interface PendingQueueItem {
  prompt: string;
  content: ContentBlock[];
  mode: QueuedTurnMode;
  recovered: boolean;
  runtimeConfig?: AgentRuntimeConfig;
  options: QueuedTurnOptions;
  finish: (outcome: SessionTurnOutcome) => void;
}

interface SessionPromptQueue {
  pending: PendingQueueItem[];
  activeTurnId?: string;
  controller: AbortController;
  idleWaiters: Set<() => void>;
}

type RuntimeConfigResolver = (
  config?: AgentRuntimeConfig | null
) => AgentRuntimeConfig | undefined | Promise<AgentRuntimeConfig | undefined>;

const WORKSPACE_MOUNT_VIRTUAL_PATH = '/mnt/workspace';
const TITLE_GENERATION_TIMEOUT_MS = 20000;

export class SessionManager {
  private db: DatabaseInstance;
  private readonly turnStore: SessionTurnStore;
  private recovered = false;
  private readonly mcpReady: Promise<void>;
  private emitEvent: (event: ServerEvent) => void;
  private pathResolver: PathResolver;
  private sandboxAdapter: SandboxAdapter;
  private agentRunner!: AgentRunnerLike;
  private mcpManager: MCPManager;
  private pluginRuntimeService?: PluginRuntimeService;
  private extensionManager?: AgentRuntimeExtensionManager;
  private readonly promptQueues = new Map<string, SessionPromptQueue>();
  private unattendedSessions = new Set<string>();
  private pendingPermissions = new Map<
    string,
    { sessionId: string; toolName: string; resolve: (result: PermissionResult) => void }
  >();
  private pendingSudoPasswords: Map<
    string,
    { sessionId: string; resolve: (password: string | null) => void }
  > = new Map();
  private sandboxInitPromises: Map<string, Promise<void>> = new Map();
  private sessionTitleAttempts: Set<string> = new Set();
  private titleGenerationTokens: Map<string, symbol> = new Map();
  private messageCache: Map<string, Message[]> = new Map();
  private suppressedCompletionNotifications = new Set<string>();
  private readonly onSessionCompleted?: (session: Session) => void;
  private readonly resolveRuntimeConfig?: RuntimeConfigResolver;
  private static readonly MAX_CACHE_SIZE = 100;

  constructor(
    db: DatabaseInstance,
    emitEvent: (event: ServerEvent) => void,
    pluginRuntimeService?: PluginRuntimeService,
    extensionManager?: AgentRuntimeExtensionManager,
    onSessionCompleted?: (session: Session) => void,
    resolveRuntimeConfig?: RuntimeConfigResolver,
    private readonly resolveConfigSet?: (id: string) => Promise<AgentRuntimeConfig | null>,
    connectMcp = true
  ) {
    this.db = db;
    this.turnStore = new SessionTurnStore(db.raw);
    this.emitEvent = (event) => {
      if (event.type === 'trace.step') {
        this.saveTraceStep(event.payload.sessionId, event.payload.step);
      }
      if (event.type === 'trace.update') {
        this.updateTraceStep(event.payload.sessionId, event.payload.stepId, event.payload.updates);
      }
      emitEvent(event);
    };
    this.pathResolver = new PathResolver();
    this.sandboxAdapter = getSandboxAdapter();
    this.pluginRuntimeService = pluginRuntimeService;
    this.extensionManager = extensionManager;
    this.onSessionCompleted = onSessionCompleted;
    this.resolveRuntimeConfig = resolveRuntimeConfig;

    // Initialize MCP Manager
    this.mcpManager = new MCPManager();
    this.mcpReady = connectMcp ? this.initializeMCP() : Promise.resolve();

    // Create agent runner based on current config
    this.createAgentRunner();

    log('[SessionManager] Initialized with persistent database and MCP support');
  }

  /**
   * Create agent runner based on current config
   * Can be called to recreate runner when config changes
   */
  private createAgentRunner(): void {
    this.agentRunner = new AgentRunner(
      {
        sendToRenderer: this.emitEvent,
        saveMessage: (message: Message) => this.saveMessage(message),
        database: this.db,
        sessionExists: (sessionId) => Boolean(this.db.sessions.get(sessionId)),
        requestSudoPassword: (sessionId: string, toolUseId: string, command: string) =>
          this.requestSudoPassword(sessionId, toolUseId, command),
        requestPermission: (
          sessionId: string,
          toolUseId: string,
          toolName: string,
          input: Record<string, unknown>,
          signal?: AbortSignal
        ) => this.requestPermission(sessionId, toolUseId, toolName, input, signal),
      },
      this.pathResolver,
      this.mcpManager,
      this.pluginRuntimeService,
      undefined,
      this.extensionManager
    );
    log('[SessionManager] Using sophron agent runner');
  }

  /**
   * Notify that API config changed.
   * Model/apiKey/baseUrl changes are picked up per-query via configStore.getAll()
   * and hot-swapped via piSession.setModel(). No need to recreate the runner.
   */
  reloadConfig(): void {
    log('[SessionManager] API config changed — will apply on next query');
  }

  /**
   * Reinitialize MCP servers (call only when MCP config actually changes)
   */
  async reloadMCP(): Promise<void> {
    log('[SessionManager] Reloading MCP servers');
    await this.initializeMCP();
  }

  /**
   * Invalidate skills setup so the next query re-links skills.
   * Call after skill install/uninstall/toggle.
   */
  invalidateSkillsSetup(): void {
    this.agentRunner?.invalidateSkillsSetup?.();
  }

  /**
   * Reinitialize sandbox adapter (call only when sandbox config changes)
   */
  async reloadSandbox(): Promise<void> {
    await this.reinitializeSandboxAsync();
  }

  /**
   * Reinitialize sandbox adapter asynchronously
   */
  private async reinitializeSandboxAsync(): Promise<void> {
    try {
      log('[SessionManager] Reinitializing sandbox adapter...');
      await reinitializeSandbox();
      this.sandboxAdapter = getSandboxAdapter();
      log('[SessionManager] Sandbox adapter reinitialized, mode:', this.sandboxAdapter.mode);
    } catch (error) {
      logError('[SessionManager] Failed to reinitialize sandbox:', error);
    }
  }

  /**
   * Initialize MCP servers from configuration
   */
  private async initializeMCP(): Promise<void> {
    if (isMigrationPaused('connections')) return;
    try {
      const servers = mcpConfigStore.getEnabledServers();
      await this.mcpManager.initializeServers(servers);
      log(`[SessionManager] Initialized ${servers.length} MCP servers`);
    } catch (error) {
      logError('[SessionManager] Failed to initialize MCP servers:', error);
      this.emitEvent({
        type: 'error',
        payload: {
          message: `Failed to initialize MCP servers: ${error instanceof Error ? error.message : String(error)}`,
        },
      });
    }
  }

  /**
   * Get MCP manager instance
   */
  getMCPManager(): MCPManager {
    return this.mcpManager;
  }

  /**
   * Get sandbox adapter instance
   */
  getSandboxAdapter(): SandboxAdapter {
    return this.sandboxAdapter;
  }

  /** Persist a draft without enqueuing a model turn or granting tool access. */
  createDraft(title: string, projectId: string): Session {
    const project = this.db.projects?.get(projectId);
    if (!project) throw new Error('Project not found');
    const session = this.createSession(title, project.cwd, []);
    this.saveSession(session);
    return session;
  }

  // Create and start a new session
  async startSession(
    title: string,
    prompt: string,
    cwd?: string,
    allowedTools?: string[],
    content?: ContentBlock[],
    memoryEnabled?: boolean,
    runtimeConfig?: AgentRuntimeConfig,
    options?: TurnSettings
  ): Promise<{ session: Session; turn: SessionTurn }> {
    log('[SessionManager] Starting new session:', title);

    const session = this.createSession(
      title,
      cwd,
      allowedTools,
      memoryEnabled,
      runtimeConfig?.model
    );

    const turn = this.enqueuePrompt(
      session,
      prompt,
      content,
      options,
      () => this.saveSession(session),
      runtimeConfig
    );
    return { session, turn };
  }

  // Create a new session object
  private buildMountedPaths(cwd?: string, folders?: string[]): Session['mountedPaths'] {
    const allFolders: string[] = [];
    const seen = new Set<string>();
    const add = (dir?: string) => {
      const trimmed = dir?.trim();
      if (!trimmed || seen.has(trimmed)) return;
      seen.add(trimmed);
      allFolders.push(trimmed);
    };
    add(cwd);
    for (const folder of folders ?? []) {
      add(folder);
    }
    if (allFolders.length === 0) {
      return [];
    }
    return allFolders.map((real, index) => ({
      virtual:
        index === 0 ? WORKSPACE_MOUNT_VIRTUAL_PATH : `${WORKSPACE_MOUNT_VIRTUAL_PATH}-${index + 1}`,
      real,
    }));
  }

  private getProjectFolders(project?: ProjectRow): string[] {
    if (!project) return [];
    const primary = project.cwd?.trim();
    const out: string[] = [];
    if (primary) out.push(primary);
    if (project.folders_json) {
      try {
        const parsed = JSON.parse(project.folders_json);
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (typeof item === 'string' && item.trim() && !out.includes(item.trim())) {
              out.push(item.trim());
            }
          }
        }
      } catch {
        // Ignore malformed legacy folders_json.
      }
    }
    return out;
  }

  private ensureProject(cwd?: string): ProjectRow | undefined {
    const trimmed = cwd?.trim();
    if (!trimmed || !this.db.projects?.ensureForCwd) {
      return undefined;
    }
    return this.db.projects.ensureForCwd(trimmed);
  }

  private parseStoredMountedPaths(row: SessionRow): Session['mountedPaths'] {
    try {
      return JSON.parse(row.mounted_paths);
    } catch (e) {
      logError('[SessionManager] Failed to parse mounted_paths:', e);
      return [];
    }
  }

  private parseAllowedTools(row: SessionRow): string[] {
    try {
      return JSON.parse(row.allowed_tools);
    } catch (e) {
      logError('[SessionManager] Failed to parse allowed_tools:', e);
      return [];
    }
  }

  private rowToSession(row: SessionRow): Session {
    const cwd = row.cwd || undefined;
    return {
      id: row.id,
      title: row.title,
      agentSessionId: row.agent_session_id || undefined,
      openaiThreadId: row.openai_thread_id || undefined,
      status: row.status as Session['status'],
      projectId: row.project_id || undefined,
      projectName: row.project_name || undefined,
      cwd,
      mountedPaths:
        this.parseStoredMountedPaths(row).length > 0
          ? this.parseStoredMountedPaths(row)
          : this.buildMountedPaths(cwd),
      allowedTools: this.parseAllowedTools(row),
      memoryEnabled: row.memory_enabled === 1,
      model: row.model || undefined,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  private createSession(
    title: string,
    cwd?: string,
    allowedTools?: string[],
    memoryEnabled?: boolean,
    modelOverride?: string
  ): Session {
    const now = Date.now();
    // Prefer frontend-provided cwd; fallback to env vars if provided
    const envCwd = process.env.COWORK_WORKDIR || process.env.WORKDIR || process.env.DEFAULT_CWD;
    const effectiveCwd = cwd || envCwd;
    const project = this.ensureProject(effectiveCwd);
    const resolvedMemoryEnabled =
      typeof memoryEnabled === 'boolean'
        ? memoryEnabled
        : configStore.get('memoryEnabled') !== false;
    return {
      id: uuidv4(),
      title,
      status: 'idle',
      projectId: project?.id,
      projectName: project?.name || undefined,
      cwd: effectiveCwd,
      mountedPaths: this.buildMountedPaths(effectiveCwd, this.getProjectFolders(project)),
      allowedTools: allowedTools || [
        'askuserquestion',
        'todowrite',
        'todoread',
        'webfetch',
        'websearch',
        'read',
        'write',
        'edit',
        'list_directory',
        'glob',
        'grep',
      ],
      memoryEnabled: resolvedMemoryEnabled,
      model: modelOverride || configStore.get('model') || undefined,
      createdAt: now,
      updatedAt: now,
    };
  }

  // Save session to database
  private saveSession(session: Session) {
    this.db.sessions.create({
      id: session.id,
      title: session.title,
      agent_session_id: session.agentSessionId || null,
      openai_thread_id: session.openaiThreadId || null,
      status: session.status,
      project_id: session.projectId || null,
      cwd: session.projectId ? null : session.cwd || null,
      mounted_paths: JSON.stringify(session.mountedPaths),
      allowed_tools: JSON.stringify(session.allowedTools),
      memory_enabled: session.memoryEnabled ? 1 : 0,
      model: session.model || null,
      created_at: session.createdAt,
      updated_at: session.updatedAt,
    });
  }

  // Load session from database
  private loadSession(sessionId: string): Session | null {
    const row = this.db.sessions.get(sessionId);
    if (!row) return null;
    return this.rowToSession(row);
  }

  hasPendingPrompts(): boolean {
    return this.promptQueues.size > 0;
  }

  // List all sessions
  listSessions(): Session[] {
    const rows = this.db.sessions.getAll();

    return rows.map((row) => this.rowToSession(row));
  }

  private readonly search = new SessionSearch();
  searchSessions(query: string, limit?: number) {
    return this.search.find(this.db, query, limit);
  }

  // Continue an existing session
  async continueSession(
    sessionId: string,
    prompt: string,
    content?: ContentBlock[],
    options?: TurnSettings & { messageId?: string }
  ): Promise<SessionTurn> {
    log('[SessionManager] Continuing session:', sessionId);

    const session = this.loadSession(sessionId);
    if (!session) {
      throw new Error(`Session not found: ${sessionId}`);
    }

    return this.enqueuePrompt(session, prompt, content, options);
  }

  getQueuedTurns(sessionId: string): QueuedTurn[] {
    const queue = this.promptQueues.get(sessionId);
    if (!queue) return [];
    return queue.pending.map((item) => ({
      turnId: item.options.turnId,
      messageId: item.options.messageId,
      prompt: item.prompt,
      content: item.content,
      mode: item.mode,
      createdAt: item.options.acceptedAt,
    }));
  }

  private broadcastQueue(sessionId: string): void {
    this.emitEvent({
      type: 'session.queue.updated',
      payload: {
        sessionId,
        items: this.getQueuedTurns(sessionId),
      },
    });
  }

  private async prepareSteerPayload(
    session: Session,
    item: PendingQueueItem
  ): Promise<{
    text: string;
    images?: Array<{ type: 'image'; data: string; mimeType: string }>;
  }> {
    let messageContent: ContentBlock[] =
      item.content.length > 0 ? item.content : [{ type: 'text', text: item.prompt } as TextContent];
    messageContent = await this.processFileAttachments(session, messageContent);
    item.content = messageContent;
    this.turnStore.updateContent(item.options.messageId, messageContent);

    let enhancedPrompt = item.prompt;
    const fileAttachments = messageContent.filter(
      (block) => block.type === 'file_attachment'
    ) as FileAttachmentContent[];
    if (fileAttachments.length > 0) {
      enhancedPrompt = `${enhancedPrompt}\n\n${buildFileAttachmentPrompt(fileAttachments)}`;
    }
    const cloudTableAttachments = messageContent.filter(
      (block) => block.type === 'cloud_table_attachment'
    ) as CloudTableAttachmentContent[];
    if (cloudTableAttachments.length > 0) {
      const cloudTableContext = cloudTableAttachments
        .flatMap((block) => block.tables)
        .filter(Boolean);
      if (cloudTableContext.length > 0) {
        enhancedPrompt = `${enhancedPrompt}\n\n${this.formatCloudTableContext(cloudTableContext)}`;
      }
    }

    const images = messageContent
      .filter((block): block is Extract<ContentBlock, { type: 'image' }> => block.type === 'image')
      .map((block) => toPiImageContent(block))
      .filter((img): img is NonNullable<typeof img> => img !== null);

    return {
      text: enhancedPrompt.trim() || item.prompt,
      images: images.length > 0 ? images : undefined,
    };
  }

  private async syncActiveSteering(sessionId: string): Promise<void> {
    const queue = this.promptQueues.get(sessionId);
    if (!queue) {
      this.agentRunner.clearSteeringQueue?.(sessionId);
      return;
    }
    const steerItems = queue.pending.filter((item) => item.mode === 'steer');
    if (steerItems.length === 0) {
      this.agentRunner.syncSteeringQueue?.(sessionId, []);
      return;
    }
    const session = this.loadSession(sessionId);
    if (!session) return;

    const entries: PendingSteerEntry[] = [];
    for (const item of steerItems) {
      // Skip if the item was removed or claimed while preparing attachments.
      if (!queue.pending.includes(item)) continue;
      const payload = await this.prepareSteerPayload(session, item);
      if (!queue.pending.includes(item) || item.mode !== 'steer') continue;
      entries.push({
        turnId: item.options.turnId,
        messageId: item.options.messageId,
        text: payload.text,
        images: payload.images,
        onConsumed: () => {
          const idx = queue.pending.indexOf(item);
          if (idx === -1) return;
          queue.pending.splice(idx, 1);
          const deliveredAt = Date.now();
          if (queue.activeTurnId) {
            this.turnStore.markTurnSteered(
              item.options.turnId,
              queue.activeTurnId,
              item.options.messageId,
              deliveredAt
            );
          } else {
            this.turnStore.finish(item.options.turnId, { status: 'succeeded' });
          }
          this.messageCache.delete(sessionId);
          item.finish({ status: 'succeeded' });
          this.emitEvent({
            type: 'stream.message',
            payload: {
              sessionId,
              message: {
                id: item.options.messageId,
                sessionId,
                role: 'user',
                content: item.content,
                timestamp: deliveredAt,
              },
            },
          });
          this.broadcastQueue(sessionId);
        },
      });
    }
    this.agentRunner.syncSteeringQueue?.(sessionId, entries);
  }

  async setQueuedTurnMode(
    sessionId: string,
    turnId: string,
    mode: QueuedTurnMode
  ): Promise<{ ok: boolean; items: QueuedTurn[] }> {
    const queue = this.promptQueues.get(sessionId);
    const item = queue?.pending.find((entry) => entry.options.turnId === turnId);
    if (!queue || !item) {
      return { ok: false, items: this.getQueuedTurns(sessionId) };
    }
    item.mode = mode;
    this.broadcastQueue(sessionId);
    await this.syncActiveSteering(sessionId);
    return { ok: true, items: this.getQueuedTurns(sessionId) };
  }

  async updateQueuedTurn(
    sessionId: string,
    turnId: string,
    prompt: string,
    content?: ContentBlock[]
  ): Promise<{ ok: boolean; items: QueuedTurn[] }> {
    const queue = this.promptQueues.get(sessionId);
    const item = queue?.pending.find((entry) => entry.options.turnId === turnId);
    if (!queue || !item) {
      return { ok: false, items: this.getQueuedTurns(sessionId) };
    }
    const nextPrompt = prompt.trim();
    const existingNonText = item.content.filter((block) => block.type !== 'text');
    const nextContent: ContentBlock[] =
      content && content.length > 0
        ? content
        : nextPrompt
          ? [{ type: 'text', text: nextPrompt }, ...existingNonText]
          : existingNonText;
    if (nextContent.length === 0) {
      return { ok: false, items: this.getQueuedTurns(sessionId) };
    }

    const updated = this.turnStore.updateQueuedPrompt(
      turnId,
      item.options.messageId,
      nextPrompt,
      nextContent
    );
    if (!updated) {
      return { ok: false, items: this.getQueuedTurns(sessionId) };
    }
    item.prompt = nextPrompt;
    item.content = nextContent;
    this.messageCache.delete(sessionId);
    this.broadcastQueue(sessionId);
    if (item.mode === 'steer') {
      await this.syncActiveSteering(sessionId);
    }
    return { ok: true, items: this.getQueuedTurns(sessionId) };
  }

  reorderQueuedTurn(
    sessionId: string,
    turnId: string,
    direction: 'up' | 'down' | 'top'
  ): { ok: boolean; items: QueuedTurn[] } {
    const queue = this.promptQueues.get(sessionId);
    if (!queue || queue.pending.length < 2) {
      return { ok: false, items: this.getQueuedTurns(sessionId) };
    }
    const index = queue.pending.findIndex((entry) => entry.options.turnId === turnId);
    if (index === -1) {
      return { ok: false, items: this.getQueuedTurns(sessionId) };
    }
    let targetIndex = index;
    if (direction === 'top') targetIndex = 0;
    else if (direction === 'up') targetIndex = Math.max(0, index - 1);
    else if (direction === 'down') targetIndex = Math.min(queue.pending.length - 1, index + 1);
    if (targetIndex === index) {
      return { ok: true, items: this.getQueuedTurns(sessionId) };
    }
    const [moved] = queue.pending.splice(index, 1);
    queue.pending.splice(targetIndex, 0, moved);
    this.turnStore.reorderQueuedTurns(
      sessionId,
      queue.pending.map((entry) => entry.options.turnId)
    );
    this.broadcastQueue(sessionId);
    if (queue.pending.some((entry) => entry.mode === 'steer')) {
      void this.syncActiveSteering(sessionId);
    }
    return { ok: true, items: this.getQueuedTurns(sessionId) };
  }

  removeQueuedTurn(sessionId: string, turnId: string): { ok: boolean; items: QueuedTurn[] } {
    const queue = this.promptQueues.get(sessionId);
    if (!queue) {
      return { ok: false, items: [] };
    }
    const index = queue.pending.findIndex((entry) => entry.options.turnId === turnId);
    if (index === -1) {
      return { ok: false, items: this.getQueuedTurns(sessionId) };
    }
    const [removed] = queue.pending.splice(index, 1);
    this.turnStore.removeQueuedTurn(turnId, removed.options.messageId);
    this.messageCache.delete(sessionId);
    removed.finish({ status: 'cancelled' });
    this.broadcastQueue(sessionId);
    if (removed.mode === 'steer') {
      void this.syncActiveSteering(sessionId);
    }
    return { ok: true, items: this.getQueuedTurns(sessionId) };
  }

  /**
   * Wait until all prompts currently queued for a session have finished.
   * Remote message routing uses this boundary to keep each inbound message
   * associated with the responses produced by its own agent turn.
   */
  waitForSessionIdle(sessionId: string): Promise<void> {
    const queue = this.promptQueues.get(sessionId);
    if (!queue) return Promise.resolve();
    return new Promise((resolve) => queue.idleWaiters.add(resolve));
  }

  async generateSessionTitleFromPrompt(prompt: string): Promise<string> {
    const normalizedPrompt = prompt.trim();
    if (!normalizedPrompt) {
      return 'New Session';
    }

    const generated = await this.withTimeout(
      this.generateTitleWithConfig(buildTitlePrompt(normalizedPrompt)),
      TITLE_GENERATION_TIMEOUT_MS,
      'session-title-preview'
    );
    const normalizedGenerated = normalizeGeneratedTitle(generated);
    return normalizedGenerated ?? getDefaultTitleFromPrompt(normalizedPrompt);
  }

  async generateScheduledTaskTitle(prompt: string): Promise<string> {
    const sessionTitle = await this.generateSessionTitleFromPrompt(prompt);
    return buildScheduledTaskTitle(sessionTitle);
  }

  /**
   * Ensure sandbox is initialized for the session's workspace
   */
  private async ensureSandboxInitialized(session: Session): Promise<void> {
    if (!session.cwd) {
      log('[SessionManager] No workspace directory, skipping sandbox init');
      return;
    }

    // Check if already initialized with this exact workspace
    if (this.sandboxAdapter.initialized && this.sandboxAdapter.workspacePath === session.cwd) {
      return;
    }

    // Check if initialization is already in progress
    const existingPromise = this.sandboxInitPromises.get(session.cwd);
    if (existingPromise) {
      await existingPromise;
      return;
    }

    // Initialize sandbox with workspace
    const initPromise = initializeSandbox({
      workspacePath: session.cwd,
      autoInstall: host.autoInstallSandboxTools,
    }).then(() => {
      /* void */
    });

    this.sandboxInitPromises.set(session.cwd, initPromise);

    try {
      await initPromise;
      log('[SessionManager] Sandbox initialized for workspace:', session.cwd);
      log('[SessionManager] Sandbox mode:', this.sandboxAdapter.mode);
    } catch (error) {
      logError('[SessionManager] Failed to initialize sandbox:', error);
      this.emitEvent({
        type: 'error',
        payload: {
          message: `Failed to initialize sandbox: ${error instanceof Error ? error.message : String(error)}`,
        },
      });
      // Continue anyway - sandbox adapter will fallback to native
    } finally {
      this.sandboxInitPromises.delete(session.cwd);
    }
  }

  // Helper: Copy files to session's .tmp directory and sync to sandbox if needed
  private async processFileAttachments(
    session: Session,
    content: ContentBlock[]
  ): Promise<ContentBlock[]> {
    const processedContent: ContentBlock[] = [];

    for (const block of content) {
      if (block.type === 'file_attachment') {
        const fileBlock = block as FileAttachmentContent;

        try {
          // Create .tmp directory if it doesn't exist
          const tmpDir = path.join(session.cwd || process.cwd(), '.tmp');
          if (!fs.existsSync(tmpDir)) {
            fs.mkdirSync(tmpDir, { recursive: true });
            log('[SessionManager] Created .tmp directory:', tmpDir);
          }

          // Get source file path from the file attachment
          const sourcePath = (fileBlock.relativePath || '').trim(); // This is the full path from Electron
          // IMPORTANT: Use path.basename() to extract only the filename, not the full path
          const fallbackFilename = fileBlock.filename || sourcePath || `attachment-${Date.now()}`;
          const destFilename = path.basename(fallbackFilename);
          if (!destFilename) continue;
          const destPath = path.join(tmpDir, destFilename);
          let actualSize = 0;

          // Copy file to .tmp directory
          if (sourcePath === path.join('.tmp', destFilename) && fs.existsSync(destPath)) {
            // A resent message refers to the attachment already staged for this session.
            actualSize = fs.statSync(destPath).size;
          } else if (sourcePath && fs.existsSync(sourcePath)) {
            fs.copyFileSync(sourcePath, destPath);

            // Get actual file size
            const stats = fs.statSync(destPath);
            actualSize = stats.size;

            log(
              '[SessionManager] Copied file:',
              sourcePath,
              '->',
              destPath,
              `(${actualSize} bytes)`
            );
          } else if (fileBlock.inlineDataBase64) {
            const buffer = Buffer.from(fileBlock.inlineDataBase64, 'base64');
            fs.writeFileSync(destPath, buffer);
            actualSize = buffer.length;
            log('[SessionManager] Wrote file from inline data:', destPath, `(${actualSize} bytes)`);
          } else {
            logError(
              '[SessionManager] Source file not found and inline data missing:',
              sourcePath || '(empty path)'
            );
            // Skip this file attachment
            continue;
          }

          // If sandbox is already initialized, sync the file to sandbox as well
          // This handles the case where user attaches files in subsequent messages
          const sandboxPath = SandboxSync.getSandboxPath(session.id);
          if (sandboxPath) {
            const sandboxRelativePath = `.tmp/${destFilename}`;
            log('[SessionManager] Syncing attached file to sandbox:', sandboxRelativePath);
            const syncResult = await SandboxSync.syncFileToSandbox(
              session.id,
              destPath,
              sandboxRelativePath
            );
            if (syncResult.success) {
              log('[SessionManager] File synced to sandbox:', syncResult.sandboxPath);
            } else {
              logError('[SessionManager] Failed to sync file to sandbox:', syncResult.error);
              // Continue anyway - file is in Windows .tmp, agent might still work via /mnt/
            }
          } else {
            // Check for Lima sandbox
            const { LimaSync } = await import('../sandbox/lima-sync');
            const limaSandboxPath = LimaSync.getSandboxPath(session.id);
            if (limaSandboxPath) {
              const sandboxRelativePath = `.tmp/${destFilename}`;
              log('[SessionManager] Syncing attached file to Lima sandbox:', sandboxRelativePath);
              const syncResult = await LimaSync.syncFileToSandbox(
                session.id,
                destPath,
                sandboxRelativePath
              );
              if (syncResult.success) {
                log('[SessionManager] File synced to Lima sandbox:', syncResult.sandboxPath);
              } else {
                logError('[SessionManager] Failed to sync file to Lima sandbox:', syncResult.error);
                // Continue anyway - file is in macOS .tmp, agent might still work via direct access
              }
            }
          }

          // Update the content block with the new relative path and actual size
          const relativePathFromCwd = path.join('.tmp', destFilename);
          const restFileBlock = { ...fileBlock };
          delete restFileBlock.inlineDataBase64;
          processedContent.push({
            ...restFileBlock,
            relativePath: relativePathFromCwd,
            size: actualSize,
          });
        } catch (error) {
          logError('[SessionManager] Error copying file:', error);
          this.emitEvent({
            type: 'error',
            payload: {
              message: `Failed to process file attachment: ${error instanceof Error ? error.message : String(error)}`,
            },
          });
          // Skip this file attachment
        }
      } else {
        // Keep other content blocks as-is
        processedContent.push(block);
      }
    }

    return processedContent;
  }

  private formatCloudTableContext(tables: CloudTableAttachmentContent['tables']): string {
    // This context is for model prompts only. Do not store it in user-visible message content.
    const payload = tables.map((table) => ({
      tableId: table.tableId,
      tableName: table.tableName,
      spaceId: table.spaceId,
      spaceName: table.spaceName,
      projectId: table.projectId,
      projectName: table.projectName,
      datasourceId: table.datasourceId,
      folderId: table.folderId,
      rowCount: table.rowCount,
      columns: table.columns ?? [],
      sampleRows: (table.sampleRows ?? []).slice(0, 5),
      accessMode: table.accessModeLabel,
      connection: table.connectionLabel,
    }));

    return buildCloudTableAttachmentPrompt(payload);
  }

  // Process a prompt using AgentRunner
  private async processPrompt(
    session: Session,
    prompt: string,
    content: ContentBlock[] | undefined,
    options: QueuedTurnOptions,
    signal: AbortSignal,
    snapshot?: AgentRuntimeConfig
  ): Promise<SessionTurnOutcome> {
    const traceId = generateTraceId();
    const context = { sessionId: session.id, traceId };
    return runWithLogContext(context, async (): Promise<SessionTurnOutcome> => {
      logCtx('[SessionManager] Processing prompt for session:', session.id, 'traceId:', traceId);
      logCtx(
        '[SessionManager] Received content:',
        content
          ? JSON.stringify(
              content.map((c) => ({
                type: c.type,
                hasData: !!(c as { source?: { data?: unknown } }).source?.data,
              }))
            )
          : 'none'
      );

      try {
        await this.ensureSandboxInitialized(session);
        if (signal.aborted) return { status: 'cancelled' };

        // Use provided content blocks or fall back to simple text
        let messageContent: ContentBlock[] =
          content && content.length > 0 ? content : [{ type: 'text', text: prompt } as TextContent];

        // Process file attachments - copy to .tmp directory
        messageContent = await this.processFileAttachments(session, messageContent);
        if (signal.aborted) return { status: 'cancelled' };

        logCtx(
          '[SessionManager] Final message content types:',
          messageContent.map((c) => c.type)
        );

        // Build enhanced prompt with file information
        let enhancedPrompt = prompt;
        const fileAttachments = messageContent.filter(
          (c) => c.type === 'file_attachment'
        ) as FileAttachmentContent[];
        if (fileAttachments.length > 0) {
          enhancedPrompt = `${prompt}\n\n${buildFileAttachmentPrompt(fileAttachments)}`;
          logCtx('[SessionManager] Enhanced prompt with file info:', enhancedPrompt);
        }
        const cloudTableAttachments = messageContent.filter(
          (c) => c.type === 'cloud_table_attachment'
        ) as CloudTableAttachmentContent[];
        if (cloudTableAttachments.length > 0) {
          const cloudTableContext = cloudTableAttachments
            .flatMap((block) => block.tables)
            .filter(Boolean);
          if (cloudTableContext.length > 0) {
            const cloudTablePrompt = this.formatCloudTableContext(cloudTableContext);
            enhancedPrompt = `${enhancedPrompt}\n\n${cloudTablePrompt}`;
            logCtx(
              '[SessionManager] Enhanced prompt with cloud table context:',
              cloudTableContext.length,
              'table(s)'
            );
          }
        }

        this.turnStore.updateContent(options.messageId, messageContent);
        this.messageCache.delete(session.id);
        const existingMessages = this.turnStore
          .historyBefore(session.id, options.turnId)
          .map((row) => this.toMessage(row));
        const userMessage: Message = {
          id: options.messageId,
          sessionId: session.id,
          role: 'user',
          content: messageContent,
          timestamp: options.acceptedAt,
        };
        const messagesForContext = [...existingMessages, userMessage];
        let runtimeConfig = snapshot;
        if (options.modelConfigSetId && this.resolveConfigSet && !snapshot) {
          runtimeConfig = (await this.resolveConfigSet(options.modelConfigSetId)) ?? undefined;
          if (!runtimeConfig)
            throw new Error(`Model configuration unavailable: ${options.modelConfigSetId}`);
        } else if (this.resolveRuntimeConfig) {
          runtimeConfig = await this.resolveRuntimeConfig(snapshot);
        }
        if (signal.aborted) return { status: 'cancelled' };
        const currentModel = runtimeConfig?.model || configStore.get('model');
        if (currentModel && currentModel !== session.model) {
          session.model = currentModel;
          this.db.sessions.update(session.id, { model: currentModel });
          this.emitEvent({
            type: 'session.update',
            payload: { sessionId: session.id, updates: { model: currentModel } },
          });
        }

        // Every queued turn carries a rule snapshot, including remote turns that
        // do not provide explicit options. Never consult mutable global rules
        // while the agent is running.
        setSessionPermissionRules(session.id, options.permissionRules, options.permissionPolicy);
        let outcome: SessionTurnOutcome;
        try {
          outcome = await this.agentRunner.run(
            session,
            enhancedPrompt,
            messagesForContext,
            runtimeConfig,
            options
          );
        } finally {
          clearSessionPermissionRules(session.id);
        }

        if (signal.aborted || outcome.status !== 'succeeded') return outcome;
        if (this.extensionManager) {
          const stableMessages = [
            ...existingMessages,
            ...this.turnStore.turnMessages(options.turnId).map((row) => this.toMessage(row)),
          ];
          this.extensionManager
            .afterSessionRun({
              session,
              prompt: enhancedPrompt,
              messages: stableMessages,
            })
            .catch((error) =>
              logCtxError('[SessionManager] Runtime extension post-run hook failed:', error)
            );
        }

        // 标题生成不再与首轮对话并发，避免与主请求竞争同一上游配额/通道导致体感变慢。
        this.runSessionTitleGeneration(session, prompt, existingMessages).catch((err) =>
          logCtxError('[SessionManager] Title generation failed:', err)
        );
        return outcome;
      } catch (error) {
        if (signal.aborted) return { status: 'cancelled' };
        logCtxError('[SessionManager] Error processing prompt:', error);
        const errorText = error instanceof Error ? error.message : 'Unknown error';
        const assistantMessage: Message = {
          id: uuidv4(),
          sessionId: session.id,
          role: 'assistant',
          content: [{ type: 'text', text: `**Error**: ${errorText}` }],
          timestamp: Date.now(),
        };
        this.saveMessage(assistantMessage);
        this.emitEvent({
          type: 'stream.message',
          payload: { sessionId: session.id, message: assistantMessage },
        });
        this.emitEvent({
          type: 'error',
          payload: { message: errorText },
        });
        return { status: 'failed', error: errorText };
      }
    }); // end runWithLogContext
  }

  private async runSessionTitleGeneration(
    session: Session,
    prompt: string,
    existingMessages: Message[]
  ): Promise<void> {
    const token = Symbol(`title:${session.id}`);
    this.titleGenerationTokens.set(session.id, token);
    const shouldAbort = () => {
      if (this.titleGenerationTokens.get(session.id) !== token) {
        return true;
      }
      return !this.db.sessions.get(session.id);
    };
    const userMessageCount =
      existingMessages.filter((message) => message.role === 'user').length + 1;
    try {
      await maybeGenerateSessionTitle({
        sessionId: session.id,
        prompt,
        userMessageCount,
        currentTitle: session.title,
        hasAttempted: this.sessionTitleAttempts.has(session.id),
        generateTitle: async (titlePrompt) => {
          if (shouldAbort()) {
            return null;
          }
          const title = await this.withTimeout(
            this.generateTitleWithConfig(titlePrompt),
            TITLE_GENERATION_TIMEOUT_MS,
            session.id
          );
          return normalizeGeneratedTitle(title);
        },
        getLatestTitle: () => this.db.sessions.get(session.id)?.title ?? null,
        markAttempt: () => {
          this.sessionTitleAttempts.add(session.id);
        },
        updateTitle: async (title) => {
          if (shouldAbort()) {
            log('[SessionTitle] Skip update: session no longer active', session.id);
            return false;
          }
          const updated = this.updateSessionTitle(session.id, title);
          if (updated) {
            session.title = title;
          }
          return updated;
        },
        shouldAbort,
        log,
      });
    } catch (error) {
      logError('[SessionTitle] Unexpected error', session.id, error);
    } finally {
      if (this.titleGenerationTokens.get(session.id) === token) {
        this.titleGenerationTokens.delete(session.id);
      }
    }
  }

  private async withTimeout<T>(
    promise: Promise<T>,
    timeoutMs: number,
    sessionId: string
  ): Promise<T | null> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        logError('[SessionTitle] Generation timed out', { sessionId, timeoutMs });
        resolve(null);
      }, timeoutMs);
      promise
        .then((value) => {
          clearTimeout(timer);
          resolve(value);
        })
        .catch((error) => {
          clearTimeout(timer);
          logError('[SessionTitle] Generation rejected', { sessionId, error });
          resolve(null);
        });
    });
  }

  private async generateTitleWithConfig(titlePrompt: string): Promise<string | null> {
    // Always use pi-ai SDK for title generation
    const baseConfig = configStore.getAll();
    const runtimeConfig = await this.resolveRuntimeConfig?.(null);
    return normalizeGeneratedTitle(
      await generateTitleWithPiAi(
        titlePrompt,
        runtimeConfig ? { ...baseConfig, ...runtimeConfig } : baseConfig
      )
    );
  }

  restorePendingTurns(): void {
    if (this.recovered) return;
    const queued = this.turnStore.recover();
    this.recovered = true;
    for (const accepted of queued) this.scheduleTurn(accepted, true);
  }

  private enqueuePrompt(
    session: Session,
    prompt: string,
    content?: ContentBlock[],
    options?: TurnSettings & { messageId?: string },
    saveSession?: () => void,
    runtimeConfig?: AgentRuntimeConfig
  ): SessionTurn {
    const permissionPolicy =
      options?.permissionPolicy ??
      (options?.permissionRules ? 'default' : configStore.get('permissionPolicy'));
    const settings: TurnSettings = {
      selectedSkillNames: options?.selectedSkillNames?.slice(),
      permissionPolicy,
      permissionRules: structuredClone(
        options?.permissionRules ?? getPermissionRulesForPolicy(permissionPolicy)
      ),
      modelConfigSetId: options?.modelConfigSetId ?? configStore.get('activeConfigSetId'),
      denyPermissionRequests:
        options?.denyPermissionRequests ?? this.unattendedSessions.has(session.id),
      suppressCompletionNotification:
        options?.suppressCompletionNotification ??
        this.suppressedCompletionNotifications.has(session.id),
    };
    const accepted = {
      acceptedAt: Date.now(),
      turnId: uuidv4(),
      messageId: options?.messageId?.trim() || uuidv4(),
      sessionId: session.id,
      prompt,
      content: content?.length ? content : [{ type: 'text' as const, text: prompt }],
      settings,
    };
    this.turnStore.accept(accepted, saveSession);
    this.messageCache.delete(session.id);
    return this.scheduleTurn(accepted, false, runtimeConfig);
  }

  private scheduleTurn(
    accepted: AcceptedTurn,
    recovered = false,
    runtimeConfig?: AgentRuntimeConfig
  ): SessionTurn {
    const { sessionId, turnId, messageId, prompt, content, settings } = accepted;
    const { turn, finish } = createSessionTurn(sessionId, turnId);
    if (settings.denyPermissionRequests) this.unattendedSessions.add(sessionId);
    if (settings.suppressCompletionNotification)
      this.suppressedCompletionNotifications.add(sessionId);
    const item: PendingQueueItem = {
      prompt,
      content,
      mode: 'queue',
      recovered,
      runtimeConfig,
      options: { ...settings, acceptedAt: accepted.acceptedAt, turnId, messageId },
      finish,
    };
    const activeQueue = this.promptQueues.get(sessionId);
    if (activeQueue) {
      activeQueue.pending.push(item);
      this.broadcastQueue(sessionId);
      return turn;
    }
    const queue: SessionPromptQueue = {
      pending: [item],
      controller: new AbortController(),
      idleWaiters: new Set(),
    };
    this.promptQueues.set(sessionId, queue);
    void this.processQueue(sessionId, queue).catch((error) => {
      logError('[SessionManager] Failed to drain session queue:', sessionId, error);
    });
    return turn;
  }

  private settleTurn(
    item: SessionPromptQueue['pending'][number],
    outcome: SessionTurnOutcome
  ): void {
    try {
      this.turnStore.finish(item.options.turnId, outcome);
    } catch (error) {
      logError('[SessionManager] Could not record turn outcome:', item.options.turnId, error);
      item.finish({
        status: 'failed',
        error: error instanceof Error ? error.message : String(error),
      });
      return;
    }
    item.finish(outcome);
  }

  private async processQueue(sessionId: string, queue: SessionPromptQueue): Promise<void> {
    try {
      this.updateSessionStatus(sessionId, 'running');
      for (let item = queue.pending.shift(); item; item = queue.pending.shift()) {
        this.broadcastQueue(sessionId);
        try {
          if (queue.controller.signal.aborted) queue.controller = new AbortController();
          if (item.recovered) {
            try {
              await waitWithSignal(this.mcpReady, queue.controller.signal);
            } catch (error) {
              if (!queue.controller.signal.aborted) throw error;
              item.finish({ status: 'cancelled' });
              continue;
            }
          }
          if (!this.turnStore.claim(item.options.turnId)) {
            item.finish({ status: 'cancelled' });
            continue;
          }
          queue.activeTurnId = item.options.turnId;
          // If any remaining items were already switched to steer mode, prepare them for this run.
          if (queue.pending.some((pendingItem) => pendingItem.mode === 'steer')) {
            void this.syncActiveSteering(sessionId);
          }
          const session = this.loadSession(sessionId);
          if (!session) throw new Error(`Session not found: ${sessionId}`);
          const outcome = await this.processPrompt(
            session,
            item.prompt,
            item.content,
            item.options,
            queue.controller.signal,
            item.runtimeConfig
          );
          this.settleTurn(item, outcome);
        } catch (error) {
          const failure = {
            status: 'failed' as const,
            error: error instanceof Error ? error.message : String(error),
          };
          this.settleTurn(item, failure);
          logError('[SessionManager] Queue processing error:', error);
          this.emitEvent({
            type: 'error',
            payload: {
              message: `Failed to process message: ${error instanceof Error ? error.message : String(error)}`,
            },
          });
        }
      }
    } finally {
      for (const item of queue.pending.splice(0)) {
        const failure = { status: 'failed' as const, error: 'Session queue interrupted' };
        this.settleTurn(item, failure);
      }
      this.promptQueues.delete(sessionId);
      this.broadcastQueue(sessionId);
      try {
        this.updateSessionStatus(sessionId, 'idle');
        if (!queue.controller.signal.aborted) this.notifySessionCompleted(sessionId);
      } finally {
        for (const resolve of queue.idleWaiters) resolve();
      }
    }
  }

  private notifySessionCompleted(sessionId: string): void {
    const shouldSuppress = this.suppressedCompletionNotifications.delete(sessionId);
    if (shouldSuppress || !this.onSessionCompleted) return;
    const latestSession = this.loadSession(sessionId);
    if (!latestSession) return;
    this.onSessionCompleted(latestSession);
  }

  // Stop a running session
  stopSession(sessionId: string): void {
    log('[SessionManager] Stopping session:', sessionId);
    this.titleGenerationTokens.delete(sessionId);
    const queue = this.promptQueues.get(sessionId);
    if (queue) {
      this.turnStore.cancelQueued(sessionId);
      for (const item of queue.pending.splice(0)) {
        item.finish({ status: 'cancelled' });
      }
      this.broadcastQueue(sessionId);
      queue.controller.abort();
    }
    this.suppressedCompletionNotifications.delete(sessionId);
    this.agentRunner.clearSteeringQueue?.(sessionId);
    this.agentRunner.cancel(sessionId);
    for (const entry of this.pendingPermissions.values()) {
      if (entry.sessionId === sessionId) entry.resolve('deny');
    }
    // Cancel any pending sudo password requests for this session
    for (const [toolUseId, entry] of this.pendingSudoPasswords) {
      if (entry.sessionId === sessionId) {
        entry.resolve(null);
        this.pendingSudoPasswords.delete(toolUseId);
        this.emitEvent({ type: 'sudo.password.dismiss', payload: { toolUseId } });
      }
    }
    if (!queue) this.updateSessionStatus(sessionId, 'idle');
  }

  // Delete a session
  async deleteSession(sessionId: string): Promise<void> {
    const existingSession = this.loadSession(sessionId);

    // Stop if running
    this.stopSession(sessionId);
    this.unattendedSessions.delete(sessionId);

    // Sync and cleanup sandbox if it exists for this session
    if (SandboxSync.hasSession(sessionId)) {
      log('[SessionManager] Cleaning up sandbox for session:', sessionId);
      try {
        await SandboxSync.syncAndCleanup(sessionId);
        log('[SessionManager] Sandbox cleanup complete for session:', sessionId);
      } catch (error) {
        logError('[SessionManager] Failed to cleanup sandbox:', error);
        // Continue with session deletion even if sandbox cleanup fails
      }
    }

    // Delete from database (messages will be deleted automatically via CASCADE)
    this.db.sessions.delete(sessionId);
    this.messageCache.delete(sessionId);
    this.sessionTitleAttempts.delete(sessionId);
    this.titleGenerationTokens.delete(sessionId);
    if (this.extensionManager) {
      await this.extensionManager.onSessionDeleted({
        sessionId,
        session: existingSession,
      });
    }
    forgetSessionPermissions(sessionId);

    log('[SessionManager] Session deleted:', sessionId);
  }

  async batchDeleteSessions(sessionIds: string[]): Promise<void> {
    const sessionsById = new Map(
      sessionIds.map((sessionId) => [sessionId, this.loadSession(sessionId)] as const)
    );
    // Stop sessions and clean up sandboxes first (async, cannot run inside SQLite transaction)
    for (const sessionId of sessionIds) {
      this.stopSession(sessionId);
      if (SandboxSync.hasSession(sessionId)) {
        try {
          await SandboxSync.syncAndCleanup(sessionId);
        } catch (error) {
          logError('[SessionManager] Failed to cleanup sandbox during batch delete:', error);
        }
      }
    }

    // Perform all SQLite deletions atomically
    this.db.raw.transaction(() => {
      for (const sessionId of sessionIds) {
        this.db.sessions.delete(sessionId);
        this.messageCache.delete(sessionId);
        this.sessionTitleAttempts.delete(sessionId);
        this.titleGenerationTokens.delete(sessionId);
        forgetSessionPermissions(sessionId);
      }
    })();

    if (this.extensionManager) {
      for (const sessionId of sessionIds) {
        await this.extensionManager.onSessionDeleted({
          sessionId,
          session: sessionsById.get(sessionId) || null,
        });
      }
    }

    log('[SessionManager] Batch deleted sessions:', sessionIds.length);
  }

  // Update session status
  private updateSessionStatus(sessionId: string, status: Session['status']): void {
    this.db.sessions.update(sessionId, { status, updated_at: Date.now() });

    this.emitEvent({
      type: 'session.status',
      payload: { sessionId, status },
    });
  }

  /** User-initiated rename; stops any pending auto title generation from overwriting it. */
  renameSession(sessionId: string, title: string): boolean {
    const trimmed = title.trim().slice(0, 200);
    if (!trimmed) return false;
    this.sessionTitleAttempts.add(sessionId);
    this.titleGenerationTokens.delete(sessionId);
    return this.updateSessionTitle(sessionId, trimmed);
  }

  /**
   * Copy a task: new session row (fresh agent/thread ids, idle) plus copies of all
   * persisted messages in their original order. Returns the new session id.
   */
  duplicateSession(sessionId: string, titleSuffix = ' (副本)'): string | null {
    const source = this.db.sessions.get(sessionId);
    if (!source) return null;
    const id = uuidv4();
    const now = Date.now();
    this.db.raw.transaction(() => {
      this.db.sessions.create({
        ...source,
        id,
        title: `${source.title}${titleSuffix}`.slice(0, 200),
        agent_session_id: null,
        openai_thread_id: null,
        status: 'idle',
        created_at: now,
        updated_at: now,
      });
      const turnIds = new Map<string, string>();
      for (const message of this.db.messages.getBySessionId(sessionId)) {
        const messageId = uuidv4();
        if (message.turn_id && !turnIds.has(message.turn_id))
          turnIds.set(message.turn_id, uuidv4());
        const turnId = message.turn_id ? turnIds.get(message.turn_id) : undefined;
        this.db.messages.create({ ...message, id: messageId, session_id: id, turn_id: turnId });
        if (message.turn_id && turnId && message.role === 'user') {
          this.turnStore.copyTurn(message.turn_id, turnId, id, messageId);
        }
      }
    })();
    // The copy has a user-chosen title; never auto-retitle it.
    this.sessionTitleAttempts.add(id);
    return id;
  }

  private updateSessionTitle(sessionId: string, title: string): boolean {
    const existing = this.db.sessions.get(sessionId);
    if (!existing) {
      log('[SessionTitle] Skip title update for deleted session:', sessionId);
      return false;
    }
    this.db.sessions.update(sessionId, { title });
    this.emitEvent({
      type: 'session.update',
      payload: { sessionId, updates: { title } },
    });
    return true;
  }

  // Update session's working directory
  // Also clears SDK session cache because agent SDK sessions are bound to cwd
  updateSessionCwd(sessionId: string, cwd: string): void {
    if (this.promptQueues.has(sessionId)) {
      logWarn(
        '[SessionManager] CWD change requested while session running; stopping active run first',
        { sessionId, cwd }
      );
      this.stopSession(sessionId);
    }
    const project = this.ensureProject(cwd);
    const projectId = project?.id;
    const mountedPaths = this.buildMountedPaths(cwd, this.getProjectFolders(project));
    // Clear agent_session_id in DB so next query creates a new SDK session
    // (agent SDK sessions cannot change cwd mid-session)
    this.db.sessions.update(sessionId, {
      project_id: projectId || null,
      cwd: projectId ? null : cwd,
      mounted_paths: JSON.stringify(mountedPaths),
      agent_session_id: null,
      openai_thread_id: null,
      updated_at: Date.now(),
    });

    // Also clear the in-memory SDK session cache
    if (this.agentRunner?.clearSdkSession) {
      this.agentRunner.clearSdkSession(sessionId);
    }

    this.emitEvent({
      type: 'session.update',
      payload: {
        sessionId,
        updates: { projectId, projectName: project?.name || undefined, cwd, mountedPaths },
      },
    });

    log(
      '[SessionManager] Session project/workdir updated:',
      sessionId,
      '->',
      cwd,
      projectId ? `(project: ${projectId})` : '(no project)',
      '(SDK session cleared)'
    );
  }

  clearAllCachedAgentSessions(): void {
    this.agentRunner?.clearAllSdkSessions?.();
  }

  // Save message to database
  saveMessage(message: Message): void {
    this.db.messages.create({
      turn_id: this.promptQueues.get(message.sessionId)?.activeTurnId,
      id: message.id,
      session_id: message.sessionId,
      role: message.role,
      content: JSON.stringify(message.content),
      timestamp: message.timestamp,
      token_usage: message.tokenUsage ? JSON.stringify(message.tokenUsage) : null,
      execution_time_ms: message.executionTimeMs ?? null,
    });
    if (this.promptQueues.has(message.sessionId)) {
      this.messageCache.delete(message.sessionId);
      return;
    }
    const cached = this.messageCache.get(message.sessionId);
    if (cached) {
      cached.push(message);
    } else {
      // Only evict when the cache could actually grow (i.e. the session is
      // not cached yet). Evicting on every saveMessage call is wrong because
      // the Map size didn't increase — we just appended to an existing array —
      // and the oldest entry could be the very session we just updated.
      if (this.messageCache.size > SessionManager.MAX_CACHE_SIZE) {
        const firstKey = this.messageCache.keys().next().value;
        if (firstKey) this.messageCache.delete(firstKey);
      }
      this.messageCache.set(message.sessionId, [message]);
    }

    log('[SessionManager] Message saved:', message.id, 'role:', message.role);
  }

  // Get messages for a session
  getMessages(sessionId: string): Message[] {
    const cached = this.messageCache.get(sessionId);
    if (cached) {
      return [...cached];
    }

    const rows = this.db.messages.getBySessionId(sessionId);
    const messages = rows.map((row) => this.toMessage(row));
    this.messageCache.set(sessionId, messages);
    return [...messages];
  }

  private toMessage(row: MessageRow): Message {
    return {
      id: row.id,
      sessionId: row.session_id,
      role: row.role as Message['role'],
      content: this.normalizeContent(row.content),
      timestamp: row.timestamp,
      tokenUsage: row.token_usage ? JSON.parse(row.token_usage) : undefined,
      executionTimeMs: row.execution_time_ms ?? undefined,
    };
  }

  private normalizeContent(raw: string): ContentBlock[] {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        return parsed as ContentBlock[];
      }
      if (
        typeof parsed === 'object' &&
        parsed !== null &&
        'type' in parsed &&
        typeof (parsed as { type: unknown }).type === 'string'
      ) {
        return [parsed as ContentBlock];
      }
      if (typeof parsed === 'string') {
        return [{ type: 'text', text: parsed } as TextContent];
      }
      return [{ type: 'text', text: String(parsed) } as TextContent];
    } catch {
      return [{ type: 'text', text: raw } as TextContent];
    }
  }

  getTraceSteps(sessionId: string): TraceStep[] {
    const rows = this.db.traceSteps.getBySessionId(sessionId);
    const parseJson = <T>(value: string | null): T | undefined => {
      if (!value) return undefined;
      try {
        return JSON.parse(value) as T;
      } catch {
        return undefined;
      }
    };
    return rows.map((row) => ({
      id: row.id,
      type: row.type as TraceStep['type'],
      status: row.status as TraceStep['status'],
      title: row.title,
      turnId: row.turn_id || undefined,
      parentId: row.parent_id || undefined,
      content: row.content || undefined,
      toolName: row.tool_name || undefined,
      toolInput: parseJson<Record<string, unknown>>(row.tool_input),
      toolOutput: row.tool_output || undefined,
      toolOutputTruncated:
        row.tool_output_truncated === null ? undefined : row.tool_output_truncated === 1,
      toolOutputLength: row.tool_output_length ?? undefined,
      resultMessageId: row.result_message_id || undefined,
      isError: row.is_error === 1 ? true : undefined,
      error: parseJson<TraceStep['error']>(row.error_json),
      permission: parseJson<TraceStep['permission']>(row.permission_json),
      outcome: (row.outcome as TraceStep['outcome']) || undefined,
      metrics: parseJson<TraceStep['metrics']>(row.metrics_json),
      timestamp: row.timestamp,
      endedAt: row.ended_at ?? undefined,
      duration: row.duration ?? undefined,
    }));
  }

  // Handle permission response
  handlePermissionResponse(toolUseId: string, result: PermissionResult): void {
    const pending = this.pendingPermissions.get(toolUseId);
    pending?.resolve(result);
    if (!pending || result !== 'allow_always') return;
    // Parallel tool calls of the same tool may already be queued behind this
    // dialog. "Always allow" covers them too; otherwise the user is asked
    // again for each one right after ticking the box.
    for (const [otherId, other] of [...this.pendingPermissions]) {
      if (other.sessionId === pending.sessionId && other.toolName === pending.toolName) {
        log('[SessionManager] Always-allow also approves queued request:', otherId);
        other.resolve('allow');
      }
    }
  }

  // Request permission for a tool
  async requestPermission(
    sessionId: string,
    toolUseId: string,
    toolName: string,
    input: Record<string, unknown>,
    signal?: AbortSignal
  ): Promise<PermissionResult> {
    if (signal?.aborted) return 'deny';
    if (this.unattendedSessions.has(sessionId)) {
      log('[SessionManager] Unattended session, denying permission request:', toolName);
      return 'deny';
    }
    this.pendingPermissions.get(toolUseId)?.resolve('deny');
    return new Promise((resolve) => {
      const settle = (result: PermissionResult) => {
        if (!this.pendingPermissions.has(toolUseId)) return;
        this.pendingPermissions.delete(toolUseId);
        signal?.removeEventListener('abort', onAbort);
        resolve(result);
        this.emitEvent({ type: 'permission.dismiss', payload: { toolUseId } });
      };
      const onAbort = () => settle('deny');
      this.pendingPermissions.set(toolUseId, { sessionId, toolName, resolve: settle });
      signal?.addEventListener('abort', onAbort, { once: true });
      this.emitEvent({
        type: 'permission.request',
        payload: { toolUseId, toolName, input, sessionId },
      });
    });
  }

  // Request sudo password from the user
  async requestSudoPassword(
    sessionId: string,
    toolUseId: string,
    command: string
  ): Promise<string | null> {
    return new Promise((resolve) => {
      const timeout = setTimeout(() => {
        this.pendingSudoPasswords.delete(toolUseId);
        resolve(null);
        this.emitEvent({ type: 'sudo.password.dismiss', payload: { toolUseId } });
      }, 60_000);
      this.pendingSudoPasswords.set(toolUseId, {
        sessionId,
        resolve: (password: string | null) => {
          clearTimeout(timeout);
          resolve(password);
        },
      });
      this.emitEvent({
        type: 'sudo.password.request',
        payload: { toolUseId, command, sessionId },
      });
    });
  }

  // Handle sudo password response from renderer
  handleSudoPasswordResponse(toolUseId: string, password: string | null): void {
    const entry = this.pendingSudoPasswords.get(toolUseId);
    if (entry) {
      entry.resolve(password);
      this.pendingSudoPasswords.delete(toolUseId);
    }
  }

  private saveTraceStep(sessionId: string, step: TraceStep): void {
    this.db.traceSteps.create({
      id: step.id,
      session_id: sessionId,
      turn_id: step.turnId ?? null,
      parent_id: step.parentId ?? null,
      type: step.type,
      status: step.status,
      title: step.title,
      content: step.content ?? null,
      tool_name: step.toolName ?? null,
      tool_input: step.toolInput ? JSON.stringify(step.toolInput) : null,
      tool_output: step.toolOutput ?? null,
      tool_output_truncated:
        step.toolOutputTruncated === undefined ? null : step.toolOutputTruncated ? 1 : 0,
      tool_output_length: step.toolOutputLength ?? null,
      result_message_id: step.resultMessageId ?? null,
      is_error: step.isError ? 1 : null,
      error_json: step.error ? JSON.stringify(step.error) : null,
      permission_json: step.permission ? JSON.stringify(step.permission) : null,
      outcome: step.outcome ?? null,
      metrics_json: step.metrics ? JSON.stringify(step.metrics) : null,
      timestamp: step.timestamp,
      ended_at: step.endedAt ?? null,
      duration: step.duration ?? null,
    });
  }

  private updateTraceStep(sessionId: string, stepId: string, updates: Partial<TraceStep>): void {
    const rowUpdates: Partial<TraceStepRow> = {};
    if (updates.turnId !== undefined) rowUpdates.turn_id = updates.turnId;
    if (updates.parentId !== undefined) rowUpdates.parent_id = updates.parentId;
    if (updates.type !== undefined) rowUpdates.type = updates.type;
    if (updates.status !== undefined) rowUpdates.status = updates.status;
    if (updates.title !== undefined) rowUpdates.title = updates.title;
    if (updates.content !== undefined) rowUpdates.content = updates.content;
    if (updates.toolName !== undefined) rowUpdates.tool_name = updates.toolName;
    if (updates.toolInput !== undefined) {
      rowUpdates.tool_input = updates.toolInput ? JSON.stringify(updates.toolInput) : null;
    }
    if (updates.toolOutput !== undefined) rowUpdates.tool_output = updates.toolOutput;
    if (updates.toolOutputTruncated !== undefined) {
      rowUpdates.tool_output_truncated = updates.toolOutputTruncated ? 1 : 0;
    }
    if (updates.toolOutputLength !== undefined) {
      rowUpdates.tool_output_length = updates.toolOutputLength;
    }
    if (updates.resultMessageId !== undefined) {
      rowUpdates.result_message_id = updates.resultMessageId;
    }
    if (updates.isError !== undefined) rowUpdates.is_error = updates.isError ? 1 : 0;
    if (updates.error !== undefined) {
      rowUpdates.error_json = updates.error ? JSON.stringify(updates.error) : null;
    }
    if (updates.permission !== undefined) {
      rowUpdates.permission_json = updates.permission ? JSON.stringify(updates.permission) : null;
    }
    if (updates.outcome !== undefined) rowUpdates.outcome = updates.outcome;
    if (updates.metrics !== undefined) {
      rowUpdates.metrics_json = updates.metrics ? JSON.stringify(updates.metrics) : null;
    }
    if (updates.timestamp !== undefined) rowUpdates.timestamp = updates.timestamp;
    if (updates.endedAt !== undefined) rowUpdates.ended_at = updates.endedAt;
    if (updates.duration !== undefined) rowUpdates.duration = updates.duration;

    const updated = this.db.traceSteps.update(stepId, rowUpdates);
    if (updated === false) {
      this.saveTraceStep(sessionId, {
        id: stepId,
        type: updates.type ?? 'tool_call',
        status: updates.status ?? 'running',
        title: updates.title ?? updates.toolName ?? 'Trace step',
        timestamp: updates.timestamp ?? Date.now(),
        ...updates,
      });
    }
  }
}
