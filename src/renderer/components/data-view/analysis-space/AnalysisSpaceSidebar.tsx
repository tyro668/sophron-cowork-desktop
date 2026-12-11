/**
 * 云空间 › 分析空间：左侧空间与项目树。
 */
import {
  ChevronRight,
  Database,
  FolderKanban,
  Loader2,
  MoreVertical,
  RefreshCw,
  Settings2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { PersonalAnalysisProject, PersonalAnalysisSpace } from '../../../types';
import { GlassDropdownMenu, GlassMenuItem } from '../../GlassDropdownMenu';
import { Badge } from '../../ui/badge';
import { DataTableSearch, fixedTabGroupWidth, flatToolbarRowClass } from '../shared';
import type { SelectedProject } from './helpers';

interface AnalysisSpaceSidebarProps {
  usesStoredConnection: boolean;
  loadingCatalog: boolean;
  spaces: PersonalAnalysisSpace[];
  projectsBySpace: Record<string, PersonalAnalysisProject[]>;
  expandedSpaceIds: string[];
  loadingProjectsBySpace: Record<string, boolean>;
  selectedProject: SelectedProject | null;
  tableSearchQuery: string;
  loadingTables: boolean;
  loadingDriveFiles: boolean;
  onBackToRoot: () => void;
  onTableSearchChange: (value: string) => void;
  onRefreshCatalog: () => void;
  onOpenSettings: () => void;
  onToggleSpace: (spaceId: string) => void;
  onSelectProject: (project: SelectedProject) => void;
  onRefreshProject: (project: SelectedProject) => void;
}

export function AnalysisSpaceSidebar({
  usesStoredConnection,
  loadingCatalog,
  spaces,
  projectsBySpace,
  expandedSpaceIds,
  loadingProjectsBySpace,
  selectedProject,
  tableSearchQuery,
  loadingTables,
  loadingDriveFiles,
  onBackToRoot,
  onTableSearchChange,
  onRefreshCatalog,
  onOpenSettings,
  onToggleSpace,
  onSelectProject,
  onRefreshProject,
}: AnalysisSpaceSidebarProps) {
  const { t } = useTranslation();

  return (
    <aside
      className="flex min-h-0 flex-shrink-0 flex-col border-r border-border-subtle bg-surface"
      style={{ width: fixedTabGroupWidth(3) }}
      data-testid="analysis-space-tree"
    >
      <div
        className="flex h-12 flex-shrink-0 items-center justify-between border-b border-border-subtle bg-surface px-3"
        data-testid="analysis-space-tree-header"
      >
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <nav
            aria-label={t('cloudSpace.title')}
            data-testid="cloud-space-breadcrumb"
            className="flex min-w-0 items-center text-xs"
          >
            <button
              type="button"
              onClick={onBackToRoot}
              data-testid="cloud-space-breadcrumb-root"
              className="flex-shrink-0 font-normal text-text-muted transition-colors hover:text-accent"
            >
              {t('cloudSpace.title')}
            </button>
            <ChevronRight aria-hidden className="mx-1 h-3.5 w-3.5 flex-shrink-0 text-text-muted" />
            <span
              aria-current="page"
              data-testid="cloud-space-breadcrumb-current"
              title={t('analysisSpace.title')}
              className="min-w-0 truncate font-semibold text-text-primary"
            >
              {t('analysisSpace.title')}
            </span>
          </nav>
          <Badge
            tone={usesStoredConnection ? 'accent' : 'success'}
            data-testid="analysis-space-mode-badge"
            className="flex-shrink-0"
          >
            {t(
              usesStoredConnection ? 'analysisSpace.apiModeBadge' : 'analysisSpace.accountModeBadge'
            )}
          </Badge>
        </div>
      </div>

      <div
        className={`${flatToolbarRowClass} bg-surface-muted/50`}
        data-testid="analysis-space-table-search-row"
      >
        <DataTableSearch
          value={tableSearchQuery}
          onChange={onTableSearchChange}
          placeholder={t('analysisSpace.searchTablesPlaceholder')}
          className="min-w-0 border-l-0"
          testId="analysis-space-table-search"
        />
        <GlassDropdownMenu
          align="end"
          contentClassName="w-44"
          trigger={
            <button
              type="button"
              className="inline-flex h-full w-9 flex-shrink-0 items-center justify-center rounded-none border-l border-border-subtle text-text-secondary transition-colors hover:bg-accent-muted hover:text-accent"
              aria-label={t('data.actions.more')}
              title={t('data.actions.more')}
              data-testid="analysis-space-more"
            >
              {loadingCatalog ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <MoreVertical className="h-4 w-4" />
              )}
            </button>
          }
        >
          <GlassMenuItem icon={<Settings2 className="h-3.5 w-3.5" />} onSelect={onOpenSettings}>
            {t('cloudDatasource.actions.openSettings')}
          </GlassMenuItem>
          <GlassMenuItem
            icon={<RefreshCw className="h-3.5 w-3.5" />}
            disabled={loadingCatalog}
            onSelect={onRefreshCatalog}
          >
            {t('data.actions.refresh')}
          </GlassMenuItem>
        </GlassDropdownMenu>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto bg-surface pb-2">
        {spaces.length === 0 && !loadingCatalog ? (
          <div className="px-3 py-6 text-[13px] text-text-muted">
            <div>{t('analysisSpace.noSpaces')}</div>
          </div>
        ) : (
          <div>
            {spaces.map((space) => {
              const projects = projectsBySpace[space.spaceId] ?? [];
              const expanded = expandedSpaceIds.includes(space.spaceId);
              const projectsLoaded = Object.prototype.hasOwnProperty.call(
                projectsBySpace,
                space.spaceId
              );
              const projectCount = projectsLoaded ? projects.length : space.projectCount || 0;
              const loadingProjects = Boolean(loadingProjectsBySpace[space.spaceId]);

              return (
                <section key={space.spaceId}>
                  <button
                    type="button"
                    onClick={() => onToggleSpace(space.spaceId)}
                    className="flex h-8 w-full items-center gap-2 rounded-none px-3 text-left transition-colors hover:bg-surface-hover"
                  >
                    <ChevronRight
                      className={`h-3.5 w-3.5 flex-shrink-0 text-text-muted transition-transform ${
                        expanded ? 'rotate-90' : ''
                      }`}
                    />
                    <Database className="h-3.5 w-3.5 flex-shrink-0 text-accent-text" />
                    <span className="min-w-0 flex-1 truncate text-[12px] font-semibold text-text-primary">
                      {space.spaceName}
                    </span>
                    {loadingProjects ? (
                      <Loader2 className="h-3.5 w-3.5 flex-shrink-0 animate-spin text-text-muted" />
                    ) : (
                      <span className="flex-shrink-0 text-[11px] font-medium tabular-nums text-text-muted">
                        {t('analysisSpace.projectCount', { count: projectCount })}
                      </span>
                    )}
                  </button>
                  {expanded && (
                    <div>
                      {!projectsLoaded || loadingProjects ? (
                        <div className="flex h-8 items-center pl-8 pr-3 text-[12px] text-text-muted">
                          {t('analysisSpace.loadingProjects')}
                        </div>
                      ) : projects.length === 0 ? (
                        <div className="flex h-8 items-center pl-8 pr-3 text-[12px] text-text-muted">
                          {t('analysisSpace.noProjects')}
                        </div>
                      ) : (
                        projects.map((project) => {
                          const active =
                            selectedProject?.spaceId === space.spaceId &&
                            selectedProject.projectId === project.projectId;
                          const refreshing = active && (loadingTables || loadingDriveFiles);
                          return (
                            <div
                              key={project.projectId}
                              className={`group flex h-8 items-stretch rounded-none transition-colors ${
                                active
                                  ? 'bg-accent-muted shadow-[inset_2px_0_0_var(--color-accent)]'
                                  : 'hover:bg-surface-hover'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  onSelectProject({
                                    spaceId: space.spaceId,
                                    projectId: project.projectId,
                                  })
                                }
                                className={`flex min-w-0 flex-1 items-center gap-2 pl-8 pr-2 text-left text-[13px] font-medium ${
                                  active
                                    ? 'text-accent-text'
                                    : 'text-text-secondary group-hover:text-text-primary'
                                }`}
                              >
                                <FolderKanban className="h-3.5 w-3.5 flex-shrink-0" />
                                <span className="min-w-0 flex-1 truncate">
                                  {project.projectName}
                                </span>
                              </button>
                              <GlassDropdownMenu
                                align="start"
                                side="right"
                                sideOffset={4}
                                contentClassName="w-44"
                                trigger={
                                  <button
                                    type="button"
                                    className={`inline-flex h-full w-8 flex-shrink-0 items-center justify-center rounded-none text-text-muted transition-all hover:bg-accent-muted hover:text-accent ${
                                      refreshing
                                        ? 'opacity-100'
                                        : 'opacity-0 focus-visible:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100'
                                    }`}
                                    aria-label={t('data.actions.more')}
                                    title={t('data.actions.more')}
                                  >
                                    {refreshing ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                      <MoreVertical className="h-3.5 w-3.5" />
                                    )}
                                  </button>
                                }
                              >
                                <GlassMenuItem
                                  icon={<RefreshCw className="h-3.5 w-3.5" />}
                                  disabled={refreshing}
                                  onSelect={() =>
                                    onRefreshProject({
                                      spaceId: space.spaceId,
                                      projectId: project.projectId,
                                    })
                                  }
                                >
                                  {t('data.actions.refresh')}
                                </GlassMenuItem>
                              </GlassDropdownMenu>
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}
