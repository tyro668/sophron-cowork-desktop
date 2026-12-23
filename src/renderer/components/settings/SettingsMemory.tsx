import { GlassSelect } from '../GlassSelect';
import { memoryClient } from '../../features/memory/api/memory-client';
import { formatIpcError } from '../../utils/ipc-error';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowDownWideNarrow,
  ArrowUpWideNarrow,
  Brain,
  CircleAlert,
  NotebookText,
  NotebookPen,
  ListChecks,
  Search,
} from 'lucide-react';
import type { CoreMemoryEntry, MemoryOverview, ProjectMemoryEntry } from '../../types';
import { useAppStore } from '../../store';
import type { GlobalNoticeType } from '../../store';
import { showToast } from '../../utils/toast';
import { Badge, Switch } from '../ui';
import { SettingsFlushButton } from './SettingsSectionPrimitives';
import { useConfirmDialog } from '../ConfirmDialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';
import {
  getEntryTime,
  toMemoryRecord,
  type MemoryRecord,
  type MemoryTab,
} from './memory/memory-helpers';
import { MemoryDetailPanel, MemoryListItem } from './memory/MemoryDetailAndList';

export function SettingsMemory() {
  const { t } = useTranslation();
  const { confirm, confirmDelete } = useConfirmDialog();
  const activeSessionId = useAppStore((state) => state.activeSessionId);
  const sessions = useAppStore((state) => state.sessions);
  const workingDir = useAppStore((state) => state.workingDir);
  const appConfig = useAppStore((state) => state.appConfig);

  const currentSession = sessions.find((session) => session.id === activeSessionId);
  const currentWorkspace = currentSession?.cwd || workingDir || '';
  const hasWorkspace = Boolean(currentWorkspace);

  const [overview, setOverview] = useState<MemoryOverview | null>(null);
  const [coreEntries, setCoreEntries] = useState<CoreMemoryEntry[]>([]);
  const [projectEntries, setProjectEntries] = useState<ProjectMemoryEntry[]>([]);
  const [isBusy, setIsBusy] = useState(false);
  const [status, setStatus] = useState<{ text: string; tone: GlobalNoticeType } | null>(null);
  const [oldestFirst, setOldestFirst] = useState(false);
  const [activeTab, setActiveTab] = useState<MemoryTab>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    if (status) {
      showToast(status.tone, status.text);
      setStatus(null);
    }
  }, [status]);

  const enabled = overview?.enabled ?? appConfig?.memoryEnabled ?? true;

  const refreshOverview = async () => {
    const nextOverview = await memoryClient.getOverview(currentWorkspace || undefined);
    setOverview(nextOverview);
  };

  const refreshMemoryEntries = async () => {
    const [nextCoreEntries, nextProjectEntries] = await Promise.all([
      memoryClient.listCoreEntries(),
      memoryClient.listProjectEntries(currentWorkspace || undefined),
    ]);
    setCoreEntries(nextCoreEntries);
    setProjectEntries(nextProjectEntries);
  };

  const refreshAll = async () => {
    await Promise.all([refreshOverview(), refreshMemoryEntries()]);
  };

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const [nextOverview, nextCoreEntries, nextProjectEntries] = await Promise.all([
          memoryClient.getOverview(currentWorkspace || undefined),
          memoryClient.listCoreEntries(),
          memoryClient.listProjectEntries(currentWorkspace || undefined),
        ]);
        if (!cancelled) {
          setOverview(nextOverview);
          setCoreEntries(nextCoreEntries);
          setProjectEntries(nextProjectEntries);
        }
      } catch (error) {
        if (!cancelled) {
          setStatus({
            text: formatIpcError(error, String(error)),
            tone: 'error',
          });
        }
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [currentWorkspace]);

  const memoryRecords = useMemo<MemoryRecord[]>(() => {
    const coreRecords = coreEntries.map((entry) => toMemoryRecord(entry, t));
    const projectRecords = projectEntries.map((entry) => toMemoryRecord(entry, t));
    return [...coreRecords, ...projectRecords].sort((a, b) => {
      const aTime = getEntryTime(a.raw);
      const bTime = getEntryTime(b.raw);
      return oldestFirst ? aTime - bTime : bTime - aTime;
    });
  }, [coreEntries, projectEntries, t, oldestFirst]);

  const filteredRecords = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return memoryRecords.filter((record) => {
      if (activeTab !== 'all' && record.kind !== activeTab) return false;
      if (!normalizedQuery) return true;
      return `${record.category} ${record.title} ${record.summary} ${record.sourceLabel}`
        .toLowerCase()
        .includes(normalizedQuery);
    });
  }, [activeTab, memoryRecords, query]);

  useEffect(() => {
    if (filteredRecords.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !filteredRecords.some((record) => record.id === selectedId)) {
      setSelectedId(filteredRecords[0].id);
    }
  }, [filteredRecords, selectedId]);

  const selectedRecord =
    filteredRecords.find((record) => record.id === selectedId) ?? filteredRecords[0] ?? null;

  // A selection can move out of view when sorting or confirming an entry.
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = listRef.current;
    const item = list?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!list || !item) return;
    const bounds = list.getBoundingClientRect();
    const row = item.getBoundingClientRect();
    if (row.top < bounds.top) list.scrollTop += row.top - bounds.top;
    else if (row.bottom > bounds.bottom) list.scrollTop += row.bottom - bounds.bottom;
  }, [filteredRecords, selectedId]);

  const runBusyAction = async (action: () => Promise<void>) => {
    setIsBusy(true);
    try {
      await action();
    } catch (error) {
      setStatus({ text: formatIpcError(error, String(error)), tone: 'error' });
    } finally {
      setIsBusy(false);
    }
  };

  const handleToggle = () => {
    void runBusyAction(async () => {
      await memoryClient.setEnabled(!enabled);
      await refreshOverview();
    });
  };

  const handleConfirm = (record: MemoryRecord) => {
    void runBusyAction(async () => {
      const updates = { confidence: 1, status: 'active' as const };
      const updated =
        record.kind === 'core'
          ? await memoryClient.updateCoreEntry((record.raw as CoreMemoryEntry).combinedKey, updates)
          : await memoryClient.updateProjectEntry((record.raw as ProjectMemoryEntry).id, updates);
      if (!updated) {
        throw new Error(t('memory.deleteEntryNotFound'));
      }
      await refreshAll();
      setStatus({ text: t('memory.confirmSuccess'), tone: 'success' });
    });
  };

  const handleDelete = (record: MemoryRecord) => {
    void (async () => {
      const confirmed = await confirmDelete({
        message: t('memory.deleteEntryConfirm'),
      });
      if (!confirmed) return;
      await runBusyAction(async () => {
        if (record.kind === 'core') {
          const result = await memoryClient.deleteCoreEntry(
            (record.raw as CoreMemoryEntry).combinedKey
          );
          if (!result.success) {
            throw new Error(t('memory.deleteEntryNotFound'));
          }
          setCoreEntries((current) =>
            current.filter(
              (entry) => entry.combinedKey !== (record.raw as CoreMemoryEntry).combinedKey
            )
          );
        } else {
          const result = await memoryClient.deleteProjectEntry(
            (record.raw as ProjectMemoryEntry).id
          );
          if (!result.success) {
            throw new Error(t('memory.deleteEntryNotFound'));
          }
          setProjectEntries((current) =>
            current.filter((entry) => entry.id !== (record.raw as ProjectMemoryEntry).id)
          );
        }
        await refreshAll();
      });
    })();
  };

  const handleRebuildWorkspace = () => {
    if (!currentWorkspace) {
      setStatus({ text: t('memory.noWorkspace'), tone: 'warning' });
      return;
    }
    void (async () => {
      const confirmed = await confirm({
        message: t('memory.rebuildConfirm'),
      });
      if (!confirmed) return;
      await runBusyAction(async () => {
        const result = await memoryClient.rebuildWorkspace(currentWorkspace);
        await refreshAll();
        setStatus({
          text:
            result.commitError || !result.success
              ? result.commitError
                ? t('memory.rebuildCommitFailed', {
                    error: result.commitError,
                  })
                : result.committedSessionCount > 0
                  ? t('memory.rebuildPartialSuccess', {
                      succeeded: result.committedSessionCount,
                      failed: result.failedSessionCount,
                    })
                  : t('memory.rebuildAborted', {
                      failed: result.failedSessionCount,
                    })
              : t('memory.rebuildSuccess'),
          tone: result.success ? 'success' : result.commitError ? 'error' : 'warning',
        });
      });
    })();
  };

  const SortIcon = oldestFirst ? ArrowUpWideNarrow : ArrowDownWideNarrow;
  return (
    <div className="ps-scroll ps-memory-page scrollbar-hover flex h-full flex-col overflow-y-auto">
      <header className="ps-card ps-feature shrink-0">
        <Brain className="ps-icon" />
        <div className="min-w-0 flex-1">
          <h3>{t('memory.policyTitle')}</h3>
          <p>{t('memory.policyHint')}</p>
        </div>
        {enabled && !!overview?.failedSessionCount && (
          <Badge tone="error" className="shrink-0 border-0 px-2.5 py-1">
            <CircleAlert size={14} />
            {t('memory.failedSessions', { count: overview.failedSessionCount })}
          </Badge>
        )}
        <Switch
          size="sm"
          checked={enabled}
          onCheckedChange={handleToggle}
          disabled={isBusy}
          aria-label={t('memory.policyToggleLabel')}
        />
      </header>
      {enabled ? (
        <section className="ps-card ps-memory flex flex-1 flex-col overflow-hidden">
          <div className="ps-memory-tools">
            <h3 className="ps-title">
              <NotebookText size={19} />
              {t('memory.entriesTitle')}
            </h3>
            <label className="relative min-w-0">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-text-secondary"
                size={16}
              />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t('memory.searchListPlaceholder')}
                aria-label={t('memory.searchListPlaceholder')}
                className="w-full rounded-[10px] border border-border bg-surface-muted/70 pl-8 pr-3 placeholder:text-text-muted"
              />
            </label>
            <GlassSelect
              ariaLabel={t('memory.updatedAt')}
              value={oldestFirst ? 'oldest' : 'newest'}
              onValueChange={(value) => setOldestFirst(value === 'oldest')}
              triggerIcon={<SortIcon size={16} className="shrink-0 text-text-secondary" />}
              triggerClassName="w-auto rounded-[10px] shadow-none"
              options={[
                { value: 'newest', label: t('memory.newestFirst') },
                { value: 'oldest', label: t('memory.oldestFirst') },
              ]}
            />
            <SettingsFlushButton
              onClick={handleRebuildWorkspace}
              disabled={!hasWorkspace || isBusy}
              title={!hasWorkspace ? t('memory.noWorkspace') : undefined}
            >
              <ListChecks size={16} />
              {t('memory.organizeAction')}
            </SettingsFlushButton>
          </div>
          {memoryRecords.length ? (
            <div className="ps-memory-records min-h-0 flex-1">
              <aside className="flex min-h-0 min-w-0 flex-col">
                <Tabs
                  value={activeTab}
                  onValueChange={(value) => setActiveTab(value as MemoryTab)}
                  className="flex min-h-0 flex-1 flex-col"
                >
                  <TabsList aria-label={t('memory.entriesTitle')}>
                    <TabsTrigger value="all">{t('memory.allTab')}</TabsTrigger>
                    <TabsTrigger value="core">{t('memory.coreCapabilityTab')}</TabsTrigger>
                    <TabsTrigger value="project">{t('memory.projectContextTab')}</TabsTrigger>
                  </TabsList>
                  <TabsContent
                    ref={listRef}
                    value={activeTab}
                    className="ps-memory-list scrollbar-hover min-h-0 flex-1 overflow-y-auto"
                  >
                    {filteredRecords.length ? (
                      filteredRecords.map((record) => (
                        <MemoryListItem
                          key={record.id}
                          record={record}
                          selected={selectedRecord?.id === record.id}
                          onSelect={() => setSelectedId(record.id)}
                        />
                      ))
                    ) : (
                      <div className="py-8 text-center text-text-muted">
                        {t('memory.noResults')}
                      </div>
                    )}
                  </TabsContent>
                </Tabs>
                <footer className="ps-memory-footer text-text-secondary">
                  <span className="inline-flex items-center gap-2">
                    <span className="size-1.5 rounded-full bg-warning" />
                    {t('memory.confidencePending')}
                  </span>
                  <span aria-live="polite">
                    {t('memory.totalMemories', { count: filteredRecords.length })}
                  </span>
                </footer>
              </aside>
              <MemoryDetailPanel
                key={selectedRecord?.id}
                record={selectedRecord}
                isBusy={isBusy}
                onConfirm={() => selectedRecord && handleConfirm(selectedRecord)}
                onDelete={() => selectedRecord && handleDelete(selectedRecord)}
              />
            </div>
          ) : (
            <div className="ps-memory-empty grid flex-1 place-content-center justify-items-center text-center">
              <NotebookPen className="ps-icon" />
              <h4>{t('memory.emptyTitle')}</h4>
              <p>{t('memory.emptyHint')}</p>
            </div>
          )}
        </section>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center text-text-secondary">
          <Brain className="ps-icon" />
          <p>{t('memory.disabledStatus')}</p>
        </div>
      )}
    </div>
  );
}
