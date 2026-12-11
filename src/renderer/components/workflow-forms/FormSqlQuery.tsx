import { useCallback, useMemo, useRef, useState } from 'react';
import { AlignLeft, CircleAlert, CircleCheck, CornerDownLeft, Search, Table2 } from 'lucide-react';
import type { OperatorFormProps } from './types';
import { useFormTranslation } from '../../hooks/useFormTranslation';
import { useUpdateConfig } from '../../hooks/useUpdateConfig';
import { DEFAULT_SQL_QUERY, formatSqlQuery } from '../../../shared/sql-query';
import { pillSecondaryClass } from '../ui/pill-styles';
import { DataTypeIcon } from './shared/DataTypeIcon';
import { SqlQueryEditor, type SqlQueryEditorHandle } from './sql-query/SqlQueryEditor';
import { validateSqlText } from './sql-query/sqlLint';

export default function FormSqlQuery({
  node,
  fieldCompletions,
  fieldTypes,
  onNodeChange,
}: OperatorFormProps) {
  const tr = useFormTranslation('sqlQuery');
  const updateConfig = useUpdateConfig(onNodeChange);
  const editorRef = useRef<SqlQueryEditorHandle>(null);
  const [search, setSearch] = useState('');

  const sql = typeof node.config.sql === 'string' ? node.config.sql : DEFAULT_SQL_QUERY;
  // Validation result is always visible (it used to flash for 3s after a click).
  const status = useMemo(() => validateSqlText(sql), [sql]);

  const typeByName = useMemo(
    () => new Map((fieldTypes ?? []).map((column) => [column.name, column.type])),
    [fieldTypes]
  );
  const filteredFields = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return fieldCompletions;
    return fieldCompletions.filter((field) => field.toLowerCase().includes(query));
  }, [fieldCompletions, search]);

  const onChange = useCallback(
    (next: string) => updateConfig((config) => ({ ...config, sql: next })),
    [updateConfig]
  );
  const insertField = useCallback((field: string) => {
    editorRef.current?.insertText(`"${field.replace(/"/g, '""')}"`);
  }, []);
  const insertKeyword = useCallback((keyword: string) => {
    editorRef.current?.insertText(keyword);
  }, []);
  const formatSql = useCallback(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const formatted = formatSqlQuery(editor.getValue());
    if (formatted !== editor.getValue()) editor.replaceAll(formatted);
  }, []);
  const validateSql = useCallback(() => {
    editorRef.current?.jumpToFirstError();
  }, []);

  return (
    <div className="flex h-full min-h-0 flex-col bg-background-secondary px-4 py-3">
      <div
        data-testid="sql-form-grid"
        className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-border-muted bg-surface shadow-soft"
      >
        <div className="flex min-h-0 flex-1 overflow-hidden">
          <div className="flex w-[220px] shrink-0 flex-col border-r border-border-subtle bg-surface">
            <div className="flex h-10 shrink-0 items-center justify-between border-b border-border-subtle px-3.5">
              <span className="text-[12.5px] font-semibold text-text-primary">
                {tr('availableData')}
              </span>
            </div>

            <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-hidden p-2.5">
              <div className="shrink-0 space-y-1">
                <div className="px-1.5 text-[11px] font-semibold text-text-muted">
                  {tr('rawTable')}
                </div>
                <button
                  type="button"
                  onClick={() => insertKeyword('input')}
                  title={tr('insertKeyword', { name: 'input' })}
                  className="flex h-8 w-full items-center gap-2 rounded-xl bg-accent-muted px-2.5 text-left text-[12.5px] font-medium text-accent transition-colors hover:bg-accent/15"
                >
                  <Table2 className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate font-mono">input</span>
                  <span className="ml-auto inline-flex shrink-0 items-center gap-1 text-[11px] font-normal text-accent/80">
                    <CornerDownLeft className="h-3 w-3" />
                    {tr('insertShort')}
                  </span>
                </button>
              </div>

              <label className="flex h-8 shrink-0 items-center gap-2 rounded-xl border border-border-muted bg-surface-muted/50 px-2.5 transition-colors focus-within:border-accent focus-within:bg-surface focus-within:ring-2 focus-within:ring-accent/20">
                <Search className="h-3.5 w-3.5 shrink-0 text-text-muted" aria-hidden />
                <input
                  type="text"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder={tr('searchFields')}
                  aria-label={tr('searchFields')}
                  className="min-w-0 flex-1 bg-transparent text-[12px] text-text-primary outline-none placeholder:text-text-muted"
                />
              </label>

              <div className="flex min-h-0 flex-1 flex-col">
                <div className="mb-1 flex shrink-0 items-center justify-between px-1.5 text-[11px] font-semibold text-text-muted">
                  <span>{tr('fields')}</span>
                  <span className="font-normal tabular-nums">{fieldCompletions.length}</span>
                </div>
                <div className="fx-list min-h-0 flex-1 space-y-0.5 overflow-y-auto">
                  {filteredFields.map((field) => (
                    <button
                      key={field}
                      type="button"
                      onClick={() => insertField(field)}
                      title={tr('insertField', { name: field })}
                      className="group flex h-8 w-full cursor-pointer items-center gap-2 rounded-xl px-2.5 text-left text-[12.5px] text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary"
                    >
                      <DataTypeIcon type={typeByName.get(field)} className="shrink-0" />
                      <span className="min-w-0 flex-1 truncate">{field}</span>
                      <CornerDownLeft className="h-3 w-3 shrink-0 text-text-muted opacity-0 transition-opacity group-hover:opacity-100" />
                    </button>
                  ))}
                  {filteredFields.length === 0 ? (
                    <div className="px-2.5 py-2 text-[12px] text-text-muted">
                      {tr('noMatchingFields')}
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
          </div>

          <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface">
            <div className="flex h-10 shrink-0 items-center justify-between gap-3 border-b border-border-subtle bg-surface px-4">
              <div data-testid="sql-status" className="flex min-w-0 items-center gap-2">
                {status === 'ok' ? (
                  <>
                    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-success/10 px-2.5 py-0.5 text-[12px] font-medium text-success">
                      <CircleCheck className="h-3.5 w-3.5 shrink-0" />
                      <span>{tr('validatePassed')}</span>
                    </span>
                    <span className="truncate text-[12px] text-text-secondary">
                      {tr('validateOkDetail')}
                    </span>
                  </>
                ) : (
                  <span className="inline-flex min-w-0 items-center gap-1.5 rounded-full bg-error/10 px-2.5 py-0.5 text-[12px] font-medium text-error">
                    <CircleAlert className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">
                      {tr(status === 'invalid' ? 'invalid' : 'syntaxError')}
                    </span>
                  </span>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={formatSql}
                  className={`${pillSecondaryClass} h-7 px-3 text-[12px] shadow-none`}
                >
                  <AlignLeft className="h-3.5 w-3.5" />
                  {tr('format')}
                </button>
                <button
                  type="button"
                  onClick={validateSql}
                  className={`${pillSecondaryClass} h-7 px-3 text-[12px] shadow-none`}
                  title="Ctrl + Enter"
                >
                  <CircleCheck className="h-3.5 w-3.5" />
                  {tr('validate')}
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-hidden bg-surface">
              <SqlQueryEditor
                key={node.id}
                ref={editorRef}
                value={sql}
                onChange={onChange}
                fields={fieldCompletions}
                label={tr('query')}
                syntaxErrorLabel={tr('syntaxError')}
                onValidate={validateSql}
              />
            </div>
          </div>
        </div>

        <div className="flex h-7 shrink-0 items-center border-t border-border-subtle bg-surface-muted/40 px-4 text-[11.5px] text-text-secondary">
          <span className="truncate">{tr('statusLine')}</span>
        </div>
      </div>
    </div>
  );
}
