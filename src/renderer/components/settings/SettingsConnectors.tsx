import { desktopClient } from '../../features/desktop/api/desktop-client';
import { mcpClient } from '../../features/mcp/api/mcp-client';
import { formatIpcError } from '../../utils/ipc-error';
import { useState, useEffect, useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Plug, Plus } from 'lucide-react';
import type { MCPServerConfig, MCPServerStatus, MCPToolInfo } from './shared';
import { showToast } from '../../utils/toast';
import { useConfirmDialog } from '../ConfirmDialog';
import {
  formatMcpTypeLabel,
  getMcpStatusDotClass,
  McpServerDetail,
  resolveMcpServerStatus,
} from './connectors/McpServerDetail';
import { McpServerForm } from './connectors/McpServerForm';

const isElectron = typeof window !== 'undefined' && window.electronAPI !== undefined;

export function SettingsConnectors({ isActive }: { isActive: boolean }) {
  const { t, i18n } = useTranslation();
  const zh = i18n?.language?.startsWith('zh');
  const { confirmDelete } = useConfirmDialog();
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);

  const [servers, setServers] = useState<MCPServerConfig[]>([]);
  const [statuses, setStatuses] = useState<MCPServerStatus[]>([]);
  const [tools, setTools] = useState<MCPToolInfo[]>([]);
  const [selectedServerId, setSelectedServerId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [editingServer, setEditingServer] = useState<MCPServerConfig | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);

  const loadServers = useCallback(async () => {
    try {
      const loaded = (await mcpClient.getServers()) as MCPServerConfig[];
      setServers(loaded || []);
      setError('');
    } catch (err) {
      console.error('Failed to load servers:', err);
      setError(tRef.current('mcp.loadServersFailed'));
    }
  }, []);

  const loadStatuses = useCallback(async () => {
    try {
      const loaded = (await mcpClient.getServerStatus()) as MCPServerStatus[];
      setStatuses(loaded || []);
    } catch (err) {
      console.error('Failed to load statuses:', err);
    }
  }, []);

  const loadTools = useCallback(async () => {
    try {
      const loaded = (await mcpClient.getTools()) as MCPToolInfo[];
      setTools(loaded || []);
    } catch (err) {
      console.error('Failed to load tools:', err);
    }
  }, []);

  const loadAll = useCallback(async () => {
    await Promise.all([loadServers(), loadStatuses(), loadTools()]);
  }, [loadServers, loadStatuses, loadTools]);

  useEffect(() => {
    if (!isElectron || !isActive) {
      return;
    }
    void loadAll();
    const interval = setInterval(() => {
      void loadTools();
      void loadStatuses();
    }, 3000);
    return () => clearInterval(interval);
  }, [isActive, loadAll, loadStatuses, loadTools]);

  useEffect(() => {
    if (error) {
      showToast('error', error);
      setError('');
    }
  }, [error]);

  // Keep a valid connector selected whenever the list changes.
  useEffect(() => {
    if (servers.length === 0) {
      setSelectedServerId(null);
      return;
    }
    if (!selectedServerId || !servers.some((item) => item.id === selectedServerId)) {
      setSelectedServerId(servers[0].id);
    }
  }, [selectedServerId, servers]);

  function notifyAuthorizationOpened() {
    const sessionOnly = desktopClient.platform() === 'darwin';
    showToast(
      'success',
      t(sessionOnly ? 'mcp.sessionAuthorizationOpened' : 'mcp.authorizationOpened')
    );
  }

  async function handleSaveServer(server: MCPServerConfig) {
    setIsLoading(true);
    setError('');
    try {
      const result = await mcpClient.saveServer(server);
      if (result && !result.success) {
        // The IPC handler persists the connector before attempting to connect.
        await loadAll();
        setSelectedServerId(server.id);
        setError([t('mcp.savedDisconnected'), result.error].filter(Boolean).join(' '));
        return;
      }
      if (result?.authorizing) {
        notifyAuthorizationOpened();
      }
      await loadAll();
      setSelectedServerId(server.id);
      setEditingServer(null);
      setShowAddForm(false);
    } catch (err) {
      setError(formatIpcError(err, t('mcp.saveServerFailed')));
    } finally {
      setIsLoading(false);
    }
  }

  async function handleDeleteServer(serverId: string) {
    const confirmed = await confirmDelete({
      message: t('mcp.deleteConnectorConfirm'),
    });
    if (!confirmed) return;
    setIsLoading(true);
    try {
      await mcpClient.deleteServer(serverId);
      if (editingServer?.id === serverId) {
        setEditingServer(null);
      }
      await loadAll();
    } catch (err) {
      setError(formatIpcError(err, t('mcp.deleteServerFailed')));
    } finally {
      setIsLoading(false);
    }
  }

  async function handleToggleEnabled(server: MCPServerConfig) {
    await handleSaveServer({ ...server, enabled: !server.enabled });
  }

  async function handleReauthorize(serverId: string) {
    setIsLoading(true);
    try {
      const result = await mcpClient.reauthorize(serverId);
      if (result && !result.success && result.error) {
        setError(result.error);
        return;
      }
      if (result?.authorizing) {
        notifyAuthorizationOpened();
      }
      await loadAll();
    } catch (err) {
      setError(formatIpcError(err, t('mcp.authorizationFailed')));
    } finally {
      setIsLoading(false);
    }
  }

  async function handleCancelAuth(serverId: string) {
    setIsLoading(true);
    try {
      await mcpClient.cancelAuthorization(serverId);
      showToast('success', t('mcp.authorizationCancelled'));
      await loadAll();
    } catch (err) {
      setError(formatIpcError(err, t('mcp.authorizationFailed')));
    } finally {
      setIsLoading(false);
    }
  }

  function getServerStatus(serverId: string) {
    return statuses.find((item) => item.id === serverId);
  }

  function getServerTools(serverId: string) {
    return tools.filter((item) => item.serverId === serverId);
  }

  function getStatusLabel(server: MCPServerConfig) {
    const serverStatus = resolveMcpServerStatus(server, getServerStatus(server.id));
    switch (serverStatus) {
      case 'connected':
        return t('mcp.connected');
      case 'failed':
        return t('mcp.failed');
      case 'authorizing':
        return t('mcp.authorizing');
      case 'needs_auth':
        return t('mcp.needsAuth');
      case 'connecting':
        return t('mcp.connecting');
      default:
        return t('mcp.disabled');
    }
  }

  const selectedServer = servers.find((item) => item.id === selectedServerId) ?? null;

  if (showAddForm || editingServer) {
    return (
      <McpServerForm
        key={editingServer?.id || 'new'}
        server={editingServer || undefined}
        onSave={handleSaveServer}
        onCancel={() => {
          setShowAddForm(false);
          setEditingServer(null);
        }}
        isLoading={isLoading}
      />
    );
  }
  if (!servers.length) {
    return (
      <div className="ps-scroll scrollbar-hover h-full overflow-y-auto">
        <section className="ps-card ps-mcp-empty">
          <h3 className="ps-title">
            <Plug size={19} />
            {zh ? '我的连接器' : t('settings.connectors')}
            <span className="ps-tag">{t('mcp.toolCount', { count: tools.length })}</span>
          </h3>
          <div className="ps-landscape" aria-hidden="true" />
          <h4>{zh ? '尚未添加连接器' : t('mcp.noConnectors')}</h4>
          <p>{zh ? '连接外部服务后，九思可在对话中调用对应工具。' : t('mcp.addConnector')}</p>
          <button
            type="button"
            disabled={isLoading}
            className="ps-action bg-cta text-cta-foreground"
            onClick={() => setShowAddForm(true)}
          >
            <Plus size={16} />
            {t('mcp.addCustomConnector')}
          </button>
        </section>
      </div>
    );
  }
  return (
    <div className="ps-scroll h-full">
      <div className="ps-card flex h-full min-h-0 flex-col overflow-hidden md:flex-row">
        {/* Left rail: connector list */}
        <aside className="flex w-full shrink-0 flex-col border-b border-border-muted bg-surface md:w-[240px] md:border-b-0 md:border-r lg:w-[256px]">
          <div className="flex h-12 shrink-0 items-center justify-between gap-2 px-3.5">
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              <Plug className="h-3.5 w-3.5 shrink-0 text-text-secondary" />
              <h2 className="truncate text-[13px] font-semibold text-text-primary">
                {t('settings.connectors')}
              </h2>
              <span className="rounded-full bg-surface-muted px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-text-secondary">
                {servers.length}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingServer(null);
                setShowAddForm(true);
              }}
              disabled={isLoading}
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full bg-accent-muted px-2.5 text-[12px] font-medium text-accent transition-colors hover:bg-accent/15 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Plus className="h-3.5 w-3.5" />
              {t('common.add')}
            </button>
          </div>

          <div className="scrollbar-hover max-h-48 flex-1 space-y-1 overflow-y-auto px-2.5 pb-3 md:max-h-none">
            {servers.map((server) => {
              const status = getServerStatus(server.id);
              const resolvedStatus = resolveMcpServerStatus(server, status);
              const serverTools = getServerTools(server.id);
              const isSelected = !showAddForm && selectedServerId === server.id;
              return (
                <button
                  key={server.id}
                  type="button"
                  onClick={() => {
                    setShowAddForm(false);
                    setEditingServer(null);
                    setSelectedServerId(server.id);
                  }}
                  aria-pressed={isSelected}
                  className={`flex w-full min-w-0 flex-col gap-0.5 rounded-xl px-3 py-2 text-left transition-colors ${
                    isSelected
                      ? 'bg-accent-muted text-accent'
                      : 'text-text-primary hover:bg-surface-hover'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${getMcpStatusDotClass(resolvedStatus)}`}
                    />
                    <span
                      className={`min-w-0 flex-1 truncate text-[13px] leading-4 ${
                        isSelected ? 'font-semibold text-accent' : 'font-medium text-text-primary'
                      }`}
                    >
                      {server.name}
                    </span>
                    {serverTools.length > 0 && (
                      <span className="shrink-0 font-mono text-[11px] tabular-nums text-text-secondary">
                        {serverTools.length}
                      </span>
                    )}
                  </div>
                  <div className="flex min-w-0 items-center gap-1.5 pl-4 text-[11.5px] leading-4 text-text-secondary">
                    <span className="shrink-0 font-mono text-[10.5px]">
                      {formatMcpTypeLabel(server.type)}
                    </span>
                    <span>·</span>
                    <span className="truncate">{getStatusLabel(server)}</span>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="flex h-10 shrink-0 items-center border-t border-border-subtle bg-surface px-4 text-[12px] text-text-secondary">
            {t('mcp.toolsAvailable', { count: tools.length })}
          </div>
        </aside>

        {selectedServer && (
          <McpServerDetail
            server={selectedServer}
            status={getServerStatus(selectedServer.id)}
            tools={getServerTools(selectedServer.id)}
            onEdit={() => setEditingServer(selectedServer)}
            onDelete={() => void handleDeleteServer(selectedServer.id)}
            onToggleEnabled={() => void handleToggleEnabled(selectedServer)}
            onReauthorize={() => void handleReauthorize(selectedServer.id)}
            onCancelAuth={() => void handleCancelAuth(selectedServer.id)}
            isLoading={isLoading}
          />
        )}
      </div>
    </div>
  );
}
