import { SourcePath } from '../source-path';
import { useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  FileSpreadsheet,
  Folder,
  Info,
  Layers,
  RefreshCw,
} from 'lucide-react';
import type { DataRawSourceScan } from '../../../types';
import { Switch } from '../../ui';
import {
  pillAccentClass,
  pillDangerClass,
  pillGhostClass,
  pillPrimaryClass,
  pillSecondaryClass,
} from '../../ui/pill-styles';
import {
  bottomTabBarClass,
  bottomTabListClass,
  bottomTabTriggerClass,
  DataMoreMenu,
  RawTableStatusBadge,
} from '../shared';

export type Step = 1 | 2 | 3;
export type FileRange = 'excel_csv' | 'excel' | 'csv';
export type Tr = (key: string, options?: Record<string, unknown>) => string;

export function stemOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

export function hasSameColumns(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((column, index) => column === b[index]);
}

export const panelClass = 'flex min-h-0 flex-1 flex-col overflow-auto bg-surface';
export const footerClass =
  'flex h-[3.25rem] flex-shrink-0 items-center gap-3 border-t border-border-subtle bg-surface px-4';
export const primaryButton = `${pillPrimaryClass} h-8 px-3.5 text-[13px]`;
export const secondaryButton = `${pillSecondaryClass} h-8 px-3.5 text-[13px]`;

const SOURCE_CARD_ICON_TONES = {
  success: 'bg-success/10 text-success',
  warning: 'bg-warning/10 text-warning',
  accent: 'bg-accent-muted text-accent',
} as const;

export function SourceCard(props: {
  icon: ReactNode;
  tone?: keyof typeof SOURCE_CARD_ICON_TONES;
  title: string;
  meta: string;
  onClick: () => void;
  testId: string;
}) {
  const toneClass = SOURCE_CARD_ICON_TONES[props.tone ?? 'accent'];
  return (
    <button
      type="button"
      onClick={props.onClick}
      data-testid={props.testId}
      className="group flex min-h-[136px] flex-col justify-between rounded-xl border border-border-subtle bg-surface p-5 text-left shadow-soft transition-all hover:-translate-y-0.5 hover:border-accent/60 hover:shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30"
    >
      <div className="flex w-full items-center justify-between">
        <span
          className={`flex h-10 w-10 items-center justify-center rounded-xl transition-transform group-hover:scale-[1.03] ${toneClass}`}
        >
          {props.icon}
        </span>
        <span className="flex h-6 w-6 items-center justify-center rounded-md text-text-muted transition-colors group-hover:bg-accent-muted group-hover:text-accent">
          <ChevronRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
        </span>
      </div>
      <div className="mt-5 min-w-0">
        <div className="truncate text-[14px] font-semibold tracking-tight text-text-primary">
          {props.title}
        </div>
        <div className="mt-1 truncate text-[12px] text-text-muted">{props.meta}</div>
      </div>
    </button>
  );
}

/** Config page (design raw_sheetcfg_v1): full-width groups in an 8px-padded content area. */
export const groupClass = 'ui-group ui-form-flush !mx-0 !mb-2 !mt-0 bg-surface';
/** Borderless control filling its table / form cell; focus draws an inner outline. */
const cellBaseClass =
  'h-full min-h-[35px] border-0 bg-transparent px-2.5 text-[12.5px] text-text-primary outline-none focus:shadow-[inset_0_0_0_1.5px_var(--color-accent)] disabled:text-text-muted';
export const cellInputClass = `${cellBaseClass} w-full`;
export const titleCellClass = `${pillSecondaryClass} h-8 px-3.5 text-xs`;

export function ConfigTitleBar(props: {
  tr: Tr;
  importHeading?: string;
  cancel?: { label: string; action: () => void };
  name: string;
  createLabel: string;
  canCreate: boolean;
  danger: boolean;
  onBack: () => void;
  onCreate: () => void;
  onRechooseMode?: () => void;
}) {
  const { tr } = props;
  return (
    <div className="flex h-12 flex-shrink-0 items-center justify-between gap-3 border-b border-border-subtle bg-surface px-3">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <button
          type="button"
          onClick={props.onBack}
          className={`${pillGhostClass} h-8 px-3 text-xs`}
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span className={props.importHeading ? 'sr-only' : undefined}>{tr('back')}</span>
        </button>
        <div className="flex min-w-0 items-center gap-2">
          {!props.importHeading && (
            <RawTableStatusBadge label={tr('config.pending')} tone="warning" />
          )}
          <span
            className="truncate text-[14px] font-semibold text-text-primary"
            title={props.name}
            data-testid="raw-source-config-name"
          >
            {props.importHeading ?? props.name}
          </span>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {props.cancel && (
          <button type="button" className={pillSecondaryClass} onClick={props.cancel.action}>
            {props.cancel.label}
          </button>
        )}
        <button
          type="button"
          disabled={!props.canCreate}
          onClick={props.onCreate}
          data-testid="raw-source-create"
          className={`${props.danger ? pillDangerClass : pillPrimaryClass} h-8 px-4 text-xs`}
        >
          <Check className="h-3.5 w-3.5" />
          {props.createLabel}
        </button>
        {props.onRechooseMode && (
          <DataMoreMenu
            items={
              props.onRechooseMode
                ? [
                    {
                      key: 'mode',
                      label: tr('config.rechooseMode'),
                      icon: <Layers className="h-3.5 w-3.5" />,
                      onClick: props.onRechooseMode,
                    },
                  ]
                : []
            }
          />
        )}
      </div>
    </div>
  );
}

export function ConfigTabBar({ tr }: { tr: Tr }) {
  const tabs: Array<[string, boolean]> = [
    [tr('config.tabConfig'), true],
    [tr('config.tabData'), false],
    [tr('config.tabAutomation'), false],
  ];
  return (
    <div className={`${bottomTabBarClass} justify-between`} data-testid="raw-source-config-tabs">
      <div className={bottomTabListClass} role="tablist">
        {tabs.map(([label, active]) => (
          <button
            key={label}
            type="button"
            role="tab"
            aria-selected={active}
            disabled={!active}
            data-state={active ? 'active' : 'inactive'}
            className={`${bottomTabTriggerClass} inline-flex items-center disabled:cursor-not-allowed disabled:opacity-45`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="flex items-center px-4 text-xs text-text-muted">
        {tr('config.afterCreate')}
      </div>
    </div>
  );
}

export function formatScanTime(at: number): string {
  const d = new Date(at);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function SourceGroup({
  tr,
  scan,
  scannedAt,
  onChange,
}: {
  tr: Tr;
  scan: DataRawSourceScan;
  scannedAt: number | null;
  onChange?: () => void;
}) {
  const isFolder = scan.kind === 'folder';
  return (
    <section className={groupClass} data-testid="raw-source-source-group">
      <div className="ui-group-title">{tr('config.sourceGroup')}</div>
      <div className="ui-form-row">
        <div className="ui-form-label items-center">
          {isFolder ? tr('config.folder') : tr('config.file')}
        </div>
        <div className="ui-form-value !flex-row items-center gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2 px-1">
            {isFolder ? (
              <Folder className="h-3.5 w-3.5 flex-shrink-0 text-text-secondary" />
            ) : (
              <FileSpreadsheet className="h-3.5 w-3.5 flex-shrink-0 text-accent" />
            )}
            <SourcePath key={scan.sourcePath} path={scan.sourcePath} />
          </div>
          {onChange && (
            <button
              type="button"
              onClick={onChange}
              className={`${pillAccentClass} h-8 flex-shrink-0 px-3 text-xs`}
              data-testid="raw-source-change-file"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {isFolder ? tr('config.changeFolder') : tr('config.changeFile')}
            </button>
          )}
        </div>
      </div>
      <div className="ui-form-row">
        <div className="ui-form-label items-center">{tr('config.scanResult')}</div>
        <div className="ui-form-value">
          <div className="flex flex-1 items-center gap-1.5 px-2.5 text-[12.5px] text-text-primary">
            {isFolder
              ? tr('config.files', { count: scan.files.length })
              : scan.kind === 'excel'
                ? tr('config.sheets', { count: scan.sheets.length })
                : scan.name}
            {scannedAt !== null && (
              <span className="text-[12px] text-text-muted">
                {tr('config.scannedAt', { time: formatScanTime(scannedAt) })}
              </span>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

export function InfoTip({ label }: { label: string }) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const open = () => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const viewportWidth = window.innerWidth || 1024;
    const left = Math.min(rect.right + 8, Math.max(12, viewportWidth - 280));
    setPos({ top: rect.top + rect.height / 2, left });
  };
  const close = () => setPos(null);
  return (
    <span className="inline-flex" data-testid="raw-source-merge-reason">
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        onMouseEnter={open}
        onMouseLeave={close}
        onFocus={open}
        onBlur={close}
        className="inline-flex h-4 w-4 items-center justify-center rounded-full text-text-muted transition-colors hover:text-accent focus:text-accent focus:outline-none"
      >
        <Info className="h-3.5 w-3.5" />
      </button>
      {pos && typeof document !== 'undefined'
        ? createPortal(
            <div
              role="tooltip"
              style={{ top: pos.top, left: pos.left }}
              className="pointer-events-none fixed z-[10010] max-w-[268px] -translate-y-1/2 rounded-xl bg-tooltip px-3 py-2 text-[12px] font-normal leading-5 text-tooltip-foreground shadow-elevated dark:border dark:border-border"
            >
              {label}
            </div>,
            document.body
          )
        : null}
    </span>
  );
}

/** Single-line form label with an info icon whose tooltip portals out of `.ui-group`. */
export function OptionLabelWithTip({
  label,
  tip,
  testId,
}: {
  label: string;
  tip: string;
  testId?: string;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const open = () => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const viewportWidth = window.innerWidth || 1024;
    const left = Math.min(rect.right + 8, Math.max(12, viewportWidth - 280));
    setPos({ top: rect.top + rect.height / 2, left });
  };
  const close = () => setPos(null);
  return (
    <div className="ui-form-label items-center gap-1 whitespace-nowrap">
      <span>{label}</span>
      <button
        ref={triggerRef}
        type="button"
        aria-label={tip}
        data-testid={testId}
        onMouseEnter={open}
        onMouseLeave={close}
        onFocus={open}
        onBlur={close}
        className="inline-flex h-3.5 w-3.5 flex-shrink-0 items-center justify-center rounded-full text-text-muted transition-colors hover:text-accent focus:text-accent focus:outline-none"
      >
        <Info className="h-3.5 w-3.5" />
      </button>
      {pos && typeof document !== 'undefined'
        ? createPortal(
            <div
              role="tooltip"
              style={{ top: pos.top, left: pos.left }}
              className="pointer-events-none fixed z-[10010] max-w-[268px] -translate-y-1/2 rounded-xl bg-tooltip px-3 py-2 text-[12px] font-normal leading-5 text-tooltip-foreground shadow-elevated dark:border dark:border-border"
            >
              {tip}
            </div>,
            document.body
          )
        : null}
    </div>
  );
}

export function SourceSummary({
  scan,
  tr,
  onChange,
}: {
  scan: DataRawSourceScan;
  tr: Tr;
  onChange?: () => void;
}) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-border-subtle px-4 py-3">
      {scan.kind === 'folder' ? (
        <Folder className="h-4 w-4 text-accent" />
      ) : (
        <FileSpreadsheet className="h-4 w-4 text-accent" />
      )}
      <div className="min-w-0">
        <div className="truncate text-[13px] font-medium text-text-primary">{scan.name}</div>
        <SourcePath key={scan.sourcePath} path={scan.sourcePath} />
      </div>
      <span className="ml-auto text-[12px] text-success">
        {scan.kind === 'folder'
          ? tr('mode.scanDoneFiles', { count: scan.files.length })
          : tr('mode.scanDoneSheets', { count: scan.sheets.length })}
      </span>
      {onChange && (
        <button
          type="button"
          className={`${pillGhostClass} h-8 px-3 text-xs text-accent hover:bg-accent-muted hover:text-accent`}
          onClick={onChange}
        >
          {tr('mode.change')}
        </button>
      )}
    </div>
  );
}

export function NameField({
  label,
  value,
  onChange,
  testId,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  testId?: string;
}) {
  return (
    <label className="mt-3 flex items-center gap-3 text-[12.5px] text-text-secondary">
      <span className="w-20 flex-shrink-0">{label}</span>
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        data-testid={testId}
        className="h-9 flex-1 rounded-xl border border-border bg-surface px-3 text-[13px] text-text-primary shadow-soft outline-none focus:border-accent focus:ring-2 focus:ring-accent/25"
      />
    </label>
  );
}

export function Toggle({
  on,
  onChange,
  label,
  disabled,
  testId,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  label: string;
  disabled?: boolean;
  testId?: string;
}) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-[12.5px] text-text-secondary has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50">
      <Switch
        size="sm"
        checked={on}
        onCheckedChange={onChange}
        disabled={disabled}
        data-testid={testId}
        aria-label={label}
      />
      <span>{label}</span>
    </label>
  );
}
