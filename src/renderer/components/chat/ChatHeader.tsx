import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { PanelRightClose, PanelRightOpen, Plug } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { mcpClient } from '../../features/mcp/api/mcp-client';
import { useAppStore } from '../../store';

interface ChatHeaderProps {
  title: string;
  isElectron: boolean;
}

interface ContextTooltipState {
  top: number;
  right: number;
}

export function ChatHeader({ title, isElectron }: ChatHeaderProps) {
  const { t } = useTranslation();
  const contextPanelCollapsed = useAppStore((s) => s.contextPanelCollapsed);
  const toggleContextPanel = useAppStore((s) => s.toggleContextPanel);
  const [contextTooltip, setContextTooltip] = useState<ContextTooltipState | null>(null);
  const [activeConnectors, setActiveConnectors] = useState<
    { id: string; name: string; connected: boolean; toolCount: number }[]
  >([]);
  const [showConnectorLabel, setShowConnectorLabel] = useState(true);
  const headerRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const connectorMeasureRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isElectron || !mcpClient.isAvailable()) return;
    const loadConnectors = async () => {
      try {
        const statuses = await mcpClient.getServerStatus();
        const active =
          (
            statuses as Array<{ id: string; name: string; connected: boolean; toolCount: number }>
          )?.filter((s) => s.connected && s.toolCount > 0) || [];
        setActiveConnectors(active);
      } catch (err) {
        console.error('Failed to load MCP connectors:', err);
      }
    };
    void loadConnectors();
    const interval = setInterval(() => void loadConnectors(), 5000);
    return () => clearInterval(interval);
  }, [isElectron]);

  useEffect(() => {
    const titleEl = titleRef.current;
    const headerEl = headerRef.current;
    const measureEl = connectorMeasureRef.current;
    if (!titleEl || !headerEl || !measureEl) {
      setShowConnectorLabel(true);
      return;
    }
    const updateLabelVisibility = () => {
      const isTruncated = titleEl.scrollWidth > titleEl.clientWidth;
      const headerStyle = window.getComputedStyle(headerEl);
      const paddingLeft = Number.parseFloat(headerStyle.paddingLeft) || 0;
      const paddingRight = Number.parseFloat(headerStyle.paddingRight) || 0;
      const contentWidth = headerEl.clientWidth - paddingLeft - paddingRight;
      const titleWidth = titleEl.getBoundingClientRect().width;
      const rightColumnWidth = Math.max(0, (contentWidth - titleWidth) / 2);
      // Reserve space for the far-right context toggle button and gap.
      const toggleButtonReserve = 40;
      const connectorFullWidth = measureEl.getBoundingClientRect().width;
      setShowConnectorLabel(
        !isTruncated && rightColumnWidth - toggleButtonReserve >= connectorFullWidth
      );
    };
    updateLabelVisibility();
    const observer = new ResizeObserver(updateLabelVisibility);
    observer.observe(titleEl);
    observer.observe(headerEl);
    return () => observer.disconnect();
  }, [title, activeConnectors.length]);

  const contextToggleLabel = contextPanelCollapsed
    ? t('context.expandContext')
    : t('context.collapseContext');

  const showContextTooltip = (element: HTMLElement) => {
    const rect = element.getBoundingClientRect();
    setContextTooltip({
      top: rect.bottom + 8,
      right: Math.max(8, window.innerWidth - rect.right),
    });
  };

  const hideContextTooltip = () => setContextTooltip(null);

  return (
    <div
      ref={headerRef}
      className="glass-panel-header titlebar-drag relative grid h-12 grid-cols-[1fr_auto_1fr] items-center px-4 lg:px-6"
    >
      <div aria-hidden="true" />
      <h2
        ref={titleRef}
        className="text-[15px] font-medium text-text-primary text-center truncate max-w-[40vw] lg:max-w-[32rem]"
      >
        {title}
      </h2>
      <div className="titlebar-no-drag flex items-center justify-self-end gap-2">
        {activeConnectors.length > 0 && (
          <>
            <div
              ref={connectorMeasureRef}
              aria-hidden="true"
              className="absolute left-0 top-0 -z-10 opacity-0 pointer-events-none"
            >
              <div className="flex items-center gap-2 px-2.5 py-1 rounded-full">
                <Plug className="w-3.5 h-3.5" />
                <span className="text-xs font-medium whitespace-nowrap">
                  {t('chat.connectorCount', { count: activeConnectors.length })}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-mcp/10">
              <Plug className="w-3.5 h-3.5 text-mcp" />
              <span className="text-xs text-mcp font-medium">
                {showConnectorLabel
                  ? t('chat.connectorCount', { count: activeConnectors.length })
                  : activeConnectors.length}
              </span>
            </div>
          </>
        )}
        <button
          type="button"
          data-testid="chat-context-panel-toggle"
          onClick={() => {
            hideContextTooltip();
            toggleContextPanel();
          }}
          onMouseEnter={(event) => showContextTooltip(event.currentTarget)}
          onMouseLeave={hideContextTooltip}
          onFocus={(event) => showContextTooltip(event.currentTarget)}
          onBlur={hideContextTooltip}
          aria-expanded={!contextPanelCollapsed}
          aria-label={contextToggleLabel}
          aria-pressed={!contextPanelCollapsed}
          className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors ${
            contextPanelCollapsed
              ? 'text-text-secondary hover:bg-surface-hover hover:text-text-primary'
              : 'bg-surface-active/70 text-text-primary hover:bg-surface-hover'
          }`}
        >
          {contextPanelCollapsed ? (
            <PanelRightOpen className="h-4 w-4" />
          ) : (
            <PanelRightClose className="h-4 w-4" />
          )}
        </button>
      </div>

      {contextTooltip && typeof document !== 'undefined'
        ? createPortal(
            <div
              role="tooltip"
              data-testid="chat-context-panel-tooltip"
              style={{ top: contextTooltip.top, right: contextTooltip.right }}
              className="pointer-events-none fixed z-[10010] whitespace-nowrap rounded-md border border-border-muted bg-surface px-2.5 py-1 text-[12px] font-medium leading-4 text-text-primary shadow-elevated"
            >
              {contextToggleLabel}
            </div>,
            document.body
          )
        : null}
    </div>
  );
}
