import { useEffect, useMemo, useRef, useState } from 'react';
import { Folder, MessageSquare, Search, X, FileText, CornerDownLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { desktopClient } from '../../features/desktop/api/desktop-client';
import type { Project, Session, SessionSearchMatch } from '../../../shared/contracts';
import { Dialog, Kbd } from '../ui';

export interface SidebarSearchDialogProps {
  open: boolean;
  sessions: Session[];
  projects?: Project[];
  onProject?: (cwd: string) => void;
  workingDir?: string | null;
  projectLabelBySessionId: Record<string, string>;
  onSearchSessions: (query: string, limit?: number) => Promise<SessionSearchMatch[]>;
  onSelectSession: (sessionId: string) => void;
  onClose: () => void;
}

interface SearchDisplayItem {
  session: Session;
  projectLabel: string;
  snippet?: string;
}

const RECENT_LIMIT = 25;
const SEARCH_LIMIT = 40;
const SEARCH_DEBOUNCE_MS = 100;

function renderHighlightedText(text: string, rawQuery: string) {
  const query = rawQuery.trim();
  if (!query) return text;
  const lowerText = text.toLowerCase();
  const lowerQuery = query.toLowerCase();
  const matchIndex = lowerText.indexOf(lowerQuery);
  if (matchIndex < 0) return text;

  const before = text.slice(0, matchIndex);
  const matched = text.slice(matchIndex, matchIndex + query.length);
  const after = text.slice(matchIndex + query.length);
  return (
    <>
      {before}
      <span className="font-semibold text-accent">{matched}</span>
      {after}
    </>
  );
}

export function SidebarSearchDialog({
  open,
  sessions,
  projects = [],
  onProject,
  workingDir,
  projectLabelBySessionId,
  onSearchSessions,
  onSelectSession,
  onClose,
}: SidebarSearchDialogProps) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [searchFailed, setSearchFailed] = useState(false);
  const [remoteMatches, setRemoteMatches] = useState<SessionSearchMatch[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setRemoteMatches([]);
      setActiveIndex(0);
    }
  }, [open]);

  const trimmedQuery = query.trim();
  const normalizedQuery = trimmedQuery.toLowerCase();

  useEffect(() => {
    if (!open) return;
    setSearchFailed(false);
    if (!normalizedQuery) {
      requestSeqRef.current += 1;
      setRemoteMatches([]);
      return;
    }

    const requestId = ++requestSeqRef.current;
    const timer = window.setTimeout(() => {
      void onSearchSessions(trimmedQuery, SEARCH_LIMIT)
        .then((results) => {
          if (requestSeqRef.current === requestId) {
            setRemoteMatches(results);
          }
        })
        .catch(() => {
          if (requestSeqRef.current === requestId) {
            setSearchFailed(true);
            setRemoteMatches([]);
          }
        });
    }, SEARCH_DEBOUNCE_MS);

    return () => window.clearTimeout(timer);
  }, [normalizedQuery, onSearchSessions, open, trimmedQuery]);

  const sessionsById = useMemo(() => {
    const map = new Map<string, Session>();
    for (const session of sessions) {
      map.set(session.id, session);
    }
    return map;
  }, [sessions]);

  const matches = useMemo<SearchDisplayItem[]>(() => {
    if (!normalizedQuery) {
      return [...sessions]
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, RECENT_LIMIT)
        .map((session) => ({
          session,
          projectLabel: projectLabelBySessionId[session.id] ?? '',
        }));
    }

    const merged = new Map<string, SearchDisplayItem>();

    // 先合并本地标题与项目即时匹配，确保输入零延迟反馈
    for (const session of [...sessions].sort((a, b) => b.updatedAt - a.updatedAt)) {
      const projectLabel = projectLabelBySessionId[session.id] ?? '';
      if (
        session.title.toLowerCase().includes(normalizedQuery) ||
        projectLabel.toLowerCase().includes(normalizedQuery)
      ) {
        merged.set(session.id, { session, projectLabel });
      }
    }

    // 再叠加后端全文检索结果（含消息正文命中摘要）
    for (const match of remoteMatches) {
      const session = sessionsById.get(match.sessionId);
      if (!session) continue;
      const projectLabel = projectLabelBySessionId[session.id] ?? '';
      const existing = merged.get(session.id);
      if (existing) {
        if (match.snippet && !existing.snippet) {
          existing.snippet = match.snippet;
        }
      } else {
        merged.set(session.id, {
          session,
          projectLabel,
          snippet: match.snippet,
        });
      }
    }

    return Array.from(merged.values()).slice(0, SEARCH_LIMIT);
  }, [normalizedQuery, projectLabelBySessionId, remoteMatches, sessions, sessionsById]);

  const [files, setFiles] = useState<string[]>([]);
  // Only search recent files in the current workspace, never walk unrelated project roots.
  useEffect(() => {
    let active = true;
    setFiles([]);
    if (!open || !workingDir || !desktopClient.canListRecentFiles()) return;
    void desktopClient
      .listRecentFiles(workingDir, Date.now() - 30 * 86400000, 80)
      ?.then((list) => {
        if (active) setFiles(list.map((f) => f.path));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [open, workingDir]);
  const filename = (path: string) => path.split(/[\\/]/).pop() || path;
  const displayItems = [
    ...projects
      .filter(
        (pr) =>
          onProject &&
          normalizedQuery &&
          (pr.name || filename(pr.cwd)).toLowerCase().includes(normalizedQuery)
      )
      .slice(0, 8)
      .map((pr) => ({
        group: t('sidebar.projectsTitle'),
        key: 'p:' + pr.id,
        icon: Folder,
        title: pr.name || filename(pr.cwd),
        hint: filename(pr.cwd),
        action: () => onProject?.(pr.cwd),
      })),
    ...matches.map((m) => ({
      group: normalizedQuery ? t('jade.conversations') : t('sidebar.recents'),
      key: m.session.id,
      icon: MessageSquare,
      title: m.session.title,
      hint: [m.projectLabel, m.snippet].filter(Boolean).join(' · '),
      action: () => onSelectSession(m.session.id),
    })),
    ...files
      .filter((path) => normalizedQuery && filename(path).toLowerCase().includes(normalizedQuery))
      .slice(0, 12)
      .map((path) => ({
        group: t('jade.files'),
        key: 'f:' + path,
        icon: FileText,
        title: filename(path),
        hint: workingDir ? filename(workingDir) : '',
        action: () => void desktopClient.reveal(path),
      })),
  ];
  useEffect(() => {
    setActiveIndex(0);
  }, [normalizedQuery, displayItems.length]);

  useEffect(() => {
    const el = itemRefs.current[activeIndex];
    el?.scrollIntoView?.({ block: 'nearest' });
  }, [activeIndex]);

  const safeActiveIndex =
    displayItems.length === 0 ? -1 : Math.min(activeIndex, displayItems.length - 1);

  const handleConfirmIndex = (index: number) => {
    const target = displayItems[index];
    if (!target) return;
    target.action();
    onClose();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
      closeOnOverlayClick
      ariaLabel={t('sidebar.searchModalTitle')}
      className="w-[min(720px,calc(100vw-2rem))] max-w-none gap-0 overflow-hidden rounded-[20px] p-0"
    >
      <div data-testid="sidebar-search-dialog" className="flex flex-col bg-surface">
        <div className="flex h-16 shrink-0 items-center gap-2.5 border-b border-border-subtle px-3.5">
          <Search className="h-4 w-4 flex-shrink-0 text-text-muted" />
          <input
            data-autofocus
            data-testid="sidebar-search-dialog-input"
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                if (displayItems.length === 0) return;
                event.preventDefault();
                setActiveIndex((prev) => (prev + 1) % displayItems.length);
              } else if (event.key === 'ArrowUp') {
                if (displayItems.length === 0) return;
                event.preventDefault();
                setActiveIndex((prev) => (prev - 1 + displayItems.length) % displayItems.length);
              } else if (event.key === 'Enter') {
                if (safeActiveIndex < 0) return;
                event.preventDefault();
                handleConfirmIndex(safeActiveIndex);
              }
            }}
            placeholder={t('sidebar.searchModalPlaceholder')}
            aria-label={t('sidebar.searchModalPlaceholder')}
            className="h-full min-w-0 flex-1 border-0 bg-transparent text-[17px] text-text-primary placeholder:text-text-muted outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label={t('common.clear')}
              title={t('common.clear')}
              className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-surface-hover hover:text-text-primary"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <Kbd size="xs">Esc</Kbd>
        </div>

        <div className="max-h-[min(54vh,450px)] min-h-[220px] overflow-y-auto p-4">
          {searchFailed && (
            <div role="alert" className="px-4 py-2 text-sm text-error">
              {t('sidebar.searchFailed')}
            </div>
          )}
          {displayItems.length === 0 ? (
            !searchFailed && (
              <div className="flex h-[148px] items-center justify-center px-4 text-center text-[16px] text-text-muted">
                {normalizedQuery ? t('sidebar.searchNoResults') : t('sidebar.noTasks')}
              </div>
            )
          ) : (
            <div role="listbox" aria-label={t('sidebar.searchModalTitle')}>
              {displayItems.map((item, index) => {
                const isSelected = index === safeActiveIndex;
                return (
                  <div role="presentation" key={item.key}>
                    {displayItems[index - 1]?.group !== item.group && (
                      <div className="px-3 pb-1 pt-3 text-sm font-medium text-text-muted">
                        {item.group}
                      </div>
                    )}
                    <button
                      ref={(node) => {
                        itemRefs.current[index] = node;
                      }}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => handleConfirmIndex(index)}
                      className={`flex w-full flex-col rounded-xl px-3 py-2 text-left transition-colors ${
                        isSelected ? 'bg-accent-muted text-accent' : 'hover:bg-surface-hover'
                      }`}
                    >
                      <span className="flex w-full items-center gap-3">
                        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-muted text-accent">
                          <item.icon size={19} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[16px] font-medium">
                            {renderHighlightedText(item.title, trimmedQuery)}
                          </span>
                          {item.hint && (
                            <span className="block truncate text-sm text-text-secondary">
                              {renderHighlightedText(item.hint, trimmedQuery)}
                            </span>
                          )}
                        </span>
                        {isSelected && <CornerDownLeft size={17} />}
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
        <footer className="flex items-center gap-2 border-t border-border-muted px-6 py-4 text-sm text-text-muted">
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd>
          {t('jade.select')}
          <Kbd>↵</Kbd>
          {t('jade.open')}
          <span className="ml-auto">{t('jade.count', { count: displayItems.length })}</span>
        </footer>
      </div>
    </Dialog>
  );
}
