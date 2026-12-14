import { Files as FilesIcon, Folder as FolderIcon } from 'lucide-react';
import { desktopClient } from '../features/desktop/api/desktop-client';
import { useState, useEffect, useMemo } from 'react';
import {
  DATA_OBJECT_ICONS,
  dataObjectKey,
  extractDataObjects,
  useDeletedDataObjects,
} from './message/DataObjectCards';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '../store';
import { resolveArtifactPath } from '../utils/artifact-path';
import {
  extractFilePathFromToolInput,
  extractFilePathFromToolOutput,
} from '../utils/tool-output-path';
import {
  getArtifactLabel,
  getArtifactIconComponent,
  getArtifactSteps,
} from '../utils/artifact-steps';
import { useIPC } from '../hooks/useIPC';
import { isHtmlReportPath } from '../../shared/report-path';
import { useLmbpCatalog } from '../features/config/lmbp-catalog';
import { getModelDisplayId } from '../../shared/model-display';
import { configCardClass } from './ui/pill-styles';
import {
  ChevronDown,
  ChevronRight,
  FileText,
  FileSpreadsheet,
  FilePieChart,
  FileCode2,
  FileArchive,
  FileAudio2,
  FileVideo,
  Image as ImageIcon,
  ExternalLink,
  FolderOpen,
  FolderSync,
  File,
  Loader2,
  Plug,
  Wrench,
  MessageSquare,
  Cpu,
  Layers,
} from 'lucide-react';
import type { TraceStep, MCPServerInfo, ContentBlock, ToolUseContent } from '../types';
import { getMcpToolDisplayName } from './message/toolHelpers';

const EMPTY_STEPS: TraceStep[] = [];

export function ContextPanel() {
  const { t } = useTranslation();
  const activeSessionId = useAppStore((s) => s.activeSessionId);
  const sessions = useAppStore((s) => s.sessions);
  const sessionStates = useAppStore((s) => s.sessionStates);
  const appConfig = useAppStore((s) => s.appConfig);
  const contextPanelCollapsed = useAppStore((s) => s.contextPanelCollapsed);
  const workingDir = useAppStore((s) => s.workingDir);
  const setGlobalNotice = useAppStore((s) => s.setGlobalNotice);
  const { getMCPServers, changeWorkingDir } = useIPC();
  const [artifactsOpen, setArtifactsOpen] = useState(true);
  const [expandedConnector, setExpandedConnector] = useState<string | null>(null);
  const [mcpServers, setMcpServers] = useState<MCPServerInfo[]>([]);
  const [isChangingDir, setIsChangingDir] = useState(false);
  const [recentWorkspaceFiles, setRecentWorkspaceFiles] = useState<
    Array<{
      path: string;
      modifiedAt: number;
      size: number;
    }>
  >([]);

  const ss = activeSessionId ? sessionStates[activeSessionId] : undefined;
  const steps = ss?.traceSteps ?? EMPTY_STEPS;
  const activeSession = activeSessionId ? sessions.find((s) => s.id === activeSessionId) : null;
  const currentWorkingDir = activeSession?.cwd || workingDir;
  const { displayArtifactSteps } = getArtifactSteps(steps);
  const canShowItemInFolder = desktopClient.canReveal();
  const canOpenGeneratedReport = desktopClient.canOpenReport();
  const canOpenPath = desktopClient.canOpenPath();

  // Session info computations
  const messages = useMemo(
    () => (activeSessionId ? sessionStates[activeSessionId]?.messages || [] : []),
    [activeSessionId, sessionStates]
  );
  const messageCount = messages.length;
  const navigateToDataElement = useAppStore((state) => state.navigateToDataElement);
  const sessionDataObjects = useMemo(
    () =>
      extractDataObjects(
        messages
          .filter((message) => message.role === 'assistant' && Array.isArray(message.content))
          .flatMap((message) =>
            (message.content as Array<{ type: string; text?: string }>)
              .filter((block) => block.type === 'text' && typeof block.text === 'string')
              .map((block) => block.text as string)
          )
      ),
    [messages]
  );
  const deletedDataObjects = useDeletedDataObjects(sessionDataObjects, messageCount);
  const toolCallCount = steps.filter((s) => s.type === 'tool_call').length;
  const modelId = activeSession?.model || appConfig?.model || '';
  const modelProvider = modelId === appConfig?.model ? appConfig.provider : undefined;
  const displayIds = useLmbpCatalog((state) => state.displayIds);
  const modelName = getModelDisplayId(modelId, modelProvider, displayIds) || '—';

  // Token usage aggregation
  const tokenUsage = useMemo(() => {
    let input = 0;
    let output = 0;
    for (const msg of messages) {
      if (msg.tokenUsage) {
        input += msg.tokenUsage.input || 0;
        output += msg.tokenUsage.output || 0;
      }
    }
    return { input, output, total: input + output };
  }, [messages]);

  // Latest completed model call: full prompt + generated output. This is a
  // snapshot, not cumulative billing usage; compaction can legitimately lower it.
  const contextUsage = useMemo(() => {
    const contextWindow = activeSessionId
      ? sessionStates[activeSessionId]?.contextWindow
      : undefined;
    if (!contextWindow) return null;

    let used = 0;
    for (let i = messages.length - 1; i >= 0; i--) {
      const usage = messages[i].tokenUsage;
      if (messages[i].role === 'assistant' && usage && usage.input > 0) {
        used = usage.input + usage.output;
        break;
      }
    }
    if (used === 0) return null;

    const percentage = Math.min((used / contextWindow) * 100, 100);
    return { used, total: contextWindow, percentage };
  }, [activeSessionId, sessionStates, messages]);

  const completedStepCount = useMemo(
    () => steps.reduce((n, s) => n + (s.status === 'completed' ? 1 : 0), 0),
    [steps]
  );

  const mcpToolDisplayNames = useMemo(() => {
    const displayNames = new Map<string, string>();

    for (const msg of messages) {
      if (!Array.isArray(msg.content)) {
        continue;
      }

      for (const block of msg.content as ContentBlock[]) {
        if (block.type !== 'tool_use') {
          continue;
        }

        const toolUse = block as ToolUseContent;
        if (!toolUse.name.startsWith('mcp__')) {
          continue;
        }

        displayNames.set(toolUse.name, getMcpToolDisplayName(toolUse.name, toolUse.displayName));
      }
    }

    for (const step of steps) {
      if (step.type !== 'tool_call' || !step.toolName?.startsWith('mcp__')) {
        continue;
      }

      if (!displayNames.has(step.toolName)) {
        displayNames.set(step.toolName, getMcpToolDisplayName(step.toolName, step.title));
      }
    }

    return displayNames;
  }, [messages, steps]);

  useEffect(() => {
    if (contextPanelCollapsed) {
      return;
    }
    if (!desktopClient.canListRecentFiles() || !currentWorkingDir || !activeSession?.createdAt) {
      setRecentWorkspaceFiles([]);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const files = await desktopClient.listRecentFiles(
          currentWorkingDir,
          activeSession.createdAt,
          50
        );
        if (!cancelled) {
          setRecentWorkspaceFiles(files || []);
        }
      } catch (error) {
        if (!cancelled) {
          console.error('Failed to load recent workspace files:', error);
          setRecentWorkspaceFiles([]);
        }
      }
    }, 500);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    activeSession?.createdAt,
    activeSessionId,
    steps.length,
    completedStepCount,
    contextPanelCollapsed,
    currentWorkingDir,
  ]);

  const displayArtifacts = useMemo(() => {
    const seenPaths = new Set<string>();
    const items: Array<{ label: string; path: string }> = [];

    for (const step of displayArtifactSteps) {
      const fallbackPath =
        extractFilePathFromToolOutput(step.toolOutput) ||
        extractFilePathFromToolInput(step.toolInput);
      if (!fallbackPath) {
        continue;
      }

      const resolvedPath = resolveArtifactPath(fallbackPath, currentWorkingDir);
      const key = resolvedPath.trim();
      if (!key || seenPaths.has(key)) {
        continue;
      }

      seenPaths.add(key);
      items.push({
        label: getArtifactLabel(fallbackPath),
        path: resolvedPath,
      });
    }

    for (const file of recentWorkspaceFiles) {
      const resolvedPath = resolveArtifactPath(file.path, currentWorkingDir);
      const key = resolvedPath.trim();
      if (!key || seenPaths.has(key)) {
        continue;
      }

      seenPaths.add(key);
      items.push({
        label: getArtifactLabel(file.path),
        path: resolvedPath,
      });
    }

    return items;
  }, [currentWorkingDir, displayArtifactSteps, recentWorkspaceFiles]);

  useEffect(() => {
    if (contextPanelCollapsed) {
      return;
    }
    const loadMCPServers = async () => {
      try {
        const servers = await getMCPServers();
        setMcpServers(servers || []);
      } catch (error) {
        console.error('Failed to load MCP servers:', error);
      }
    };
    loadMCPServers();
    const interval = setInterval(loadMCPServers, 30000);
    return () => clearInterval(interval);
  }, [contextPanelCollapsed, getMCPServers]);

  const artifactGroups = useMemo(() => {
    const inputs = new Set(
      messages.flatMap((message) =>
        message.role !== 'user'
          ? []
          : message.content.flatMap((block) =>
              block.type !== 'file_attachment'
                ? []
                : [
                    resolveArtifactPath(block.relativePath, currentWorkingDir),
                    resolveArtifactPath('.tmp/' + block.relativePath, currentWorkingDir),
                  ]
            )
      )
    );
    const groups = {
      deliverables: [] as typeof displayArtifacts,
      inputs: [] as typeof displayArtifacts,
      scripts: [] as typeof displayArtifacts,
    };
    for (const file of displayArtifacts) {
      if (inputs.has(file.path)) groups.inputs.push(file);
      else if (/\.(py|sh|ps1|[cm]?js|ts|sql|rb|r)$/i.test(file.path)) groups.scripts.push(file);
      else groups.deliverables.push(file);
    }
    return Object.entries(groups).filter(([, items]) => items.length);
  }, [displayArtifacts, currentWorkingDir, messages]);
  if (contextPanelCollapsed) return null;
  const totalArtifactCount = sessionDataObjects.length + displayArtifacts.length;

  return (
    <aside
      data-testid="context-panel"
      className="jade-context flex w-[min(26vw,312px)] shrink-0 flex-col overflow-hidden border-l border-border-subtle bg-background-secondary text-[13px]"
    >
      <div className="scrollbar-hover min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {/* Session Stats */}
        {activeSession && (
          <section className={`${configCardClass} space-y-2 px-3.5 py-3`}>
            <div className="flex items-center gap-2 font-medium text-text-primary">
              <Cpu size={18} className="shrink-0 text-accent" />
              <h3 className="font-semibold">{t('jade.usage')}</h3>
            </div>
            <div>
              <span className="truncate text-[13px]">{modelName}</span>
            </div>
            <div className="flex items-center gap-3 pl-[22px] text-[12px] text-text-muted tabular-nums">
              <span className="inline-flex items-center gap-1">
                <MessageSquare className="h-3 w-3" />
                {messageCount}
              </span>
              <span className="inline-flex items-center gap-1">
                <Wrench className="h-3 w-3" />
                {toolCallCount}
              </span>
              {tokenUsage.total > 0 && (
                <span className="ml-auto font-mono text-[11.5px] text-text-muted tabular-nums">
                  {t('context.inputTokens')} {formatTokenCount(tokenUsage.input)} ·{' '}
                  {t('context.outputTokens')} {formatTokenCount(tokenUsage.output)}
                </span>
              )}
            </div>
          </section>
        )}

        {/* Context Usage */}
        {activeSession && contextUsage && (
          <section className={`${configCardClass} space-y-2 px-3.5 py-3`}>
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-[16px] font-semibold leading-5 text-text-primary">
                {t('context.contextUsage')}
              </span>
              <span
                className={`font-mono text-[12px] font-medium tabular-nums ${
                  contextUsage.percentage > 95
                    ? 'text-error'
                    : contextUsage.percentage > 80
                      ? 'text-warning'
                      : 'text-text-primary'
                }`}
              >
                {Math.round(contextUsage.percentage)}%
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-surface-muted">
              <div
                className={`h-full rounded-full transition-[width] duration-150 ${
                  contextUsage.percentage > 95
                    ? 'bg-error'
                    : contextUsage.percentage > 80
                      ? 'bg-warning'
                      : 'bg-accent'
                }`}
                style={{ width: `${contextUsage.percentage}%` }}
              />
            </div>
            <p className="font-mono text-[11.5px] text-text-muted tabular-nums">
              {t('context.contextUsageLabel', {
                used: formatTokenCount(contextUsage.used),
                total: formatTokenCount(contextUsage.total),
              })}
            </p>
          </section>
        )}

        {/* Artifacts Section */}
        <section className={`${configCardClass} py-2`}>
          <button
            type="button"
            onClick={() => setArtifactsOpen(!artifactsOpen)}
            aria-expanded={artifactsOpen}
            className="flex h-7 w-full items-center justify-between px-3.5 text-left transition-colors hover:bg-surface-hover"
          >
            <span className="flex items-center gap-1.5 flex items-center gap-2 text-[16px] font-semibold leading-5 text-text-primary">
              <FilesIcon size={18} className="text-accent" />
              <span>{t('context.artifacts')}</span>
              {totalArtifactCount > 0 && (
                <span className="font-mono text-[11px] font-normal text-text-muted tabular-nums">
                  {totalArtifactCount}
                </span>
              )}
            </span>
            {artifactsOpen ? (
              <ChevronDown className="h-3.5 w-3.5 text-text-muted" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-text-muted" />
            )}
          </button>

          {artifactsOpen && sessionDataObjects.length > 0 && (
            <div className="pb-1">
              <div className="px-3.5 pb-1 pt-1.5 text-[11px] font-medium text-text-muted">
                {t('context.dataObjects', { count: sessionDataObjects.length })}
              </div>
              {sessionDataObjects.map((object) => {
                const Icon = DATA_OBJECT_ICONS[object.kind];
                const isDeleted = deletedDataObjects.has(dataObjectKey(object));
                return (
                  <button
                    key={`${object.kind}:${object.id}`}
                    type="button"
                    disabled={isDeleted}
                    data-deleted={isDeleted || undefined}
                    title={isDeleted ? t('messageCard.dataObjectDeleted') : undefined}
                    onClick={() => navigateToDataElement({ kind: object.kind, id: object.id })}
                    className="mx-1.5 flex w-[calc(100%-0.75rem)] items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12.5px] text-text-primary transition-colors hover:bg-surface-hover disabled:cursor-default disabled:hover:bg-transparent"
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0 text-accent" />
                    <span
                      className={`min-w-0 flex-1 truncate ${isDeleted ? 'line-through opacity-60' : ''}`}
                    >
                      {object.name}
                    </span>
                    <span className="shrink-0 text-[11px] text-text-muted">
                      {isDeleted
                        ? t('messageCard.dataObjectDeleted')
                        : t(`messageCard.dataObjectKind.${object.kind}`)}
                    </span>
                  </button>
                );
              })}
              <div className="px-3.5 pb-1 pt-2 text-[11px] font-medium text-text-muted">
                {t('context.files')}
              </div>
            </div>
          )}

          {artifactsOpen && (
            <div className="max-h-64 overflow-y-auto pt-0.5">
              {displayArtifacts.length === 0 ? (
                <div className="flex items-center gap-2 px-3.5 py-1.5 text-[12px] text-text-muted">
                  <Layers className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('context.noArtifactsYet')}</span>
                </div>
              ) : (
                <div className="space-y-0.5">
                  {artifactGroups.map(([group, items]) => (
                    <details key={group} open={group === 'deliverables'}>
                      <summary className="cursor-pointer px-3.5 py-1.5 text-xs font-medium text-text-secondary">
                        {t('context.' + group)} · {items.length}
                      </summary>
                      {items.map((artifact, index) => {
                        const label = artifact.label || t('context.fileCreated');
                        const artifactPath = artifact.path;
                        const isReport = isHtmlReportPath(artifactPath || label);
                        const canClick = Boolean(
                          artifactPath &&
                          (canOpenPath ||
                            canShowItemInFolder ||
                            (isReport && canOpenGeneratedReport))
                        );
                        const iconComponent = getArtifactIconComponent(label);
                        const IconComponent =
                          iconComponent === 'presentation'
                            ? FilePieChart
                            : iconComponent === 'table'
                              ? FileSpreadsheet
                              : iconComponent === 'document'
                                ? FileText
                                : iconComponent === 'code'
                                  ? FileCode2
                                  : iconComponent === 'image'
                                    ? ImageIcon
                                    : iconComponent === 'audio'
                                      ? FileAudio2
                                      : iconComponent === 'video'
                                        ? FileVideo
                                        : iconComponent === 'archive'
                                          ? FileArchive
                                          : iconComponent === 'text'
                                            ? File
                                            : File;

                        return (
                          <div
                            key={artifact.path || artifact.label || `artifact-${index}`}
                            className={`mx-1.5 flex items-center gap-2 rounded-md px-2 py-1.5 transition-colors ${
                              canClick ? 'cursor-pointer hover:bg-surface-hover' : ''
                            }`}
                            onClick={async () => {
                              if (!canClick) return;
                              const handled = await desktopClient.openArtifact(
                                artifactPath,
                                currentWorkingDir ?? undefined,
                                isReport
                              );
                              if (!handled) {
                                setGlobalNotice({
                                  id: `artifact-reveal-failed-${Date.now()}`,
                                  type: 'warning',
                                  message: t('context.revealFailed'),
                                });
                              }
                            }}
                            title={artifactPath || undefined}
                          >
                            <IconComponent className="h-3.5 w-3.5 shrink-0 text-text-muted" />
                            <span className="truncate text-[12.5px] text-text-primary">
                              {label}
                            </span>
                          </div>
                        );
                      })}
                    </details>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Working Directory */}
        <section className={`${configCardClass} space-y-1.5 px-3.5 py-3`}>
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-[16px] font-semibold leading-5 text-text-primary">
              <FolderIcon size={18} className="text-accent" />
              {t('context.workingDirectory')}
            </span>
            <div className="flex items-center gap-0.5">
              {currentWorkingDir && (
                <button
                  type="button"
                  onClick={() => desktopClient.reveal(currentWorkingDir)}
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-surface-hover hover:text-text-primary"
                  aria-label={t('context.openInFileManager')}
                  title={t('context.openInFileManager')}
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={async () => {
                  setIsChangingDir(true);
                  try {
                    const result = await changeWorkingDir(
                      activeSessionId || undefined,
                      currentWorkingDir || undefined
                    );
                    if (!result.success && result.error && result.error !== 'User cancelled') {
                      setGlobalNotice({
                        id: `change-dir-failed-${Date.now()}`,
                        type: 'warning',
                        message: `${t('context.changeDirFailed')}: ${result.error}`,
                      });
                    }
                  } catch (error) {
                    setGlobalNotice({
                      id: `change-dir-failed-${Date.now()}`,
                      type: 'error',
                      message:
                        error instanceof Error && error.message
                          ? `${t('context.changeDirFailed')}: ${error.message}`
                          : t('context.changeDirFailed'),
                    });
                  } finally {
                    setIsChangingDir(false);
                  }
                }}
                disabled={isChangingDir}
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-surface-hover hover:text-text-primary disabled:opacity-50"
                aria-label={t('context.changeDir')}
                title={t('context.changeDir')}
              >
                {isChangingDir ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FolderSync className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>

          <div
            className={`-mx-2 flex min-w-0 items-center gap-2 rounded-md px-2 py-1.5 transition-colors ${
              currentWorkingDir ? 'cursor-pointer hover:bg-surface-hover' : ''
            }`}
            title={currentWorkingDir ? t('context.openInFileManager') : ''}
            onClick={() => currentWorkingDir && desktopClient.reveal(currentWorkingDir)}
          >
            <FolderOpen className="h-3.5 w-3.5 shrink-0 text-text-muted" />
            <span
              className={`min-w-0 flex-1 truncate font-mono text-[12px] ${
                currentWorkingDir ? 'text-text-primary' : 'text-text-muted'
              }`}
            >
              {currentWorkingDir ? formatPath(currentWorkingDir) : t('context.noFolderSelected')}
            </span>
          </div>

          {activeSession?.mountedPaths && activeSession.mountedPaths.length > 1 && (
            <div className="mt-1 space-y-0.5 border-t border-border-subtle pt-1.5">
              {activeSession.mountedPaths.slice(1).map((mount) => (
                <div
                  key={mount.real}
                  className="-mx-2 flex min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 py-1 transition-colors hover:bg-surface-hover"
                  title={mount.real}
                  onClick={() => desktopClient.reveal(mount.real)}
                >
                  <FolderOpen className="h-3.5 w-3.5 shrink-0 text-text-muted" />
                  <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-text-secondary">
                    {formatPath(mount.real)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* MCP Connectors */}
        <section className={`${configCardClass} py-2.5`}>
          <div className="px-3.5 pb-1.5 flex items-center gap-2 text-[16px] font-semibold leading-5 text-text-primary">
            <Plug size={18} className="text-accent" />
            {t('context.mcpConnectors')}
          </div>
          {mcpServers.length === 0 ? (
            <div className="flex items-center gap-2 px-3.5 py-1.5 text-[12px] text-text-muted">
              <Plug className="h-3.5 w-3.5 shrink-0" />
              <span>{t('mcp.noConnectors')}</span>
            </div>
          ) : (
            <div className="space-y-0.5">
              {mcpServers.map((server) => (
                <ConnectorItem
                  key={server.id}
                  server={server}
                  steps={steps}
                  mcpToolDisplayNames={mcpToolDisplayNames}
                  expanded={expandedConnector === server.id}
                  onToggle={() =>
                    setExpandedConnector(expandedConnector === server.id ? null : server.id)
                  }
                />
              ))}
            </div>
          )}
        </section>
      </div>
    </aside>
  );
}

function ConnectorItem({
  server,
  steps,
  mcpToolDisplayNames,
  expanded,
  onToggle,
}: {
  server: MCPServerInfo;
  steps: TraceStep[];
  mcpToolDisplayNames: Map<string, string>;
  expanded: boolean;
  onToggle: () => void;
}) {
  const { t } = useTranslation();
  // Get MCP tools used from this server
  // Tool names are in format: mcp__ServerName__toolname (with double underscores)
  // Server name preserves original case and spaces are replaced with underscores
  const serverNamePattern = server.name.replace(/\s+/g, '_');

  const mcpToolsUsed = steps
    .filter((s) => s.toolName?.startsWith('mcp__'))
    .map((s) => s.toolName!)
    .filter((name, index, self) => self.indexOf(name) === index)
    .filter((name) => {
      // Check if this tool belongs to this server
      // Format: mcp__ServerName__toolname
      const match = name.match(/^mcp__(.+?)__(.+)$/);
      if (match) {
        const toolServerName = match[1];
        return toolServerName === serverNamePattern;
      }
      return false;
    });

  const usageCount = steps.filter(
    (s) => s.toolName?.startsWith('mcp__') && mcpToolsUsed.includes(s.toolName)
  ).length;

  return (
    <div>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={server.connected ? expanded : undefined}
        className="mx-1.5 flex w-[calc(100%-0.75rem)] items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-surface-hover"
      >
        <Plug
          className={`h-3.5 w-3.5 shrink-0 ${server.connected ? 'text-mcp' : 'text-text-muted'}`}
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-[12.5px] font-medium text-text-primary">
              {server.name}
            </span>
            {!server.connected && (
              <span className="shrink-0 text-[11px] text-text-muted">
                ({t('mcp.notConnected')})
              </span>
            )}
          </div>
          {server.connected && (
            <p className="text-[11.5px] text-text-muted tabular-nums">
              {t('mcp.toolCount', { count: server.toolCount })}
              {usageCount > 0 && ` · ${t('mcp.callCount', { count: usageCount })}`}
            </p>
          )}
        </div>
        {server.connected &&
          (expanded ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-text-muted" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-text-muted" />
          ))}
      </button>

      {expanded && server.connected && (
        <div className="mx-2 mb-1.5 mt-1 space-y-0.5 rounded-xl bg-surface-muted/70 p-1.5">
          {mcpToolsUsed.length > 0 ? (
            <>
              <p className="px-2 py-1 text-[11px] font-medium text-text-muted">
                {t('context.toolsUsedLabel')}
              </p>
              {mcpToolsUsed.map((toolName, index) => {
                const count = steps.filter((s) => s.toolName === toolName).length;
                const readableName =
                  mcpToolDisplayNames.get(toolName) || getMcpToolDisplayName(toolName);

                return (
                  <div
                    key={index}
                    className="flex items-center gap-2 rounded-md px-2 py-1 transition-colors hover:bg-surface-hover"
                  >
                    <Wrench className="h-3 w-3 shrink-0 text-text-muted" />
                    <span className="min-w-0 flex-1 truncate text-[12px] text-text-secondary">
                      {readableName}
                    </span>
                    <span className="font-mono text-[11px] text-text-muted tabular-nums">
                      {count}x
                    </span>
                  </div>
                );
              })}
            </>
          ) : (
            <p className="px-2 py-1 text-[11.5px] text-text-muted">{t('context.noToolsUsedYet')}</p>
          )}
        </div>
      )}
    </div>
  );
}

// Format long paths to show abbreviated version
function formatPath(path: string): string {
  if (!path) return '';

  // Windows: Replace C:\Users\username with ~
  const winHome = /^[A-Z]:\\Users\\[^\\]+/i;
  const winMatch = path.match(winHome);
  if (winMatch) {
    return '~' + path.slice(winMatch[0].length).replace(/\\/g, '/');
  }

  // macOS/Linux: Replace /Users/username or /home/username with ~
  const unixHome = /^\/(?:Users|home)\/[^/]+/;
  const unixMatch = path.match(unixHome);
  if (unixMatch) {
    return '~' + path.slice(unixMatch[0].length);
  }

  return path;
}

function formatTokenCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}
