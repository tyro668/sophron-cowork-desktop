import { useWorkspaceCopy } from './use-workspace-copy';
import { SlidersHorizontal } from 'lucide-react';
import { FieldPreview } from './field-preview';
import {
  getDefaultExcelRawTableConfig,
  getDefaultRawTableConfig,
} from './raw-table-normalizer-utils';
/**
 * Raw-table source wizard (1:N): 1 choose source → 2 build mode → 3 select & configure → 4 done.
 * Single-file imports sample fields; the done step opens the created table’s Data tab.
 * In rebuild mode (changing a source's build mode) the final step asks for an explicit
 * confirmation before the existing tables are deleted and recreated.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  CloudDownload,
  FileSpreadsheet,
  Folder,
  FolderSearch,
  Layers,
  Loader2,
  Table2,
} from 'lucide-react';
import {
  RAW_FOLDER_SORT_VALUES,
  type DataCreateRawSourceInput,
  type DataRawTableColumnTypeOverride,
  type DataRawFolderSortBy,
  type DataRawSheetSelector,
  type DataRawSource,
  type DataRawSourceBuildMode,
  type DataRawSourceCreateResult,
  type DataRawSourceRebuildImpact,
  type DataRawSourceScan,
} from '../../../shared/contracts';
import { dataClient } from '../../features/data/api/data-client';
import { formatDataErrorMessage } from '../../features/data/model/errors';
import { GlassSelect } from '../GlassSelect';
import {
  pillFooterClass,
  pillGhostClass,
  pillPrimaryClass,
  pillSecondaryClass,
} from '../ui/pill-styles';
import { RebuildConfirmDialog } from './raw-source-rebuild-dialog';
import {
  cellInputClass,
  ConfigTabBar,
  ConfigTitleBar,
  type FileRange,
  formatScanTime,
  groupClass,
  hasSameColumns,
  SourceCard,
  SourceGroup,
  SourceSummary,
  stemOf,
  type Step,
  titleCellClass,
  Toggle,
  type Tr,
} from './raw-source-wizard/shared';
import { SheetConfigurator } from './raw-source-wizard/SheetConfigurator';
import {
  FolderMergeTable,
  FolderPerFileTable,
  ImportOptionsPanel,
  SheetStrategyRow,
} from './raw-source-wizard/FolderAndOptionsPanels';

export { formatScanTime, groupClass, stemOf, titleCellClass, Toggle };

export interface RawSourceWizardProps {
  onBack: () => void;
  onOpenCloud: () => void;
  onCreated?: (result: DataRawSourceCreateResult) => void;
  /** Rebuild an existing source with a new build mode (tables are deleted after confirmation). */
  rebuild?: { source: DataRawSource; buildMode: DataRawSourceBuildMode };
  /**
   * Inline mode for changing the build mode from an edit page: no title bar, tabs or source
   * group — the host page keeps its own header and drives 保存 / 取消 through `onControls`.
   * `rebuild.buildMode` may change while mounted (the host's mode select).
   */
  embedded?: boolean;
  onControls?: (controls: RawSourceWizardControls) => void;
}

export interface RawSourceWizardControls {
  canSave: boolean;
  saving: boolean;
  save: () => void;
}

export function RawSourceWizard({
  onBack,
  onOpenCloud,
  onCreated,
  rebuild,
  embedded = false,
  onControls,
}: RawSourceWizardProps) {
  const { t } = useTranslation();
  const copy = useWorkspaceCopy();
  const tr: Tr = useCallback(
    (key: string, options?: Record<string, unknown>) =>
      String(t(`data.rawSources.${key}`, options ?? {})),
    [t]
  );
  const [step, setStep] = useState<Step>(rebuild ? 3 : 1);
  const [path, setPath] = useState(rebuild?.source.sourcePath ?? '');
  const [pathInput, setPathInput] = useState('');
  const [scan, setScan] = useState<DataRawSourceScan | null>(null);
  const [scannedAt, setScannedAt] = useState<number | null>(null);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<DataRawSourceBuildMode | null>(rebuild?.buildMode ?? null);
  const [columnTypes, setColumnTypes] = useState<DataRawTableColumnTypeOverride[]>();
  const [singleSheet, setSingleSheet] = useState<string | null>(null);
  const [checked, setChecked] = useState<string[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [headerRows, setHeaderRows] = useState<Record<string, number | undefined>>({});
  const [mergeSheets, setMergeSheets] = useState(rebuild?.buildMode === 'excel_merge_sheets');
  const [autoInclude, setAutoInclude] = useState(true);
  const [mergedName, setMergedName] = useState('');
  const [selectorBy, setSelectorBy] = useState<'name' | 'index'>('index');
  const [selectorName, setSelectorName] = useState('');
  const [selectorIndex, setSelectorIndex] = useState(1);
  const [fileRange, setFileRange] = useState<FileRange>('excel_csv');
  const [recursive, setRecursive] = useState(rebuild?.source.config.recursive !== false);
  const [sortBy, setSortBy] = useState<DataRawFolderSortBy>(() => {
    const initial = rebuild?.source.config.sortBy;
    return initial && (RAW_FOLDER_SORT_VALUES as readonly string[]).includes(initial)
      ? initial
      : 'locale';
  });
  const [schemaStrategy, setSchemaStrategy] = useState(
    rebuild?.source.config.schemaStrategy ?? 'align_by_name'
  );
  const [sheetAll, setSheetAll] = useState(rebuild?.source.config.sheetStrategy === 'all');
  const [fieldAllText, setFieldAllText] = useState(
    rebuild?.source.config.fieldStrategy === 'all_text'
  );
  const [systemFields, setSystemFields] = useState(
    rebuild?.source.config.systemFields ?? 'source_file'
  );
  const [folderHeaderMode, setFolderHeaderMode] = useState<'auto' | 'manual'>(
    rebuild?.source.config.headerMode === 'manual' ? 'manual' : 'auto'
  );
  const [folderHeaderRow, setFolderHeaderRow] = useState(rebuild?.source.config.headerRow ?? 1);
  const [password, setPassword] = useState('');
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [unchecked, setUnchecked] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [impact, setImpact] = useState<DataRawSourceRebuildImpact | null>(null);

  const selector: DataRawSheetSelector | undefined = useMemo(() => {
    if (selectorBy === 'name') {
      return selectorName.trim() ? { by: 'name', name: selectorName.trim() } : undefined;
    }
    return { by: 'index', index: Math.max(1, selectorIndex) };
  }, [selectorBy, selectorIndex, selectorName]);

  const latestScan = useRef(0);
  const runScan = useCallback(
    async (target: string, opts?: { keepStep?: boolean }) => {
      const scanId = ++latestScan.current;
      setScanning(true);
      setError(null);
      try {
        const next = await dataClient.scanRawSource({
          sourcePath: target,
          sheetSelector: selector,
          fileSheetOverrides: overrides,
          recursive,
          fileRange,
        });
        if (scanId !== latestScan.current) return;
        setScan(next);
        setScannedAt(Date.now());
        setPath(next.sourcePath);
        if (!opts?.keepStep) {
          const dataSheets = next.sheets.filter((sheet) => !sheet.empty);
          setSingleSheet(dataSheets[0]?.name ?? next.sheets[0]?.name ?? null);
          setChecked(dataSheets.map((sheet) => sheet.name));
          setMergedName(`${stemOf(next.name)}${t('data.rawSources.mergedNameSuffix')}`);
          setNames({});
          setColumnTypes(undefined);
          setHeaderRows({});
          setMergeSheets(false);
          setUnchecked([]);
          if (next.kind === 'csv') {
            setMode('single');
            setStep(3);
          } else if (next.kind === 'excel' && next.sheets.length <= 1) {
            setMode('excel_single');
            setStep(3);
          } else {
            setMode(
              next.kind === 'excel'
                ? dataSheets.length <= 1
                  ? 'excel_single'
                  : 'excel_per_sheet'
                : 'folder_merge'
            );
            setStep(2);
          }
        }
      } catch (err) {
        if (scanId === latestScan.current) setError(formatDataErrorMessage(err, t));
      } finally {
        if (scanId === latestScan.current) setScanning(false);
      }
    },
    [fileRange, overrides, recursive, selector, t]
  );

  // Rebuild: start from the existing source's settings and scan it once.
  const rebuildScanned = useRef(false);
  useEffect(() => {
    if (!rebuild || rebuildScanned.current) return;
    rebuildScanned.current = true;
    const s = rebuild.source.config.sheetSelector;
    if (s?.by === 'name') {
      setSelectorBy('name');
      setSelectorName(s.name);
    } else if (s?.by === 'index') {
      setSelectorIndex(s.index);
    }
    if (rebuild.source.config.fileRange) setFileRange(rebuild.source.config.fileRange);
    void runScan(rebuild.source.sourcePath, { keepStep: true });
  }, [rebuild, runScan]);

  // Embedded: the host's mode select changes the target mode in place.
  const targetMode = rebuild?.buildMode;
  useEffect(() => {
    if (!targetMode) return;
    setMode(targetMode);
    setMergeSheets(targetMode === 'excel_merge_sheets');
  }, [targetMode]);

  useEffect(() => {
    if (!rebuild || !scan || scan.kind !== 'folder') return;
    setMergedName(
      (current) => current || `${stemOf(scan.name)}${t('data.rawSources.mergedNameSuffix')}`
    );
  }, [rebuild, scan, t]);

  useEffect(() => {
    if (!rebuild || !scan || scan.kind !== 'excel') return;
    setChecked((current) =>
      current.length ? current : scan.sheets.filter((s) => !s.empty).map((s) => s.name)
    );
    setSingleSheet((current) => current ?? scan.sheets.find((s) => !s.empty)?.name ?? null);
    setMergedName(
      (current) => current || `${stemOf(scan.name)}${t('data.rawSources.mergedNameSuffix')}`
    );
  }, [rebuild, scan, t]);

  // Folder: re-scan when the sheet strategy, overrides or file range change.
  const folderKey = JSON.stringify([selector, overrides, fileRange, recursive]);
  const lastFolderKey = useRef(folderKey);
  useEffect(() => {
    if (!scan || scan.kind !== 'folder' || lastFolderKey.current === folderKey) return;
    lastFolderKey.current = folderKey;
    // Invalidate in-flight responses as soon as the options change, before debounce.
    latestScan.current++;
    const timer = window.setTimeout(() => void runScan(scan.sourcePath, { keepStep: true }), 300);
    return () => window.clearTimeout(timer);
  }, [folderKey, runScan, scan]);

  const pick = async (kind: 'excel' | 'folder') => {
    const picked = await dataClient.pickRawTableSourcePath(kind);
    if (picked) void runScan(picked);
  };

  const sourceName = scan?.name ?? rebuild?.source.name ?? '';
  const fileStem = stemOf(sourceName);
  const sheetByName = useMemo(
    () => new Map((scan?.sheets ?? []).map((sheet) => [sheet.name, sheet])),
    [scan]
  );
  const checkedSheets = checked.filter(
    (name) => sheetByName.has(name) && !sheetByName.get(name)?.missingFormulaResults
  );
  const mergeable =
    checkedSheets.length > 1 &&
    checkedSheets.every((name) =>
      hasSameColumns(sheetByName.get(name)!.columns, sheetByName.get(checkedSheets[0])!.columns)
    );
  const effectiveMode: DataRawSourceBuildMode | null =
    mode === 'excel_per_sheet' || mode === 'excel_merge_sheets'
      ? mergeSheets && mergeable
        ? 'excel_merge_sheets'
        : 'excel_per_sheet'
      : mode;

  const files = useMemo(() => scan?.files ?? [], [scan]);
  const perFileFiles = files.filter(
    (file) =>
      (file.status === 'ready' ||
        file.status === 'type_conflict' ||
        (file.status === 'missing_sheet' && overrides[file.relativePath])) &&
      !unchecked.includes(file.relativePath)
  );
  const willCreate =
    effectiveMode === 'excel_per_sheet'
      ? checkedSheets.length
      : effectiveMode === 'folder_per_file'
        ? perFileFiles.length
        : 1;

  const buildInput = (): DataCreateRawSourceInput | null => {
    if (!effectiveMode || !path) return null;
    const base = {
      sourcePath: path,
      buildMode: effectiveMode,
      autoInclude,
      ...(columnTypes &&
      (effectiveMode === 'single' || (effectiveMode === 'excel_single' && !fieldAllText))
        ? { columnTypeOverrides: columnTypes }
        : {}),
    };
    switch (effectiveMode) {
      case 'single':
        return { ...base, tableName: names.__single?.trim() || fileStem };
      case 'excel_single':
        return singleSheet && !sheetByName.get(singleSheet)?.missingFormulaResults
          ? {
              ...base,
              members: [
                {
                  key: singleSheet,
                  name: names[singleSheet]?.trim() || fileStem,
                  headerRow: headerRows[singleSheet],
                },
              ],
              fieldStrategy: fieldAllText ? 'all_text' : 'auto',
              ...(password ? { password } : {}),
            }
          : null;
      case 'excel_per_sheet':
        return checkedSheets.length
          ? {
              ...base,
              sheets: checkedSheets,
              members: checkedSheets.map((key) => ({
                key,
                name: names[key]?.trim() || `${fileStem} / ${key}`,
                headerRow: headerRows[key],
              })),
              fieldStrategy: fieldAllText ? 'all_text' : 'auto',
              ...(password ? { password } : {}),
            }
          : null;
      case 'excel_merge_sheets':
        return {
          ...base,
          sheets: checkedSheets,
          mergeHeaderRows: Object.fromEntries(
            checkedSheets.flatMap((key) => {
              const row = headerRows[key];
              return typeof row === 'number' ? [[key, row] as const] : [];
            })
          ),
          tableName: mergedName.trim(),
          fieldStrategy: fieldAllText ? 'all_text' : 'auto',
          ...(password ? { password } : {}),
        };
      case 'folder_merge':
        return {
          ...base,
          sheetSelector: selector,
          fileRange,
          tableName: mergedName.trim(),
          excludedFiles: unchecked,
          recursive,
          sortBy,
          schemaStrategy,
          sheetStrategy: sheetAll ? 'all' : 'selector',
          headerMode: folderHeaderMode,
          headerRow: folderHeaderRow,
          fieldStrategy: fieldAllText ? 'all_text' : 'auto',
          systemFields,
          ...(password ? { password } : {}),
        };
      case 'folder_per_file':
        return perFileFiles.length
          ? {
              ...base,
              sheetSelector: selector,
              fileRange,
              fileSheetOverrides: overrides,
              excludedFiles: unchecked,
              members: perFileFiles.map((file) => ({
                key: file.relativePath,
                name:
                  names[file.relativePath]?.trim() || `${fileStem} / ${stemOf(file.relativePath)}`,
                sheetName: overrides[file.relativePath],
              })),
            }
          : null;
      case 'cloud_table':
        return null;
    }
  };

  const create = async (confirmed = false) => {
    const input = buildInput();
    if (!input) return;
    setError(null);
    if (rebuild && !confirmed) {
      try {
        setImpact(await dataClient.getRawSourceRebuildImpact(rebuild.source.id));
      } catch (err) {
        setError(formatDataErrorMessage(err, t));
      }
      return;
    }
    setCreating(true);
    try {
      const created = rebuild
        ? await dataClient.rebuildRawSource({
            ...input,
            sourceId: rebuild.source.id,
            name: rebuild.source.name,
            confirmDeleteExistingTables: true,
          })
        : await dataClient.createRawSource({ ...input, name: sourceName });
      setImpact(null);
      onCreated?.(created);
    } catch (err) {
      setImpact(null);
      setError(formatDataErrorMessage(err, t));
    } finally {
      setCreating(false);
    }
  };

  const stepLabels = [tr('steps.source'), tr('steps.mode'), tr('steps.configure')];
  const createLabel = rebuild
    ? tr('rebuild.confirm')
    : effectiveMode === 'excel_per_sheet' || effectiveMode === 'folder_per_file'
      ? tr('excel.createMany', { count: willCreate })
      : effectiveMode === 'excel_merge_sheets'
        ? tr('excel.createMerged')
        : tr('excel.create');
  const canCreate =
    !!buildInput() &&
    !creating &&
    !scanning &&
    (effectiveMode !== 'folder_merge' || (scan?.merge?.fileCount ?? 0) > 0);

  const sampleConfig =
    scan?.kind === 'csv'
      ? getDefaultRawTableConfig('csv')
      : scan?.kind === 'excel' &&
          effectiveMode === 'excel_single' &&
          singleSheet &&
          !password &&
          !sheetByName.get(singleSheet)?.missingFormulaResults
        ? {
            ...getDefaultExcelRawTableConfig(),
            sheetName: singleSheet,
            sheetNames: scan.sheets.map((sheet) => sheet.name),
            headerMode: headerRows[singleSheet] ? ('manual' as const) : ('auto' as const),
            headerRow: headerRows[singleSheet] ?? 1,
            fieldStrategy: fieldAllText ? ('all_text' as const) : ('auto' as const),
          }
        : null;

  function configBody() {
    if (!scan) return null;
    return (
      <>
        {scan.kind === 'csv' && (
          <section className={groupClass}>
            <div className="ui-group-title">
              <SlidersHorizontal size={18} className="text-accent" />
              {copy.settings}
            </div>
            <div className="ui-form-row">
              <div className="ui-form-label items-center">{tr('excel.tableName')}</div>
              <div className="ui-form-value">
                <input
                  value={names.__single ?? fileStem}
                  onChange={(event) => setNames({ ...names, __single: event.target.value })}
                  className={cellInputClass}
                  data-testid="raw-source-table-name"
                />
              </div>
            </div>
            {sampleConfig?.sourceKind === 'csv' && (
              <dl>
                {[
                  [copy.encoding, sampleConfig.encoding],
                  [copy.separator, sampleConfig.delimiter],
                  [copy.header, sampleConfig.header],
                  [copy.area, sampleConfig.dataRegion],
                ].map(([label, value]) => (
                  <div key={label} className="dw-csv-meta">
                    <dt>{label}</dt>
                    <dd>{value === 'auto' ? copy.detection : value}</dd>
                  </div>
                ))}
              </dl>
            )}
          </section>
        )}
        {scan.sheets.map(
          (sheet) =>
            sheet.missingFormulaResults && (
              <p key={sheet.name} role="alert" className="text-sm text-error">
                {t('dataOperations.formulaCache', {
                  sheet: sheet.name,
                  ...sheet.missingFormulaResults,
                })}
              </p>
            )
        )}
        {scan.kind === 'excel' && (
          <SheetConfigurator
            tr={tr}
            scan={scan}
            multi={effectiveMode !== 'excel_single'}
            singleSheet={singleSheet}
            setSingleSheet={(sheet) => {
              if (sheet !== singleSheet) setColumnTypes(undefined);
              setSingleSheet(sheet);
            }}
            checked={checkedSheets}
            setChecked={setChecked}
            names={names}
            setNames={setNames}
            headerRows={headerRows}
            setHeaderRows={(rows) => {
              setColumnTypes(undefined);
              setHeaderRows(rows);
            }}
            fileStem={fileStem}
            mergeSheets={mergeSheets}
            setMergeSheets={setMergeSheets}
            mergeable={mergeable}
            mergedName={mergedName}
            setMergedName={setMergedName}
            autoInclude={autoInclude}
            setAutoInclude={setAutoInclude}
          />
        )}
        {scan.kind === 'excel' && (
          <ImportOptionsPanel
            tr={tr}
            kind="excel"
            recursive={recursive}
            setRecursive={setRecursive}
            sortBy={sortBy}
            setSortBy={setSortBy}
            schemaStrategy={schemaStrategy}
            setSchemaStrategy={setSchemaStrategy}
            sheetAll={sheetAll}
            setSheetAll={setSheetAll}
            fieldAllText={fieldAllText}
            setFieldAllText={(value) => {
              setColumnTypes(undefined);
              setFieldAllText(value);
            }}
            systemFields={systemFields}
            setSystemFields={setSystemFields}
            folderHeaderMode={folderHeaderMode}
            setFolderHeaderMode={setFolderHeaderMode}
            folderHeaderRow={folderHeaderRow}
            setFolderHeaderRow={setFolderHeaderRow}
            password={password}
            setPassword={(value) => {
              setColumnTypes(undefined);
              setPassword(value);
            }}
          />
        )}
        {scan.kind === 'folder' && (
          <section className={groupClass}>
            <div className="ui-group-title">{tr('config.importGroup')}</div>
            <SheetStrategyRow
              tr={tr}
              files={files}
              by={selectorBy}
              setBy={setSelectorBy}
              name={selectorName}
              setName={setSelectorName}
              index={selectorIndex}
              setIndex={setSelectorIndex}
            />
            <div className="ui-form-row">
              <div className="ui-form-label items-center">{tr('mode.fileType')}</div>
              <div className="ui-form-value !flex-row items-center gap-3">
                <div
                  className={`ui-flush-split flex ${
                    effectiveMode === 'folder_per_file' ? 'w-[220px] flex-none' : 'min-w-0 flex-1'
                  }`}
                >
                  <GlassSelect
                    ariaLabel={tr('mode.fileType')}
                    triggerTestId="raw-source-file-range"
                    value={fileRange}
                    onValueChange={(value) => setFileRange(value as FileRange)}
                    options={(['excel_csv', 'excel', 'csv'] as const).map((value) => ({
                      value,
                      label: tr(`mode.fileRange.${value}`),
                    }))}
                    triggerClassName="w-full justify-between text-text-primary"
                    contentClassName="w-[var(--radix-select-trigger-width)]"
                  />
                </div>
                {effectiveMode === 'folder_per_file' && (
                  <div className="ml-auto flex items-center px-1">
                    <Toggle
                      on={autoInclude}
                      onChange={setAutoInclude}
                      label={tr('mode.autoIncludeFiles')}
                    />
                  </div>
                )}
              </div>
            </div>
            <div className="flex flex-col gap-3 border-t border-border-subtle p-2">
              {effectiveMode === 'folder_merge' ? (
                <>
                  <FolderMergeTable
                    tr={tr}
                    scan={scan}
                    mergedName={mergedName}
                    setMergedName={setMergedName}
                  />
                  <ImportOptionsPanel
                    tr={tr}
                    kind="folder"
                    recursive={recursive}
                    setRecursive={setRecursive}
                    sortBy={sortBy}
                    setSortBy={setSortBy}
                    schemaStrategy={schemaStrategy}
                    setSchemaStrategy={setSchemaStrategy}
                    sheetAll={sheetAll}
                    setSheetAll={setSheetAll}
                    fieldAllText={fieldAllText}
                    setFieldAllText={setFieldAllText}
                    systemFields={systemFields}
                    setSystemFields={setSystemFields}
                    folderHeaderMode={folderHeaderMode}
                    setFolderHeaderMode={setFolderHeaderMode}
                    folderHeaderRow={folderHeaderRow}
                    setFolderHeaderRow={setFolderHeaderRow}
                    password={password}
                    setPassword={setPassword}
                  />
                </>
              ) : (
                <FolderPerFileTable
                  tr={tr}
                  files={files}
                  fileStem={fileStem}
                  names={names}
                  setNames={setNames}
                  overrides={overrides}
                  setOverrides={setOverrides}
                  unchecked={unchecked}
                  setUnchecked={setUnchecked}
                  willCreate={willCreate}
                />
              )}
            </div>
          </section>
        )}
      </>
    );
  }

  const createRef = useRef(create);
  createRef.current = create;
  const save = useCallback(() => void createRef.current(), []);
  useEffect(() => {
    onControls?.({ canSave: canCreate, saving: creating, save });
  }, [canCreate, creating, onControls, save]);

  if (embedded) {
    return (
      <div className="flex min-h-0 flex-col" data-testid="raw-source-mode-editor">
        {error && (
          <div
            className="mb-2 rounded-md bg-error/[0.08] px-3 py-2 text-[12.5px] text-error"
            data-testid="raw-source-error"
          >
            {error}
          </div>
        )}
        {!scan ? (
          <div className="px-3 py-4 text-[12.5px] text-text-muted">{tr('source.scanning')}</div>
        ) : (
          configBody()
        )}
        {rebuild && impact && (
          <RebuildConfirmDialog
            open
            sourceName={rebuild.source.name}
            fromMode={tr(`modes.${rebuild.source.buildMode}`)}
            toMode={tr(`modes.${effectiveMode ?? rebuild.buildMode}`)}
            impact={impact}
            busy={creating}
            onCancel={() => setImpact(null)}
            onConfirm={() => void create(true)}
          />
        )}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="raw-source-wizard">
      {step === 3 && scan ? (
        <ConfigTitleBar
          tr={tr}
          name={sourceName}
          importHeading={
            !rebuild && sampleConfig?.sourceKind === 'excel' ? copy.importBook : undefined
          }
          cancel={sampleConfig && !rebuild ? { label: copy.cancel, action: onBack } : undefined}
          createLabel={createLabel}
          canCreate={canCreate}
          danger={!!rebuild}
          onBack={
            rebuild
              ? onBack
              : () =>
                  setStep(
                    scan.kind === 'csv'
                      ? 1
                      : scan.kind === 'folder' || scan.sheets.length > 1
                        ? 2
                        : 1
                  )
          }
          onCreate={() => void create()}
          onRechooseMode={
            !rebuild && scan.kind !== 'csv' && (scan.kind === 'folder' || scan.sheets.length > 1)
              ? () => setStep(2)
              : undefined
          }
        />
      ) : (
        <div className="flex h-12 flex-shrink-0 items-center justify-between gap-3 border-b border-border-subtle bg-surface px-3">
          <div className="flex min-w-0 items-center gap-2">
            <button type="button" onClick={onBack} className={`${pillGhostClass} h-8 px-3 text-xs`}>
              <ArrowLeft className="h-3.5 w-3.5" />
              {tr('back')}
            </button>
            <span className="truncate text-[13.5px] font-semibold text-text-primary">
              {rebuild ? rebuild.source.name : tr('newTitle')}
            </span>
          </div>
          <div className="flex flex-shrink-0 items-center px-1 text-[12px]">
            {stepLabels.map((label, index) => {
              const n = (index + 1) as Step;
              const state = n < step ? 'done' : n === step ? 'current' : 'todo';
              return (
                <span key={label} className="flex items-center">
                  {index > 0 && (
                    <ChevronRight className="mx-1.5 h-3.5 w-3.5 flex-shrink-0 text-text-muted" />
                  )}
                  <span
                    className={`inline-flex items-center gap-1 whitespace-nowrap ${
                      state === 'current'
                        ? 'font-semibold text-accent'
                        : state === 'done'
                          ? 'text-text-secondary'
                          : 'text-text-muted'
                    }`}
                  >
                    {state === 'done' ? (
                      <Check className="h-3 w-3 text-accent" />
                    ) : (
                      <span className="font-mono text-[11.5px] tabular-nums">{n}</span>
                    )}
                    {label}
                  </span>
                </span>
              );
            })}
          </div>
        </div>
      )}
      {error && step !== 3 && (
        <div
          className="flex min-h-9 flex-shrink-0 items-center border-b border-border-subtle bg-error/[0.08] px-3 py-1.5 text-[12px] text-error"
          data-testid="raw-source-error"
        >
          {error}
        </div>
      )}
      {step === 1 && (
        <div className="flex min-h-0 flex-1 flex-col overflow-auto bg-background">
          <div className="dw-choose mx-auto w-full px-6 pb-16">
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
              <SourceCard
                icon={<FileSpreadsheet className="h-5 w-5" />}
                tone="success"
                title={tr('source.file')}
                meta={tr('source.fileExt').split(/\s+/).join(' · ')}
                onClick={() => void pick('excel')}
                testId="raw-source-pick-file"
              />
              <SourceCard
                icon={<Folder className="h-5 w-5" />}
                tone="warning"
                title={tr('source.folder')}
                meta={tr('source.folderExt')}
                onClick={() => void pick('folder')}
                testId="raw-source-pick-folder"
              />
              <SourceCard
                icon={<CloudDownload className="h-5 w-5" />}
                tone="accent"
                title={tr('source.cloud')}
                meta={tr('source.cloudExt')}
                onClick={onOpenCloud}
                testId="raw-source-pick-cloud"
              />
            </div>
            <div className="mt-4 flex h-11 items-center gap-2 rounded-xl border border-border-subtle bg-surface pl-3.5 pr-1.5 shadow-soft transition-colors focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/15">
              <FolderSearch className="h-4 w-4 shrink-0 text-text-muted" />
              <input
                className="min-w-0 flex-1 bg-transparent font-mono text-[13px] text-text-primary outline-none placeholder:font-sans placeholder:text-text-muted"
                placeholder={tr('source.pathPlaceholder')}
                value={pathInput}
                onChange={(event) => setPathInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && pathInput.trim()) void runScan(pathInput.trim());
                }}
                data-testid="raw-source-path-input"
              />
              <button
                type="button"
                disabled={!pathInput.trim() || scanning}
                onClick={() => {
                  if (pathInput.trim()) void runScan(pathInput.trim());
                }}
                className={`${pillPrimaryClass} h-8 shrink-0 px-3.5 text-[12px]`}
              >
                {scanning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                {scanning ? tr('source.scanning') : tr('source.loadPath')}
              </button>
            </div>
          </div>
        </div>
      )}
      {step === 2 && scan && (
        <div className="flex min-h-0 flex-1 flex-col overflow-auto bg-background">
          <div className="mx-auto w-full max-w-[720px] px-6 pb-12 pt-10">
            <SourceSummary scan={scan} tr={tr} onChange={() => setStep(1)} />
            <h2 className="mb-4 mt-6 text-[16px] font-semibold tracking-tight text-text-primary">
              {scan.kind === 'excel'
                ? tr('mode.excelQuestion', { count: scan.sheets.length })
                : tr('mode.folderQuestion', { count: scan.files.length })}
            </h2>
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              {(scan.kind === 'excel'
                ? [
                    ['excel_single', tr('mode.excelSingle'), tr('mode.excelSingleDesc')],
                    ['excel_per_sheet', tr('mode.excelMulti'), tr('mode.excelMultiDesc')],
                  ]
                : [
                    ['folder_merge', tr('mode.folderMerge'), tr('mode.folderMergeDesc')],
                    ['folder_per_file', tr('mode.folderPerFile'), tr('mode.folderPerFileDesc')],
                  ]
              ).map(([value, title, desc]) => {
                const active =
                  value === 'excel_per_sheet'
                    ? mode === 'excel_per_sheet' || mode === 'excel_merge_sheets'
                    : mode === value;
                return (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setMode(value as DataRawSourceBuildMode)}
                    data-testid={`raw-source-mode-${value}`}
                    className={`flex flex-col gap-2.5 rounded-xl border p-5 text-left transition-all ${
                      active
                        ? 'border-accent bg-accent-muted/35 shadow-soft'
                        : 'border-border-subtle bg-surface shadow-soft hover:-translate-y-0.5 hover:border-accent/50 hover:shadow-card'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`flex h-9 w-9 items-center justify-center rounded-lg ${
                          active
                            ? 'bg-accent text-accent-foreground'
                            : 'bg-surface-muted text-text-secondary'
                        }`}
                      >
                        {value.includes('merge') ? (
                          <Layers className="h-4 w-4 shrink-0" />
                        ) : (
                          <Table2 className="h-4 w-4 shrink-0" />
                        )}
                      </span>
                      {active && (
                        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-accent text-accent-foreground">
                          <Check className="h-3 w-3" />
                        </span>
                      )}
                    </div>
                    <div>
                      <div
                        className={`text-[14px] font-semibold ${
                          active ? 'text-accent' : 'text-text-primary'
                        }`}
                      >
                        {title}
                      </div>
                      <div className="mt-1 text-[12px] leading-5 text-text-muted">{desc}</div>
                    </div>
                  </button>
                );
              })}
            </div>
            {scan.kind === 'excel' && (
              <div className="mt-3.5 text-[12px] text-text-muted">{tr('mode.excelHint')}</div>
            )}
          </div>
        </div>
      )}
      {step === 3 && scan && (
        <div
          className="flex min-h-0 flex-1 flex-col overflow-auto bg-background-secondary p-4"
          data-testid="raw-source-config"
        >
          {error && (
            <div
              className="mb-2 rounded-md bg-error/[0.08] px-3 py-2 text-[12.5px] text-error"
              data-testid="raw-source-error"
            >
              {error}
            </div>
          )}
          <SourceGroup
            tr={tr}
            scan={scan}
            scannedAt={scannedAt}
            onChange={rebuild ? undefined : () => setStep(1)}
          />
          <div className={sampleConfig ? 'dw-import' : 'dw-plans'}>
            {sampleConfig && (
              <FieldPreview
                key={JSON.stringify([scan.sourcePath, singleSheet])}
                overrides={
                  fieldAllText && sampleConfig.sourceKind === 'excel' ? undefined : columnTypes
                }
                onChange={setColumnTypes}
                disabled={fieldAllText && sampleConfig.sourceKind === 'excel'}
                target={{ filePath: scan.sourcePath, config: sampleConfig }}
              />
            )}
            <div className="dw-import-options">{configBody()}</div>
          </div>
        </div>
      )}
      {step === 3 && scan && !sampleConfig && <ConfigTabBar tr={tr} />}
      {step === 2 && (
        <div
          className={`${pillFooterClass} flex-shrink-0 border-t border-border-subtle bg-surface px-6 py-3`}
        >
          {!rebuild && (
            <button type="button" className={pillSecondaryClass} onClick={() => setStep(1)}>
              <ArrowLeft className="h-3.5 w-3.5" />
              {tr('back')}
            </button>
          )}
          <button
            type="button"
            className={pillPrimaryClass}
            disabled={!mode}
            onClick={() => setStep(3)}
            data-testid="raw-source-next"
          >
            {tr('steps.configure')}
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {rebuild && impact && (
        <RebuildConfirmDialog
          open
          sourceName={rebuild.source.name}
          fromMode={tr(`modes.${rebuild.source.buildMode}`)}
          toMode={tr(`modes.${effectiveMode ?? rebuild.buildMode}`)}
          impact={impact}
          busy={creating}
          onCancel={() => setImpact(null)}
          onConfirm={() => void create(true)}
        />
      )}
    </div>
  );
}
