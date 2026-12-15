import { Layers } from 'lucide-react';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Hash,
  Loader2,
  ToggleLeft,
} from 'lucide-react';
import { memo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  BaseEdge,
  getSmoothStepPath,
  Handle,
  Position,
  type EdgeProps,
  type NodeProps,
} from '@xyflow/react';
import {
  AlertCircle,
  ChevronsLeftRight,
  ChevronsRightLeft,
  Copy,
  Upload,
  Workflow,
  X,
} from 'lucide-react';
import type { DataRawTablePreview } from '../../../../types';
import { Button } from '../../../ui/button';
import { Dialog } from '../../../ui/dialog';
import { InlineBanner } from '../../../ui/inline-banner';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../ui/select';
import { roundIconButtonClass } from '../../../ui/pill-styles';
import { getVisiblePageNumbers } from '../../../../utils/pagination';
import {
  isDataFieldType,
  isNumericDataFieldType,
  normalizeDataFieldType,
  type DataFieldType,
} from '../../../../../shared/data-field-types';
export { WorkflowOperatorPalette } from './WorkflowOperatorPalette';
import { getOperatorCatalog } from './operator-catalog';
import { getOperatorDefinition } from '../../../../../shared/operators';
import type { WorkflowSummaryRow } from './workflow-summary';
import type { WorkflowCompositeInfo } from './workflow-composites';
import {
  WORKFLOW_NODE_HEIGHT,
  WORKFLOW_NODE_WIDTH,
  type WorkflowAlignmentGuides,
  type WorkflowAlignmentLine,
  type WorkflowFlowNode,
} from './workflow-model';

import { JflowEditor } from '../../../JflowEditor';
import type { JflowCatalog } from '../../../../../shared/jflow';

interface WorkflowDslDialogProps {
  mode: 'import' | 'export';
  value: string;
  error: string | null;
  onChange: (value: string) => void;
  onApply: () => void;
  onCopy: () => void;
  onClose: () => void;
  catalog?: JflowCatalog;
}

const EMPTY_CATALOG: JflowCatalog = { tables: [] };

export function WorkflowDslDialog({
  catalog,
  mode,
  value,
  error,
  onChange,
  onApply,
  onCopy,
  onClose,
}: WorkflowDslDialogProps) {
  const { t } = useTranslation();
  const isImport = mode === 'import';

  return (
    <Dialog
      open
      onOpenChange={onClose}
      ariaLabel={isImport ? t('data.workflow.importDsl') : t('data.workflow.viewExportDsl')}
      overlayClassName="bg-black/35 px-4 py-6"
      className="h-[min(580px,90vh)] w-[972px] max-w-[calc(100vw-2rem)] gap-0 overflow-hidden rounded-[20px] border border-border bg-surface p-0 shadow-elevated"
    >
      <div className="flex h-[72px] flex-shrink-0 items-center justify-between border-b border-border-subtle bg-surface px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg bg-accent-muted text-accent">
            {isImport ? <Upload className="h-3.5 w-3.5" /> : <Workflow className="h-3.5 w-3.5" />}
          </span>
          <div className="truncate text-[19px] font-semibold text-text-primary">
            {isImport ? t('data.workflow.importDsl') : t('data.workflow.viewExportDsl')}
          </div>
        </div>
        <Button
          variant="ghost"
          size="icon"
          onClick={onClose}
          className="text-text-secondary hover:bg-surface-hover hover:text-text-primary"
          title={t('common.close')}
          aria-label={t('common.close')}
        >
          <X className="h-4 w-4" />
        </Button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-3 bg-surface px-6 py-4">
        {isImport && <p className="text-[15px] text-text-secondary">{t('jade.dslIntro')}</p>}
        <div className="min-h-0 flex-1 overflow-hidden rounded-2xl border border-border-muted bg-surface shadow-soft">
          <JflowEditor
            value={value}
            catalog={catalog ?? EMPTY_CATALOG}
            readOnly={!isImport}
            onChange={onChange}
            className="h-full"
          />
        </div>
        {error && (
          <div className="max-h-24 overflow-y-auto whitespace-pre-line rounded-xl border border-error/25 bg-error/10 px-3.5 py-2.5 text-xs font-medium text-error">
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
              <span>{error}</span>
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-shrink-0 items-center justify-end gap-2.5 border-t border-border-subtle bg-surface px-5 py-3">
        <Button variant="secondary" size="md" onClick={onClose}>
          {isImport ? t('common.cancel') : t('common.close')}
        </Button>
        {isImport ? (
          <Button variant="primary" size="md" onClick={onApply}>
            <Workflow className="h-3.5 w-3.5" />
            {t('data.workflow.applyDsl')}
          </Button>
        ) : (
          <Button variant="primary" size="md" onClick={onCopy} disabled={!value}>
            <Copy className="h-3.5 w-3.5" />
            {t('data.workflow.copyDsl')}
          </Button>
        )}
      </div>
    </Dialog>
  );
}

export const WorkflowOperatorNode = memo(function WorkflowOperatorNode({
  data,
  selected,
}: NodeProps<WorkflowFlowNode>) {
  const { t } = useTranslation();
  const node = data.workflowNode;
  const catalog = getOperatorCatalog(node.type);
  // Edge endpoints declared by the operator registry (empty => no handles).
  const operatorPorts = getOperatorDefinition(node.type)?.ports ?? { inputs: [], outputs: [] };
  const composite = data.composite;
  // A collapsed composite shows one input per distinct upstream and a single output.
  const ports = composite ? { inputs: composite.inputs, outputs: ['output'] } : operatorPorts;

  const disabled = node.config.disabled === true;
  const invalid = data.invalid === true;
  return (
    <div
      data-node-id={node.id}
      style={{ width: WORKFLOW_NODE_WIDTH, height: WORKFLOW_NODE_HEIGHT }}
      className={`workflow-node-drag-handle relative flex items-center justify-center rounded-xl border bg-surface px-2.5 text-center transition-colors ${
        invalid
          ? 'border-error/60 text-error ring-2 ring-error/15'
          : selected
            ? 'border-accent text-accent ring-2 ring-accent/15 !bg-accent-muted'
            : 'border-border text-text-secondary'
      } ${disabled ? 'opacity-45 grayscale' : ''} ${
        composite ? 'workflow-node-composite border-2 border-double' : ''
      }`}
      data-composite={composite ? 'collapsed' : data.compositeMember ? 'member' : undefined}
    >
      {ports.inputs.length === 0
        ? null
        : ports.inputs.length > 1
          ? ports.inputs.map((handle, index) => (
              <Handle
                key={handle}
                id={handle}
                type="target"
                position={Position.Left}
                style={{ top: index === 0 ? '30%' : '70%' }}
                className="workflow-node-handle !h-2.5 !w-2.5 !rounded-full !border-2 !border-current !bg-background !opacity-100"
              />
            ))
          : ports.inputs.map((handle) => (
              <Handle
                key={handle}
                id={handle}
                type="target"
                position={Position.Left}
                className="workflow-node-handle !h-2.5 !w-2.5 !rounded-full !border-2 !border-current !bg-background !opacity-100"
              />
            ))}
      {ports.outputs.length === 0
        ? null
        : ports.outputs.length > 1
          ? ports.outputs.map((handle, index) => (
              <Handle
                key={handle}
                id={handle}
                type="source"
                position={Position.Right}
                style={{ top: index === 0 ? '30%' : '70%' }}
                className={`workflow-node-handle !h-2.5 !w-2.5 !rounded-full !border-2 !bg-background !opacity-100 ${
                  handle === 'reject' ? '!border-error' : '!border-current'
                }`}
              />
            ))
          : ports.outputs.map((handle) => (
              <Handle
                key={handle}
                id={handle}
                type="source"
                position={Position.Right}
                className="workflow-node-handle !h-2.5 !w-2.5 !rounded-full !border-2 !border-current !bg-background !opacity-100"
              />
            ))}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 leading-tight">
        <span
          className={`truncate text-[16px] font-semibold ${invalid ? 'text-error' : 'text-text-primary'}`}
        >
          {composite ? composite.label : node.label}
        </span>
        {composite ? (
          <span className="truncate text-[11px] text-text-muted">
            {t('data.workflow.compositeSteps', { count: composite.size })}
          </span>
        ) : (
          <span className={`truncate text-[14px] ${selected ? 'text-accent' : 'text-text-muted'}`}>
            {t(catalog.labelKey)}
          </span>
        )}
      </span>
      {composite && data.onToggleComposite && (
        <button
          type="button"
          className="nodrag flex h-6 w-6 flex-shrink-0 items-center justify-center rounded text-text-muted hover:bg-accent-muted hover:text-accent"
          title={t('data.workflow.expandComposite')}
          aria-label={t('data.workflow.expandComposite')}
          data-testid="workflow-composite-expand"
          onClick={(event) => {
            event.stopPropagation();
            data.onToggleComposite?.(node.id);
          }}
        >
          <ChevronsLeftRight className="h-3.5 w-3.5" />
        </button>
      )}
      {invalid && (
        <span className="absolute -right-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-error text-[10px] font-bold text-error-foreground">
          !
        </span>
      )}
    </div>
  );
});

const EDGE_ARROW_ROTATION: Record<Position, number> = {
  [Position.Left]: 0,
  [Position.Top]: 90,
  [Position.Right]: 180,
  [Position.Bottom]: 270,
};

export const WorkflowEdge = memo(function WorkflowEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  selected,
  interactionWidth,
}: EdgeProps) {
  const [path] = getSmoothStepPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
  });
  const color = selected ? 'var(--color-accent)' : 'var(--workflow-edge)';
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        interactionWidth={typeof interactionWidth === 'number' ? interactionWidth : 18}
        style={{ stroke: color, strokeWidth: selected ? 2.2 : 1.8 }}
      />
      <path
        d="M0,0 L-6,-3.5 L-6,3.5 Z"
        fill={color}
        transform={`translate(${targetX},${targetY}) rotate(${EDGE_ARROW_ROTATION[targetPosition] ?? 0})`}
      />
    </>
  );
});

/** Dashed frame + collapse control around each expanded composite's members. */
export function WorkflowCompositeFrames({
  nodes,
  composites,
  onCollapse,
}: {
  nodes: readonly WorkflowFlowNode[];
  composites: ReadonlyMap<string, WorkflowCompositeInfo>;
  onCollapse: (id: string) => void;
}) {
  const { t } = useTranslation();
  const frames: ReactNode[] = [];
  for (const info of composites.values()) {
    if (!info.expanded) continue;
    const members = nodes.filter((node) => info.memberIds.includes(node.id));
    if (members.length === 0) continue;
    const pad = 14;
    const left = Math.min(...members.map((n) => n.position.x)) - pad;
    const top = Math.min(...members.map((n) => n.position.y)) - pad - 18;
    const right = Math.max(...members.map((n) => n.position.x + WORKFLOW_NODE_WIDTH)) + pad;
    const bottom = Math.max(...members.map((n) => n.position.y + WORKFLOW_NODE_HEIGHT)) + pad;
    frames.push(
      <div
        key={info.id}
        data-testid="workflow-composite-frame"
        className="pointer-events-none absolute rounded-xl border border-dashed border-accent/50 bg-accent/5"
        style={{ left, top, width: right - left, height: bottom - top }}
      >
        <div className="pointer-events-auto absolute left-2 top-0.5 flex items-center gap-1 text-[11px] text-accent">
          <Layers className="h-3 w-3" />
          <span className="max-w-[200px] truncate">{info.label}</span>
          <button
            type="button"
            className="nodrag flex h-4 w-4 items-center justify-center rounded hover:bg-accent-muted"
            title={t('data.workflow.collapseComposite')}
            aria-label={t('data.workflow.collapseComposite')}
            data-testid="workflow-composite-collapse"
            onClick={() => onCollapse(info.id)}
          >
            <ChevronsRightLeft className="h-3 w-3" />
          </button>
        </div>
      </div>
    );
  }
  return <>{frames}</>;
}

export function WorkflowAlignmentGuidesOverlay({ guides }: { guides: WorkflowAlignmentGuides }) {
  const lines = [guides.horizontal, guides.vertical].filter((line): line is WorkflowAlignmentLine =>
    Boolean(line)
  );
  if (lines.length === 0) {
    return null;
  }
  return (
    <div className="pointer-events-none absolute left-0 top-0">
      {lines.map((line) =>
        line.orientation === 'vertical' ? (
          <div
            key={line.id}
            className="workflow-alignment-guide absolute border-l border-dashed border-accent/75 shadow-[0_0_0_1px_rgb(var(--color-accent-rgb)/0.16)]"
            style={{
              left: line.x,
              top: line.y1,
              height: Math.max(1, line.y2 - line.y1),
            }}
          />
        ) : (
          <div
            key={line.id}
            className="workflow-alignment-guide absolute border-t border-dashed border-accent/75 shadow-[0_0_0_1px_rgb(var(--color-accent-rgb)/0.16)]"
            style={{
              left: line.x1,
              top: line.y,
              width: Math.max(1, line.x2 - line.x1),
            }}
          />
        )
      )}
    </div>
  );
}

type PreviewCellValue = string | number | boolean | null | undefined;

const decimalPreviewFormatter = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const floatPreviewFormatter = new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 });

function formatPreviewValue(value: PreviewCellValue, type?: DataFieldType): string {
  if (value === null || value === undefined || value === '') return '—';
  const normalized = type ? normalizeDataFieldType(type) : undefined;
  const raw = String(value).trim();
  if (normalized === 'decimal' && raw !== '' && Number.isFinite(Number(raw))) {
    return decimalPreviewFormatter.format(Number(raw));
  }
  if (
    (normalized === 'float' || (normalized === undefined && typeof value === 'number')) &&
    Number.isFinite(Number(raw))
  ) {
    return floatPreviewFormatter.format(Number(raw));
  }
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return String(value);
}

function PreviewTypeGlyph({ type }: { type?: string }) {
  if (!type || !isDataFieldType(type)) {
    return (
      <span aria-hidden className="inline-block w-3.5 text-center text-[10px] text-text-muted">
        ?
      </span>
    );
  }
  const normalized = normalizeDataFieldType(type);
  switch (normalized) {
    case 'text':
      return (
        <span aria-hidden className="inline-block w-3.5 text-center text-[11px] font-semibold">
          T
        </span>
      );
    case 'integer':
      return <Hash aria-hidden className="h-3 w-3" />;
    case 'float':
      return (
        <span aria-hidden className="inline-block w-3.5 text-center text-[8px] font-semibold">
          1.2
        </span>
      );
    case 'decimal':
      return (
        <span aria-hidden className="inline-block w-3.5 text-center text-[8px] font-semibold">
          .00
        </span>
      );
    case 'date':
      return <Calendar aria-hidden className="h-3 w-3" />;
    case 'datetime':
      return <Clock aria-hidden className="h-3 w-3" />;
    case 'boolean':
      return <ToggleLeft aria-hidden className="h-3.5 w-3.5" />;
  }
}

/**
 * Read-only step data preview laid out as a soft card table: no dense grid
 * lines, zoned header, subtle zebra rows, and accent tint on the columns the
 * selected operator produces.
 */
export function WorkflowNodeDataPreview({
  preview,
  isLoading,
  error,
  highlightColumns,
}: {
  preview: DataRawTablePreview | null;
  isLoading: boolean;
  error: string | null;
  highlightColumns?: readonly string[];
}) {
  const { t } = useTranslation();
  const columns = preview?.columns ?? [];
  const rows = preview?.rows ?? [];
  const typeByColumn = new Map(
    (preview?.columnTypes ?? []).map((column) => [column.name, column.type])
  );
  const highlighted = new Set(highlightColumns ?? []);
  const offset = preview?.offset ?? 0;

  if (error) {
    return (
      <div className="flex h-full min-h-0 items-center justify-center p-4">
        <InlineBanner tone="error" title={error} />
      </div>
    );
  }
  if (isLoading) {
    return (
      <div
        data-testid="node-data-loading"
        className="flex h-full min-h-0 items-center justify-center gap-2 rounded-2xl border border-border-subtle bg-surface text-xs text-text-muted"
      >
        <Loader2 className="h-4 w-4 animate-spin text-accent" />
        <span>{t('data.workflow.nodeDataLoading')}</span>
      </div>
    );
  }
  if (columns.length === 0) {
    return (
      <div
        data-testid="node-data-empty"
        className="flex h-full min-h-0 items-center justify-center rounded-2xl border border-dashed border-border-subtle bg-surface px-4 text-xs text-text-muted"
      >
        {t('data.workflow.nodeDataEmpty')}
      </div>
    );
  }

  return (
    <div
      data-testid="node-data-table"
      className="h-full min-h-0 overflow-auto rounded-2xl border border-border-subtle bg-surface"
    >
      <table className="w-full min-w-max border-separate border-spacing-0 text-left text-[13px]">
        <thead>
          <tr>
            <th
              scope="col"
              className="sticky top-0 z-10 h-9 w-11 border-b border-border-subtle bg-surface-muted pr-3 text-right text-[11px] font-medium text-text-muted"
            >
              #
            </th>
            {columns.map((column) => {
              const isNew = highlighted.has(column);
              return (
                <th
                  key={column}
                  scope="col"
                  data-highlighted={isNew ? 'true' : undefined}
                  className={`sticky top-0 z-10 h-9 whitespace-nowrap border-b border-border-subtle px-3 text-[12px] font-medium ${
                    isNew ? 'bg-accent-muted text-accent' : 'bg-surface-muted text-text-secondary'
                  }`}
                >
                  <span className="flex items-center gap-1.5">
                    <PreviewTypeGlyph type={typeByColumn.get(column)} />
                    <span>{column}</span>
                  </span>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIndex) => {
            const isLast = rowIndex === rows.length - 1;
            return (
              <tr
                key={rowIndex}
                data-testid="node-data-row"
                className={rowIndex % 2 === 1 ? 'bg-background-secondary' : 'bg-surface'}
              >
                <td
                  className={`h-9 pr-3 text-right text-[11px] tabular-nums text-text-muted ${
                    isLast ? '' : 'border-b border-border-subtle/60'
                  }`}
                >
                  {offset + rowIndex + 1}
                </td>
                {columns.map((column) => {
                  const type = typeByColumn.get(column);
                  const value = row[column];
                  const isNew = highlighted.has(column);
                  const numeric = type
                    ? isNumericDataFieldType(normalizeDataFieldType(type))
                    : typeof value === 'number';
                  const empty = value === null || value === undefined || value === '';
                  return (
                    <td
                      key={column}
                      data-highlighted={isNew ? 'true' : undefined}
                      className={`h-9 whitespace-nowrap px-3 tabular-nums ${
                        isLast ? '' : 'border-b border-border-subtle/60'
                      } ${numeric ? 'text-right' : 'text-left'} ${
                        isNew
                          ? 'bg-accent-muted/45 text-accent'
                          : empty
                            ? 'text-text-muted'
                            : 'text-text-primary'
                      }`}
                    >
                      {formatPreviewValue(value, type)}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Page-size and page controls shown on the right of the inspector's bottom tab bar. */
export function WorkflowNodeDataPager({
  preview,
  currentPage,
  onPageChange,
  pageSizeOptions,
  onPageSizeChange,
  isLoading = false,
}: {
  preview: DataRawTablePreview | null;
  currentPage: number;
  onPageChange: (page: number) => void;
  pageSizeOptions?: readonly number[];
  onPageSizeChange?: (size: number) => void;
  isLoading?: boolean;
}) {
  const { t } = useTranslation();
  const totalRows = preview?.totalRows ?? 0;
  const pageSize = preview?.limit ?? pageSizeOptions?.[0] ?? 100;
  const pageCount = Math.max(1, Math.ceil(totalRows / Math.max(1, pageSize || 1)));
  const safeCurrentPage = Math.min(Math.max(1, currentPage), pageCount);
  const pageNumbers = getVisiblePageNumbers(safeCurrentPage, pageCount);
  return (
    <div
      data-testid="node-data-pager"
      className="flex min-w-0 items-center gap-2 text-xs font-medium text-text-muted"
    >
      {preview ? (
        <span className="whitespace-nowrap">
          {t('data.workflow.nodeDataTotal', { count: totalRows.toLocaleString('en-US') })}
        </span>
      ) : null}
      {pageSizeOptions && onPageSizeChange ? (
        <Select
          value={String(pageSize)}
          onValueChange={(value) => onPageSizeChange(Number(value))}
          disabled={isLoading}
        >
          <SelectTrigger
            data-testid="node-data-page-size"
            className="h-7 w-auto min-w-[100px] flex-shrink-0 rounded-full border border-border-muted bg-surface px-3 text-xs font-medium text-text-primary shadow-soft hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-accent/30"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {pageSizeOptions.map((size) => (
              <SelectItem key={size} value={String(size)} className="text-xs">
                {t('data.workflow.nodeDataPageSize', { count: size })}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
      <div className="flex flex-shrink-0 items-center gap-1">
        <button
          type="button"
          aria-label={t('common.previous')}
          onClick={() => onPageChange(safeCurrentPage - 1)}
          disabled={isLoading || safeCurrentPage <= 1}
          className={`${roundIconButtonClass} h-7 w-7`}
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        {pageNumbers.map((pageNumber) => (
          <button
            key={pageNumber}
            type="button"
            onClick={() => onPageChange(pageNumber)}
            disabled={isLoading}
            aria-current={pageNumber === safeCurrentPage ? 'page' : undefined}
            className={`inline-flex h-7 min-w-[28px] items-center justify-center rounded-full px-2 text-xs font-medium tabular-nums transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              pageNumber === safeCurrentPage
                ? 'bg-accent-muted text-accent'
                : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary'
            }`}
          >
            {pageNumber}
          </button>
        ))}
        <button
          type="button"
          aria-label={t('common.next')}
          onClick={() => onPageChange(safeCurrentPage + 1)}
          disabled={isLoading || safeCurrentPage >= pageCount}
          className={`${roundIconButtonClass} h-7 w-7`}
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

export function WorkflowSummaryPanel({
  title,
  rows,
  emptyText,
}: {
  title: string;
  rows: WorkflowSummaryRow[];
  emptyText: string;
}) {
  return (
    <div className="min-w-0">
      <div className="mb-2 text-[13px] font-medium text-text-secondary">{title}</div>
      <div className="max-h-44 overflow-y-auto rounded-lg border border-border-muted text-xs">
        {rows.length > 0 ? (
          rows.map((row) => (
            <div
              key={`${row.label}-${row.value}`}
              className="grid grid-cols-[5.5rem_minmax(0,1fr)] border-b border-border-muted last:border-b-0"
            >
              <div className="bg-background px-2 py-1.5 text-text-muted">{row.label}</div>
              <div
                className={`min-w-0 break-words px-2 py-1.5 text-text-secondary ${
                  row.mono ? 'font-mono text-[10.5px]' : ''
                }`}
              >
                {row.value}
              </div>
            </div>
          ))
        ) : (
          <div className="px-2 py-2 text-text-muted">{emptyText}</div>
        )}
      </div>
    </div>
  );
}
