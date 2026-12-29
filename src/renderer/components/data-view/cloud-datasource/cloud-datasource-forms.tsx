/**
 * 云数据源右侧详情区：未配置引导、分组表单、引用表表单、表选择弹窗与表预览弹窗。
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Eye, Link2, Loader2, Locate, Plus, Settings2, Trash2 } from 'lucide-react';

import type {
  CloudDatasourceActionResult,
  CloudDatasourceGroup,
  CloudDatasourceGroupInput,
  CloudDatasourceState,
  CloudDatasourceTablePreview,
  CloudDatasourceTableRef,
} from '../../../../shared/contracts';
import { isCloudDatasourceRefNameConfirmed } from '../../../../shared/contracts';
import { cloudDatasourceClient } from '../../../features/cloud-datasource/api/cloud-datasource-client';
import { errorText } from '../../../features/cloud-datasource/hooks/use-cloud-datasource';
import { useAppStore } from '../../../store';
import { showToast } from '../../../utils/toast';
import { useOptionalConfirmDialog } from '../../ConfirmDialog';
import { Button, cn } from '../../ui';
import { pillAccentClass, pillGhostClass, pillPrimaryClass } from '../../ui/pill-styles';
import { configFlushBodyClass, EmptyState } from '../shared';
import { TableRefPickerDialog } from '../table-ref-picker-dialog';
import { CloudDatasourcePreviewDialog, toDataRawTablePreview } from './cloud-datasource-preview';

export type CloudDatasourceSelection =
  | { kind: 'none' }
  | { kind: 'newGroup' }
  | { kind: 'group'; groupId: string }
  | { kind: 'newTable'; groupId: string }
  | { kind: 'table'; groupId: string; reportName: string };

export type CloudDatasourceFocus = {
  nonce: number;
  groupId: string;
  tableId?: string;
  showPicker?: boolean;
};

export type CloudDatasourceRun = (
  key: string,
  action: () => Promise<CloudDatasourceActionResult>
) => Promise<boolean>;

const flushInputClass =
  'min-w-0 flex-1 outline-none hover:bg-surface-hover focus:bg-surface-hover disabled:cursor-default disabled:opacity-60';

const paneToolbarClass =
  'flex h-12 flex-shrink-0 items-center border-b border-border-subtle bg-surface px-4';

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="ui-form-row">
      <span className="ui-form-label items-center">{label}</span>
      <div className="ui-form-value">{children}</div>
    </div>
  );
}

function HeaderAction({
  children,
  onClick,
  disabled,
  danger,
  primary,
  testId,
  loading,
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  danger?: boolean;
  primary?: boolean;
  testId?: string;
  loading?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled || loading}
      data-testid={testId}
      onClick={onClick}
      className={cn(
        primary
          ? pillPrimaryClass
          : danger
            ? `${pillGhostClass} text-error hover:bg-error/10 hover:text-error`
            : pillAccentClass,
        'h-8 px-3.5 text-xs'
      )}
    >
      {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : children}
    </button>
  );
}

function PaneHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div
      className={cn(paneToolbarClass, 'justify-between gap-2')}
      data-testid="cloud-datasource-pane-header"
    >
      <div className="flex min-w-0 items-center">
        <span className="min-w-0 truncate text-[14px] font-semibold text-text-primary">
          {title}
        </span>
      </div>
      <div className="flex flex-shrink-0 items-center gap-2">{children}</div>
    </div>
  );
}

export function CloudDatasourceUnconfiguredState({
  onOpenSettings,
}: {
  onOpenSettings: () => void;
}) {
  const { t } = useTranslation();

  return (
    <div
      className="grid min-h-0 flex-1 place-items-center overflow-y-auto bg-background-secondary px-6 py-5"
      data-testid="cloud-datasource-unconfigured"
    >
      <div className="flex w-full max-w-[380px] flex-col items-center rounded-2xl border border-border-muted bg-surface p-7 text-center shadow-card">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-muted text-accent">
          <Link2 className="h-5 w-5" />
        </div>
        <h3 className="mt-4 text-[16px] font-semibold leading-tight text-text-primary">
          {t('cloudDatasource.emptyConfig')}
        </h3>
        <p className="mt-1.5 text-[13px] leading-6 text-text-secondary">
          {t('cloudDatasource.emptyConfigDesc')}
        </p>
        <div className="mt-6 flex w-full flex-col gap-2">
          <button
            type="button"
            data-testid="cloud-datasource-open-settings"
            onClick={onOpenSettings}
            className={`${pillPrimaryClass} w-full`}
          >
            <Settings2 className="h-4 w-4" />
            {t('cloudDatasource.actions.goToSettings')}
          </button>
        </div>
      </div>
    </div>
  );
}

export function CloudDatasourceDetail({
  state,
  busy,
  run,
  selection,
  onSelect,
  onCreateRawTable,
}: {
  state: CloudDatasourceState;
  busy: string | null;
  run: CloudDatasourceRun;
  selection: CloudDatasourceSelection;
  onSelect: (next: CloudDatasourceSelection) => void;
  onCreateRawTable?: (groupId: string) => void;
}) {
  const { t } = useTranslation();
  const confirmDialog = useOptionalConfirmDialog();
  const previewGeneration = useRef(0);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [preview, setPreview] = useState<ReturnType<typeof toDataRawTablePreview> | null>(null);
  const [previewTitle, setPreviewTitle] = useState('');
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);

  const confirm = async (message: string) =>
    confirmDialog ? confirmDialog.confirmDelete({ message }) : true;

  const showPreview = async (
    load: () => Promise<CloudDatasourceTablePreview>,
    initialTitle: string
  ) => {
    const generation = ++previewGeneration.current;
    setPreview(null);
    setPreviewError(null);
    setPreviewTitle(initialTitle);
    setPreviewOpen(true);
    setPreviewing(true);
    try {
      const raw = await load();
      if (generation !== previewGeneration.current) return;
      setPreviewTitle(raw.tableName || initialTitle);
      setPreview(toDataRawTablePreview(raw));
    } catch (error) {
      if (generation !== previewGeneration.current) return;
      const message = errorText(error);
      setPreviewError(message);
      showToast('error', message);
    } finally {
      if (generation === previewGeneration.current) setPreviewing(false);
    }
  };

  const selectedGroup =
    selection.kind !== 'none' && selection.kind !== 'newGroup'
      ? state.groups.find((g) => g.id === selection.groupId)
      : undefined;

  return (
    <section
      className="flex min-w-0 flex-1 flex-col bg-surface"
      data-testid="cloud-datasource-detail"
    >
      {selection.kind === 'none' && (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className={paneToolbarClass} data-testid="cloud-datasource-pane-header" />
          <div className="flex min-h-0 flex-1 items-center justify-center p-6">
            <EmptyState
              label={t('cloudDatasource.ds.selectTitle')}
              description={t('cloudDatasource.ds.selectDesc')}
            />
          </div>
        </div>
      )}
      {selection.kind === 'newGroup' && (
        <GroupForm
          busy={busy}
          onSave={async (input) => {
            const ok = await run('add-group', () => cloudDatasourceClient.addGroup(input));
            if (ok) onSelect({ kind: 'none' });
            return ok;
          }}
          onCancel={() => onSelect({ kind: 'none' })}
        />
      )}
      {selection.kind === 'group' && selectedGroup && (
        <GroupForm
          group={selectedGroup}
          busy={busy}
          onSave={async (input) =>
            run('update-group', () => cloudDatasourceClient.updateGroup(selectedGroup.id, input))
          }
          onDelete={async () => {
            if (!(await confirm(t('cloudDatasource.ds.deleteGroupConfirm')))) return;
            const ok = await run('delete-group', () =>
              cloudDatasourceClient.deleteGroup(selectedGroup.id)
            );
            if (ok) onSelect({ kind: 'none' });
          }}
          onAddTable={() => onSelect({ kind: 'newTable', groupId: selectedGroup.id })}
        />
      )}
      {selection.kind === 'newTable' && selectedGroup && (
        <>
          <GroupForm
            group={selectedGroup}
            busy={busy}
            onSave={async (input) =>
              run('update-group', () => cloudDatasourceClient.updateGroup(selectedGroup.id, input))
            }
            onDelete={async () => {
              if (!(await confirm(t('cloudDatasource.ds.deleteGroupConfirm')))) return;
              const ok = await run('delete-group', () =>
                cloudDatasourceClient.deleteGroup(selectedGroup.id)
              );
              if (ok) onSelect({ kind: 'none' });
            }}
            onAddTable={() => onSelect({ kind: 'newTable', groupId: selectedGroup.id })}
          />
          <TableRefPickerDialog
            open
            group={selectedGroup}
            busy={busy === 'add-refs'}
            onOpenChange={(open) => {
              if (!open) {
                onSelect({ kind: 'group', groupId: selectedGroup.id });
              }
            }}
            onCreateRawTable={
              onCreateRawTable ? () => onCreateRawTable(selectedGroup.id) : undefined
            }
            onSave={async (refs) => {
              const ok = await run('add-refs', () =>
                cloudDatasourceClient.addTableRefs(selectedGroup.id, refs)
              );
              if (ok) {
                const latest = await cloudDatasourceClient.getState();
                const group = latest.groups.find((item) => item.id === selectedGroup.id);
                const added = group?.tables.find((table) =>
                  refs.some(
                    (ref) =>
                      ref.kind === table.kind &&
                      ref.tableId === table.tableId &&
                      !isCloudDatasourceRefNameConfirmed(table)
                  )
                );
                onSelect(
                  added
                    ? { kind: 'table', groupId: selectedGroup.id, reportName: added.reportName }
                    : { kind: 'group', groupId: selectedGroup.id }
                );
              }
              return ok;
            }}
          />
        </>
      )}
      {selection.kind === 'table' && selectedGroup && (
        <TableRefForm
          group={selectedGroup}
          table={selectedGroup.tables.find((tb) => tb.reportName === selection.reportName)}
          busy={busy}
          onPreview={() =>
            void showPreview(
              () => cloudDatasourceClient.previewTable(selectedGroup.id, selection.reportName),
              selection.reportName
            )
          }
          onConfirmName={async (reportName) => {
            const ok = await run('confirm-ref', () =>
              cloudDatasourceClient.updateTableRef(selectedGroup.id, selection.reportName, {
                reportName,
              })
            );
            if (ok) {
              onSelect({
                kind: 'table',
                groupId: selectedGroup.id,
                reportName,
              });
            }
            return ok;
          }}
          onDelete={async () => {
            if (!(await confirm(t('cloudDatasource.ds.deleteRefConfirm')))) return;
            const ok = await run('delete-table', () =>
              cloudDatasourceClient.deleteTable(selectedGroup.id, selection.reportName)
            );
            if (ok) onSelect({ kind: 'group', groupId: selectedGroup.id });
          }}
        />
      )}
      <CloudDatasourcePreviewDialog
        open={previewOpen}
        title={previewTitle}
        preview={preview}
        isLoading={previewing && !preview}
        error={previewError}
        onClose={() => {
          previewGeneration.current++;
          setPreviewOpen(false);
          setPreview(null);
          setPreviewError(null);
        }}
      />
    </section>
  );
}

function GroupForm({
  group,
  busy,
  onSave,
  onCancel,
  onDelete,
  onAddTable,
}: {
  group?: CloudDatasourceGroup;
  busy: string | null;
  onSave: (input: CloudDatasourceGroupInput) => Promise<boolean>;
  onCancel?: () => void;
  onDelete?: () => void;
  onAddTable?: () => void;
}) {
  const { t } = useTranslation();
  const [sourceName, setSourceName] = useState(group?.sourceName ?? '');
  const locked = Boolean(group);

  useEffect(() => {
    setSourceName(group?.sourceName ?? '');
  }, [group?.id, group?.sourceName]);

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="cloud-datasource-group-form">
      <PaneHeader title={group ? group.sourceName : t('cloudDatasource.ds.newGroup')}>
        {group ? (
          <>
            <HeaderAction
              testId="cloud-datasource-add-table"
              disabled={!onAddTable}
              onClick={onAddTable}
            >
              <Plus className="h-3.5 w-3.5" />
              {t('cloudDatasource.ds.addTable')}
            </HeaderAction>
            <HeaderAction
              danger
              testId="cloud-datasource-delete-group"
              onClick={() => void onDelete?.()}
            >
              <Trash2 className="h-3.5 w-3.5" />
              {t('data.actions.delete')}
            </HeaderAction>
          </>
        ) : (
          <>
            <HeaderAction testId="cloud-datasource-group-cancel" onClick={onCancel}>
              {t('common.cancel')}
            </HeaderAction>
            <HeaderAction
              primary
              testId="cloud-datasource-group-save"
              loading={busy === 'add-group'}
              onClick={() => void onSave({ sourceName })}
            >
              {t('common.save')}
            </HeaderAction>
          </>
        )}
      </PaneHeader>
      <div className={configFlushBodyClass}>
        <section className="ui-group ui-form-flush bg-surface">
          <div className="ui-group-title">{t('cloudDatasource.ds.groupName')}</div>
          <Row label={t('cloudDatasource.ds.groupName')}>
            <input
              value={sourceName}
              disabled={locked}
              onChange={(e) => setSourceName(e.target.value)}
              className={cn('ui-flush-text', flushInputClass)}
              data-testid="cloud-datasource-group-name"
            />
          </Row>
          {locked && (
            <div
              className="px-3 py-2 text-[12px] text-text-muted"
              title={t('cloudDatasource.ds.groupNameLocked')}
            >
              {t('cloudDatasource.ds.groupNameLocked')}
            </div>
          )}
        </section>
        {group && group.tables.length === 0 && (
          <p className="mt-3 px-3 text-[13px] text-text-muted">
            {t('cloudDatasource.ds.emptyTables')}
          </p>
        )}
      </div>
    </div>
  );
}

function TableRefForm({
  group,
  table,
  busy,
  onPreview,
  onConfirmName,
  onDelete,
}: {
  group: CloudDatasourceGroup;
  table?: CloudDatasourceTableRef;
  busy: string | null;
  onPreview: () => void;
  onConfirmName: (reportName: string) => Promise<boolean>;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  const navigateToDataElement = useAppStore((s) => s.navigateToDataElement);
  const [reportName, setReportName] = useState(table?.reportName ?? '');
  const [nameError, setNameError] = useState<string | null>(null);
  useEffect(() => {
    setReportName(table?.reportName ?? '');
    setNameError(null);
  }, [table?.reportName]);
  if (!table) return null;
  const pending = !isCloudDatasourceRefNameConfirmed(table);
  const canLocate = table.status !== 'missing';

  const validateName = (value: string): string | null => {
    const name = value.trim();
    if (!name) return t('cloudDatasource.ds.nameRequired');
    if (name !== table.reportName && group.tables.some((item) => item.reportName === name)) {
      return t('cloudDatasource.ds.nameDuplicate');
    }
    return null;
  };

  const handleConfirm = async () => {
    const error = validateName(reportName);
    setNameError(error);
    if (error) return;
    await onConfirmName(reportName.trim());
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="cloud-datasource-table-form">
      <PaneHeader title={t('cloudDatasource.ds.refConfig')}>
        <HeaderAction testId="cloud-datasource-preview-table" onClick={onPreview}>
          <Eye className="h-3.5 w-3.5" />
          {t('cloudDatasource.actions.preview')}
        </HeaderAction>
        {pending && (
          <HeaderAction
            primary
            testId="cloud-datasource-confirm-name"
            loading={busy === 'confirm-ref'}
            onClick={() => void handleConfirm()}
          >
            {t('cloudDatasource.ds.confirmReportName')}
          </HeaderAction>
        )}
        <HeaderAction danger testId="cloud-datasource-delete-table" onClick={() => void onDelete()}>
          <Trash2 className="h-3.5 w-3.5" />
          {t('cloudDatasource.ds.deleteRef')}
        </HeaderAction>
      </PaneHeader>
      <div className={configFlushBodyClass}>
        <section className="ui-group ui-form-flush bg-surface">
          <Row label={t('cloudDatasource.ds.refKind')}>
            <span className="ui-flush-text">
              {table.kind === 'result'
                ? t('cloudDatasource.ds.refKindResult')
                : t('cloudDatasource.ds.refKindRaw')}
            </span>
          </Row>
          <Row label={t('cloudDatasource.ds.sourceTableName')}>
            <div className="flex min-h-[35px] min-w-0 items-center gap-1 px-[10px]">
              <span className="ui-flush-text min-w-0 flex-1 truncate !px-0">
                {table.displayName || '—'}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-7 w-7 flex-shrink-0 text-text-muted hover:bg-accent-muted hover:text-accent disabled:opacity-40"
                disabled={!canLocate}
                title={t('cloudDatasource.ds.locateTable')}
                aria-label={t('cloudDatasource.ds.locateTable')}
                data-testid="cloud-datasource-locate-table"
                onClick={() =>
                  navigateToDataElement({
                    kind: table.kind === 'result' ? 'result_table' : 'raw_table',
                    id: table.tableId,
                    returnTab: 'cloud_space',
                  })
                }
              >
                <Locate className="h-3.5 w-3.5" />
              </Button>
            </div>
          </Row>
          {pending && (
            <>
              <Row label={t('cloudDatasource.ds.reportName')}>
                <div className="flex min-h-[35px] items-center px-1.5 py-1">
                  <input
                    value={reportName}
                    onChange={(event) => {
                      setReportName(event.target.value);
                      setNameError(null);
                    }}
                    className={cn(
                      flushInputClass,
                      'cloud-datasource-pending-name min-h-[27px] w-full rounded-sm border border-dashed border-error bg-transparent px-2 text-[12.5px] text-text-primary',
                      'focus:border-error focus:outline-none focus:ring-2 focus:ring-error/40'
                    )}
                    aria-invalid={nameError ? true : undefined}
                    aria-describedby={
                      nameError
                        ? 'cloud-datasource-report-name-error cloud-datasource-report-name-hint'
                        : 'cloud-datasource-report-name-hint'
                    }
                    data-testid="cloud-datasource-report-name"
                  />
                </div>
              </Row>
              {nameError && (
                <div
                  id="cloud-datasource-report-name-error"
                  className="px-3 py-1 text-[12px] text-error"
                  role="alert"
                >
                  {nameError}
                </div>
              )}
              <div
                id="cloud-datasource-report-name-hint"
                data-testid="cloud-datasource-pending-name-hint"
                className="px-3 py-2 text-[12px] text-error"
              >
                {t('cloudDatasource.ds.confirmNameHint')}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
