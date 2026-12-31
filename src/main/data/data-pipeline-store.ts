/**
 * @module data/data-pipeline-store
 *
 * Public facade for the data workspace. Wires the infrastructure context,
 * the per-table repositories, and the application services together, then
 * exposes the same method surface the old inheritance chain provided so
 * command services and IPC handlers stay unchanged.
 *
 * Layers:
 *   DataStoreContext        — DuckDB + SQLite metadata runtime (infra)
 *   store/repositories/*    — row-level access per metadata table
 *   store/services/*        — workflow/rawTable/normalizer application logic
 */
import { isImportedLibrary } from '../migration/libraries';
import type { WatermarkUpdate } from './store/repositories/watermark-repository';
import type {
  DataPipeline,
  DataColumnTypeInfo,
  DataCreateResultTableInput,
  DataCreatePipelineInput,
  DataDashboard,
  DataDeleteScope,
  DataDeleteTarget,
  DataDashboardQuery,
  DataRawTable,
  DataAssignGroupInput,
  DataExportTableInput,
  DataCreateGroupInput,
  DataGroup,
  DataGroupScope,
  DataImportRawTableInput,
  DataRenameGroupInput,
  DataRawTableNormalizerArtifact,
  DataRawTableNormalizerArtifactVersion,
  DataRawTableNormalizerUsage,
  DataRawTableNormalizerVersionSaveResult,
  DataRawTablePreview,
  DataRawTableSourceSummary,
  DataResultTable,
  DataPreviewRawTableSourceInput,
  DataPreviewRawTableInput,
  DataPreviewRawTableNormalizerVersionInput,
  DataPreviewWorkflowNodeInput,
  DataRunPipelineInput,
  DataSaveRawTableNormalizerDraftInput,
  DataSummarizeRawTableSourceInput,
  DataPipelineRun,
  DataPipelineWorkflow,
  DataUpdateRawTableInput,
  DataUpdateResultTableInput,
  DataUpdatePipelineInput,
  DataWorkflowSaveInput,
} from '../../shared/contracts';
import type { WorkflowDiagnostic } from '../../shared/workflow-diagnostics';
import type { WorkflowPlanDiagnostic } from '../../shared/workflow-plan';
import type { WorkflowNodeRunStat } from './data-command-types';
import { DataStoreContext } from './store/data-store-context';
import type { DataPipelineStoreOptions } from './store/data-store-records';
import { CacheRepository } from './store/repositories/cache-repository';
import { RawTableRepository } from './store/repositories/raw-table-repository';
import { GroupRepository } from './store/repositories/group-repository';
import { NormalizerRepository } from './store/repositories/normalizer-repository';
import { OutputCommitJournal } from './store/repositories/output-commit-journal';
import { TableCommitJournal } from './store/repositories/table-commit-journal';
import { RunStatsRepository } from './store/repositories/run-stats-repository';
import { PipelineRunsRepository } from './store/repositories/pipeline-runs-repository';
import { PipelineRepository } from './store/repositories/pipeline-repository';
import { WatermarkRepository } from './store/repositories/watermark-repository';
import { WorkflowRepository } from './store/repositories/workflow-repository';
import { DashboardService } from './store/services/dashboard-service';
import { InputSourceSummaryService } from './store/services/input-source-summary-service';
import { RawTableService, type ReferenceRead } from './store/services/raw-table-service';
import { RawSourceRepository } from './store/repositories/raw-source-repository';
import { RawSourceService } from './store/services/raw-source-service';
import type {
  DataCreateRawSourceInput,
  DataRawSource,
  DataRawSourceCreateResult,
  DataRawSourceRebuildImpact,
  DataRawSourceRefreshResult,
  DataResolveRawSourceRenamesInput,
  DataResolveRawSourceRenamesResult,
  DataRawSourceScan,
  DataRebuildRawSourceInput,
  DataChangeRawSourcePathInput,
  DataUpdateRawSourceConfigInput,
  DataScanRawSourceInput,
} from '../../shared/contracts';
import { NormalizerService } from './store/services/normalizer-service';
import { OutputCommitCoordinator } from './store/services/output-commit-coordinator';
import {
  TableExportService,
  type PreparedTableExport,
} from './store/services/table-export-service';
import { PipelineService, type PipelineRunOptions } from './store/services/pipeline-service';
import { WorkflowBindingResolver } from './store/services/workflow-binding-resolver';
import { WorkflowCompiler } from './store/services/workflow-compiler';
import { WorkflowExecutor } from './store/services/workflow-executor';
import { WorkflowNodePreviewService } from './store/services/workflow-node-preview-service';
import { WorkflowValidator } from './store/services/workflow-validator';
import type { DataRawTableCsvExport } from './store/data-store-records';

export class DataPipelineStore {
  private readonly ctx: DataStoreContext;
  private readonly pipelines: PipelineRepository;
  private readonly rawTableRepo: RawTableRepository;
  private readonly groups: GroupRepository;
  private readonly normalizers: NormalizerRepository;
  private readonly summarizer: InputSourceSummaryService;
  private readonly normalizerService: NormalizerService;
  private readonly rawTables: RawTableService;
  readonly rawSources: RawSourceService;
  private readonly pipelineService: PipelineService;
  private readonly validator: WorkflowValidator;
  private readonly commitCoordinator: OutputCommitCoordinator;
  private readonly nodePreview: WorkflowNodePreviewService;
  private readonly tableExport: TableExportService;
  private readonly dashboardService: DashboardService;

  constructor(
    public readonly dbPath: string,
    options: DataPipelineStoreOptions = {}
  ) {
    this.ctx = new DataStoreContext(dbPath, options);

    const pipelines = new PipelineRepository(this.ctx);
    const rawTableRepo = new RawTableRepository(this.ctx);
    const groups = new GroupRepository(this.ctx);
    const normalizers = new NormalizerRepository(this.ctx);
    const workflows = new WorkflowRepository(this.ctx);
    const runStats = new RunStatsRepository(this.ctx);
    const pipelineRuns = new PipelineRunsRepository(this.ctx);
    const caches = new CacheRepository(this.ctx);
    const watermarks = new WatermarkRepository(this.ctx);
    const journal = new OutputCommitJournal(this.ctx);
    const tableCommits = new TableCommitJournal(this.ctx);

    const summarizer = new InputSourceSummaryService(this.ctx);
    const normalizerService = new NormalizerService(this.ctx, normalizers, summarizer);
    const rawSourceRepo = new RawSourceRepository(this.ctx);
    const rawTables = new RawTableService(
      this.ctx,
      rawTableRepo,
      normalizerService,
      tableCommits,
      rawSourceRepo
    );
    const binding = new WorkflowBindingResolver(rawTableRepo);
    const compiler = new WorkflowCompiler(this.ctx, rawTableRepo, caches);
    const validator = new WorkflowValidator(this.ctx, pipelines, compiler, binding);
    const executor = new WorkflowExecutor(
      this.ctx,
      pipelines,
      rawTableRepo,
      caches,
      watermarks,
      workflows,
      validator,
      compiler,
      binding
    );
    const nodePreview = new WorkflowNodePreviewService(
      this.ctx,
      pipelines,
      rawTableRepo,
      caches,
      compiler,
      workflows,
      journal
    );
    const commitCoordinator = new OutputCommitCoordinator(
      this.ctx,
      pipelines,
      rawTableRepo,
      runStats,
      watermarks,
      journal,
      binding
    );
    const pipelineService = new PipelineService(
      this.ctx,
      pipelines,
      rawTableRepo,
      workflows,
      caches,
      runStats,
      pipelineRuns,
      executor,
      validator,
      commitCoordinator,
      binding,
      rawTables
    );
    const tableExport = new TableExportService(this.ctx, rawTableRepo);

    this.ctx.registerPostReadyHook(() => commitCoordinator.recoverPendingOutputCommits());
    this.ctx.registerPostReadyHook(() => rawTables.recoverPendingTableCommits());

    this.pipelines = pipelines;
    this.rawTableRepo = rawTableRepo;
    this.groups = groups;
    this.normalizers = normalizers;
    this.summarizer = summarizer;
    this.normalizerService = normalizerService;
    this.rawTables = rawTables;
    this.rawSources = new RawSourceService(this.ctx, rawSourceRepo, rawTableRepo, rawTables);
    this.pipelineService = pipelineService;
    this.validator = validator;
    this.commitCoordinator = commitCoordinator;
    this.nodePreview = nodePreview;
    this.tableExport = tableExport;
    this.dashboardService = new DashboardService(this.ctx);
  }

  close(): void {
    this.ctx.close();
  }

  // ---- raw-table sources (1:N) ----
  listRawSources(): Promise<DataRawSource[]> {
    return this.rawSources.listSources();
  }
  getRawSource(id: string): Promise<DataRawSource | null> {
    return this.rawSources.getSource(id);
  }
  scanRawSource(input: DataScanRawSourceInput): Promise<DataRawSourceScan> {
    return this.rawSources.scanSource(input);
  }
  createRawSource(input: DataCreateRawSourceInput): Promise<DataRawSourceCreateResult> {
    return this.rawSources.createSource(input);
  }
  setRawSourceAutoInclude(id: string, autoInclude: boolean): Promise<DataRawSource> {
    return this.rawSources.setAutoInclude(id, autoInclude);
  }
  refreshRawSource(id: string): Promise<DataRawSourceRefreshResult> {
    return this.rawSources.refreshSource(id);
  }
  changeRawSourcePath(input: DataChangeRawSourcePathInput): Promise<DataRawSourceRefreshResult> {
    return this.rawSources.changeSourcePath(input);
  }
  updateRawSourceConfig(
    input: DataUpdateRawSourceConfigInput
  ): Promise<DataRawSourceRefreshResult> {
    return this.rawSources.updateSourceConfig(input);
  }
  resolveRawSourceRenames(
    input: DataResolveRawSourceRenamesInput
  ): Promise<DataResolveRawSourceRenamesResult> {
    return this.rawSources.resolveRenames(input);
  }
  getRawSourceRebuildImpact(id: string): Promise<DataRawSourceRebuildImpact> {
    return this.rawSources.getRebuildImpact(id);
  }
  rebuildRawSource(input: DataRebuildRawSourceInput): Promise<DataRawSourceCreateResult> {
    return this.rawSources.rebuildSource(input);
  }
  deleteRawSource(id: string): Promise<boolean> {
    return this.rawSources.deleteSource(id);
  }

  // ---- rawTables / input & output tables ----
  importRawTable(input: DataImportRawTableInput): Promise<DataRawTable> {
    return this.rawTables.importRawTable(input);
  }
  updateRawTable(input: DataUpdateRawTableInput): Promise<DataRawTable> {
    return this.rawTables.updateRawTable(input);
  }
  deleteRawTable(id: string, expected?: DataDeleteTarget): Promise<boolean> {
    return this.rawTables.deleteRawTable(id, { expected });
  }
  // Readers use the same connection as table swaps. Hold the lock through
  // the last row, including streaming, so no reader sees an uncommitted swap.
  previewRawTable(input: DataPreviewRawTableInput): Promise<DataRawTablePreview> {
    return this.ctx.runExclusive(() => this.rawTables.previewRawTable(input), 'previewRawTable');
  }
  previewRawTableSource(input: DataPreviewRawTableSourceInput): Promise<DataRawTablePreview> {
    return this.rawTables.previewRawTableSource(input);
  }
  exportRawTableCsv(input: {
    tableKind: 'raw' | 'result';
    id: string;
    maxRows?: number;
  }): Promise<DataRawTableCsvExport> {
    return this.ctx.runExclusive(
      () => this.rawTables.exportRawTableCsv(input),
      'exportRawTableCsv'
    );
  }
  /** Builds an export file payload (csv/xlsx) — the IPC layer owns dialogs + writes. */
  getExportFileName(input: DataExportTableInput) {
    return this.ctx.runExclusive(() => this.tableExport.fileName(input), 'getExportFileName');
  }
  exportTableToFile(input: DataExportTableInput, destination: string) {
    return this.ctx.runExclusive(
      () => this.tableExport.exportToFile(input, destination),
      'exportTableToFile'
    );
  }
  buildTableExport(input: DataExportTableInput): Promise<PreparedTableExport> {
    return this.ctx.runExclusive(
      () => this.tableExport.buildTableExport(input),
      'buildTableExport'
    );
  }
  summarizeRawTableSource(
    input: DataSummarizeRawTableSourceInput
  ): Promise<DataRawTableSourceSummary> {
    return this.summarizer.summarizeRawTableSource(input);
  }
  createResultTable(input: DataCreateResultTableInput = {}): Promise<DataResultTable> {
    return this.rawTableRepo.createResultTable(input);
  }
  updateResultTable(input: DataUpdateResultTableInput): Promise<DataResultTable> {
    // Rebind commits fire onTableCommitted — data-change listeners get the
    // accurate post-commit signal, including re-copies of an existing source.
    return this.rawTables.updateResultTable(input);
  }
  setOutputCommitListener(listener: (outputResultTableIds: string[]) => void): void {
    this.commitCoordinator.onOutputsCommitted = listener;
  }
  /** Fired after any staged table commit: 'reimport' = raw table, 'rebind_output' = result table. */
  setTableCommitListener(
    listener: (tableId: string, operation: 'reimport' | 'rebind_output') => void
  ): void {
    this.rawTables.onTableCommitted = listener;
  }
  findRawTableByAutomationSyncKey(syncKey: string): Promise<DataRawTable | null> {
    return this.rawTableRepo.findRawTableByAutomationSyncKey(syncKey);
  }
  async getRawTableRecord(id: string): Promise<DataRawTable | null> {
    const table = await this.rawTableRepo.getRawTableRecord(id);
    if (table) await this.markLocalTables([table]);
    return table;
  }
  findRawTableRecordByName(name: string): Promise<DataRawTable | null> {
    return this.rawTableRepo.findRawTableRecordByName(name);
  }
  async getResultTableRecord(id: string): Promise<DataResultTable | null> {
    const table = await this.rawTableRepo.getResultTableRecord(id);
    if (table) await this.markLocalTables([table]);
    return table;
  }
  findResultTableByPhysicalName(tableName: string): Promise<DataResultTable | null> {
    return this.rawTableRepo.findResultTableByPhysicalName(tableName);
  }
  describeBoundTable(tableKind: 'raw' | 'result', id: string) {
    return this.ctx.runExclusive(
      () => this.rawTables.describeBoundTable(tableKind, id),
      'describeBoundTable'
    );
  }
  previewBoundTable(tableKind: 'raw' | 'result', id: string, limit = 100, offset = 0) {
    return this.ctx.runExclusive(
      () => this.rawTables.previewBoundTable(tableKind, id, limit, offset),
      'previewBoundTable'
    );
  }
  iterateBoundTableRows(
    tableKind: 'raw' | 'result',
    id: string,
    writeRow: (row: (string | null)[]) => Promise<void>
  ) {
    return this.ctx.runExclusive(
      () => this.rawTables.iterateBoundTableRows(tableKind, id, writeRow),
      'iterateBoundTableRows'
    );
  }
  readReferencedTable(kind: 'raw' | 'result', id: string, request: ReferenceRead) {
    return this.ctx.runExclusive(
      () => this.rawTables.readReferencedTable(kind, id, request),
      'readReferencedTable'
    );
  }

  // ---- normalizer artifacts ----
  saveRawTableNormalizerDraft(
    input: DataSaveRawTableNormalizerDraftInput
  ): Promise<DataRawTableNormalizerVersionSaveResult> {
    return this.normalizerService.saveRawTableNormalizerDraft(input);
  }
  saveRawTableNormalizerFixDraft(
    input: Parameters<NormalizerService['saveRawTableNormalizerFixDraft']>[0]
  ): ReturnType<NormalizerService['saveRawTableNormalizerFixDraft']> {
    return this.normalizerService.saveRawTableNormalizerFixDraft(input);
  }
  publishRawTableNormalizerArtifactVersion(
    versionId: string
  ): Promise<DataRawTableNormalizerVersionSaveResult> {
    return this.normalizerService.publishRawTableNormalizerArtifactVersion(versionId);
  }
  listRawTableNormalizerArtifacts(): Promise<DataRawTableNormalizerUsage[]> {
    return this.normalizerService.listRawTableNormalizerArtifacts();
  }
  deleteRawTableNormalizerArtifact(artifactId: string): Promise<{ success: boolean }> {
    return this.normalizerService.deleteRawTableNormalizerArtifact(artifactId);
  }
  deleteRawTableNormalizerArtifactVersion(versionId: string): Promise<{ success: boolean }> {
    return this.normalizerService.deleteRawTableNormalizerArtifactVersion(versionId);
  }
  previewRawTableNormalizerVersion(
    input: DataPreviewRawTableNormalizerVersionInput
  ): Promise<DataRawTablePreview> {
    return this.normalizerService.previewRawTableNormalizerVersion(input);
  }
  previewRawTableNormalizerFiles(
    input: Parameters<NormalizerService['previewRawTableNormalizerFiles']>[0]
  ): Promise<DataRawTablePreview> {
    return this.normalizerService.previewRawTableNormalizerFiles(input);
  }
  getRawTableNormalizerArtifact(id: string): Promise<DataRawTableNormalizerArtifact | null> {
    return this.normalizers.getRawTableNormalizerArtifact(id);
  }
  listRawTableNormalizerArtifactVersions(
    artifactId: string
  ): Promise<DataRawTableNormalizerArtifactVersion[]> {
    return this.normalizerService.listRawTableNormalizerArtifactVersions(artifactId);
  }
  getRawTableNormalizerArtifactVersion(
    id: string
  ): Promise<DataRawTableNormalizerArtifactVersion | null> {
    return this.normalizers.getRawTableNormalizerArtifactVersion(id);
  }

  // ---- pipelines ----
  createPipeline(input: DataCreatePipelineInput): Promise<DataPipeline> {
    return this.pipelineService.createPipeline(input);
  }
  updatePipeline(input: DataUpdatePipelineInput): Promise<DataPipeline> {
    return this.pipelineService.updatePipeline(input);
  }
  getPipeline(id: string): Promise<DataPipeline | null> {
    return this.pipelines.getPipeline(id);
  }
  getPipelineRecord(id: string): Promise<DataPipeline | null> {
    return this.pipelineService.getPipelineRecord(id);
  }
  deletePipeline(id: string, expected?: DataDeleteTarget): Promise<boolean> {
    return this.pipelineService.deletePipeline(id, expected);
  }
  deletePipelineMetadataOnly(id: string): Promise<boolean> {
    return this.pipelineService.deletePipelineMetadataOnly(id);
  }
  runPipeline(id: string, input: PipelineRunOptions = {}): Promise<DataPipeline> {
    return this.pipelineService.runPipeline(id, input);
  }
  runPipelineWithDiagnostics(
    id: string,
    input: DataRunPipelineInput = {}
  ): Promise<{
    pipeline: DataPipeline;
    diagnostics: WorkflowDiagnostic[];
    nodeStats?: WorkflowNodeRunStat[];
    failure?: { message: string };
  }> {
    return this.pipelineService.runPipelineWithDiagnostics(id, input);
  }
  validatePipelineWorkflow(
    id: string,
    input: PipelineRunOptions
  ): Promise<{
    pipeline: DataPipeline;
    diagnostics: WorkflowDiagnostic[];
    nodeStats?: WorkflowNodeRunStat[];
    watermarkUpdates?: WatermarkUpdate[];
    stagedSinks?: Array<{ nodeId: string; stagingTable: string }>;
  }> {
    return this.pipelineService.validatePipelineWorkflow(id, input);
  }
  validateWorkflowPlanForPipeline(
    id: string,
    input: DataWorkflowSaveInput
  ): Promise<WorkflowPlanDiagnostic[]> {
    return this.validator.validateWorkflowPlanForPipeline(id, input);
  }
  commitValidatedPipelineOutput(
    id: string,
    temporaryPipeline: DataPipeline,
    workflow: DataWorkflowSaveInput,
    watermarkUpdates?: WatermarkUpdate[],
    nodeStats?: WorkflowNodeRunStat[],
    stagedSinks?: Array<{ nodeId: string; stagingTable: string }>,
    runId?: string,
    reportCommitted?: (tableIds: readonly string[]) => void
  ): Promise<DataPipeline> {
    return this.commitCoordinator.commitValidatedPipelineOutput(
      id,
      temporaryPipeline,
      workflow,
      watermarkUpdates,
      nodeStats,
      stagedSinks,
      runId,
      reportCommitted
    );
  }
  discardTemporaryPipelineOutput(pipeline: DataPipeline): Promise<void> {
    return this.pipelineService.discardTemporaryPipelineOutput(pipeline);
  }
  cleanupTemporaryPipelineResources(pipelineId: string): Promise<void> {
    return this.pipelineService.cleanupTemporaryPipelineResources(pipelineId);
  }
  getPipelineWorkflow(id: string): Promise<DataPipelineWorkflow> {
    return this.pipelineService.getPipelineWorkflow(id);
  }
  savePipelineWorkflow(id: string, input: DataWorkflowSaveInput): Promise<DataPipelineWorkflow> {
    return this.pipelineService.savePipelineWorkflow(id, input);
  }
  getPipelineNodeStats(pipelineId: string): Promise<WorkflowNodeRunStat[]> {
    return this.pipelineService.getPipelineNodeStats(pipelineId);
  }
  listPipelineRuns(pipelineId: string, limit?: number): Promise<DataPipelineRun[]> {
    return this.pipelineService.listPipelineRuns(pipelineId, limit);
  }
  getPipelineRunNodeStats(pipelineId: string, runId: string): Promise<WorkflowNodeRunStat[]> {
    return this.pipelineService.getPipelineRunNodeStats(pipelineId, runId);
  }

  // ---- workflow node previews ----
  previewWorkflowNode(input: DataPreviewWorkflowNodeInput): Promise<DataRawTablePreview> {
    return this.nodePreview.previewWorkflowNode(input);
  }
  getWorkflowNodeColumns(input: DataPreviewWorkflowNodeInput): Promise<string[]> {
    return this.nodePreview.getWorkflowNodeColumns(input);
  }
  getWorkflowNodeColumnTypes(input: DataPreviewWorkflowNodeInput): Promise<DataColumnTypeInfo[]> {
    return this.nodePreview.getWorkflowNodeColumnTypes(input);
  }
  getWorkflowNodeColumnValues(
    input: DataPreviewWorkflowNodeInput & { column: string }
  ): Promise<string[]> {
    return this.nodePreview.getWorkflowNodeColumnValues(input);
  }
  getWorkflowNodeRowCount(input: DataPreviewWorkflowNodeInput): Promise<number> {
    return this.nodePreview.getWorkflowNodeRowCount(input);
  }

  // ---- misc ----
  getTableColumnSnapshot(tableName: string): Promise<DataColumnTypeInfo[]> {
    return this.ctx.runExclusive(
      () => this.ctx.getTableColumnSnapshot(tableName),
      'getTableColumnSnapshot'
    );
  }
  // Drain data writes without opening a physical database or querying any of its tables.
  withMigrationLock<T>(work: () => Promise<T>): Promise<T> {
    return this.ctx.runExclusive(work, 'libraryMigration');
  }
  initializeMetadata(): Promise<void> {
    return this.ctx.ensureMetadataReady();
  }
  listDeleteTargets(scope: DataDeleteScope) {
    return this.dashboardService.listDeleteTargets(scope);
  }
  async getDashboard(query: DataDashboardQuery = {}): Promise<DataDashboard> {
    const dashboard = await this.dashboardService.getDashboard(query);
    await this.markLocalTables([...dashboard.rawTables, ...dashboard.resultTables]);
    return dashboard;
  }

  private async markLocalTables(tables: (DataRawTable | DataResultTable)[]) {
    if (!tables.length || !isImportedLibrary()) return;
    const names = await this.ctx.getLocalTableNames();
    for (const table of tables) table.materialized = names.has(table.tableName);
  }

  // ---- groups ----
  async listGroups(scope: DataGroupScope): Promise<DataGroup[]> {
    await this.ctx.ensureMetadataReady();
    return this.groups.listGroups(scope);
  }
  async createGroup(input: DataCreateGroupInput): Promise<DataGroup> {
    await this.ctx.ensureMetadataReady();
    return this.groups.createGroup(input.scope, input.name);
  }
  async renameGroup(input: DataRenameGroupInput): Promise<void> {
    await this.ctx.ensureMetadataReady();
    return this.groups.renameGroup(input.id, input.name);
  }
  async deleteGroup(id: string): Promise<void> {
    await this.ctx.ensureMetadataReady();
    return this.groups.deleteGroup(id);
  }
  async assignGroup(input: DataAssignGroupInput): Promise<void> {
    await this.ctx.ensureMetadataReady();
    return this.groups.assignToGroup(input.scope, input.ids, input.groupId);
  }
}

export function createDataPipelineStore(
  dbPath: string,
  options?: DataPipelineStoreOptions
): DataPipelineStore {
  return new DataPipelineStore(dbPath, options);
}

export type { DataRawTableCsvExport };
