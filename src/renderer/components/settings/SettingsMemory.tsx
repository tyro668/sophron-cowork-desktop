import { GlassSelect } from '../GlassSelect';
import { memoryClient } from '../../features/memory/api/memory-client';
import { formatIpcError } from '../../utils/ipc-error';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Brain, NotebookText, NotebookPen, ListChecks, Search } from 'lucide-react';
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
  const { t, i18n } = useTranslation();
  const zh = i18n?.language?.startsWith('zh');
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
    const coreRecords = coreEntries.map((entry) => toMemoryRecord(entry, 'core', t));
    const projectRecords = projectEntries.map((entry) => toMemoryRecord(entry, 'project', t));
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
      return `${record.title} ${record.summary}`.toLowerCase().includes(normalizedQuery);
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

  return (
    <div className="ps-scroll scrollbar-hover h-full overflow-y-auto">
      <header className="ps-card ps-feature">
        <Brain className="ps-icon" />
        <div className="min-w-0 flex-1">
          <h3>{zh ? '使用记忆' : t('memory.policyTitle')}</h3>
          <p>{zh ? '在新对话中使用已保存的记忆。' : 'Use saved memories in new conversations.'}</p>
        </div>
        {enabled && Boolean(overview?.failedSessionCount) && (
          <Badge tone="error">
            {t('memory.risky')} · {overview?.failedSessionCount}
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
        <section className="ps-card ps-memory">
          <div className="flex items-center justify-between gap-2">
            <h3 className="ps-title">
              <NotebookText size={19} />
              {zh ? '记忆条目' : 'Memories'}
            </h3>
            <SettingsFlushButton
              onClick={handleRebuildWorkspace}
              disabled={!hasWorkspace || isBusy}
            >
              <ListChecks size={17} />
              {t('memory.organizeAction')}
            </SettingsFlushButton>
          </div>
          <Tabs
            value={activeTab}
            onValueChange={(value) => setActiveTab(value as MemoryTab)}
            className="contents"
          >
            <div className="ps-memory-filters">
              <TabsList>
                <TabsTrigger value="all" className="flex-1 text-[12px]">
                  {t('memory.allTab')}
                </TabsTrigger>
                <TabsTrigger value="core" className="flex-1 text-[12px]">
                  {t('memory.coreCapabilityTab')}
                </TabsTrigger>
                <TabsTrigger value="project" className="flex-1 text-[12px]">
                  {t('memory.projectContextTab')}
                </TabsTrigger>
              </TabsList>
              <GlassSelect
                ariaLabel={zh ? '更新时间' : 'Updated'}
                value={oldestFirst ? 'oldest' : 'newest'}
                onValueChange={(value) => setOldestFirst(value === 'oldest')}
                triggerClassName="h-[42px] w-[265px] max-w-full rounded-[10px] text-[15px]"
                options={[
                  {
                    value: 'newest',
                    label: zh ? '更新时间（最新优先）' : 'Updated (newest first)',
                  },
                  {
                    value: 'oldest',
                    label: zh ? '更新时间（最早优先）' : 'Updated (oldest first)',
                  },
                ]}
              />
            </div>

            <TabsContent value={activeTab} forceMount className="contents">
              {memoryRecords.length ? (
                <div className="ps-memory-records">
                  <aside className="flex min-h-0 flex-col">
                    <div className="px-3 pb-2">
                      <label className="relative flex h-9 shrink-0 items-center rounded-xl border border-border bg-surface-muted/70">
                        <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-text-secondary" />
                        <input
                          value={query}
                          onChange={(event) => setQuery(event.target.value)}
                          placeholder={t('memory.searchListPlaceholder')}
                          className="h-full w-full bg-transparent pl-8 pr-3 text-[12.5px] text-text-primary outline-none placeholder:text-text-muted"
                        />
                      </label>
                    </div>

                    <div className="scrollbar-hover max-h-56 flex-1 space-y-1 overflow-y-auto px-2.5 pb-3 md:max-h-none">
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
                        <div className="px-3 py-8 text-center text-[12.5px] text-text-muted">
                          {t('memory.noResults')}
                        </div>
                      )}
                    </div>

                    <div className="flex h-10 shrink-0 items-center border-t border-border-subtle px-4 text-[12px] tabular-nums text-text-secondary">
                      {t('memory.totalMemories', { count: filteredRecords.length })}
                    </div>
                  </aside>
                  {/* Right pane: selected memory detail */}
                  <MemoryDetailPanel
                    record={selectedRecord}
                    isBusy={isBusy}
                    onConfirm={() => selectedRecord && handleConfirm(selectedRecord)}
                    onDelete={() => selectedRecord && handleDelete(selectedRecord)}
                  />
                </div>
              ) : (
                <div className="ps-memory-empty">
                  <NotebookPen className="ps-icon" />
                  <h4>{zh ? '暂无记忆' : 'No memories yet'}</h4>
                  <p>
                    {zh
                      ? '保存记忆后，可以在这里按类别查找。'
                      : 'Saved memories will appear here by category.'}
                  </p>
                </div>
              )}
            </TabsContent>
          </Tabs>
        </section>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center p-8 text-center">
          <div className="mb-3 flex h-10 w-10 items-center justify-center border border-border-subtle bg-surface-muted text-text-muted">
            <Brain className="h-5 w-5" />
          </div>
          <p className="text-[13px] font-medium text-text-primary">{t('memory.disabledStatus')}</p>
        </div>
      )}
    </div>
  );
}
