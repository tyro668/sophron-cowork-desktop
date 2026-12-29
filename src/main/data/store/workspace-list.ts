import type { DataDeleteTarget, DataGroupScope } from '../../../shared/contracts';
import type { DataStoreContext } from './data-store-context';
import { resultTableConfigPredicateSql, storedRawTableSourceKindSql } from './data-store-records';

export function workspaceSearch(text = '') {
  const query = text.trim().toLowerCase();
  return { query, like: `%${query.replace(/[%_\\]/g, '\\$&')}%` };
}

// The page, count, group rank and confirmation must describe the same set.
// Aliases are static SQL identifiers, never derived from IPC input.
export function workspaceFilter(scope: DataGroupScope, alias: 'd' | 't' | '' = '') {
  const p = alias ? `${alias}.` : '';
  const field = scope === 'result' ? 'table_name' : 'source_path';
  const text = `($query = '' OR lower(${p}name) LIKE $like ESCAPE '\\'
    OR lower(${p}${field}) LIKE $like ESCAPE '\\')`;
  return `${text} AND ${workspaceKind(scope, alias)}`;
}
function workspaceKind(scope: DataGroupScope, alias = '') {
  if (scope === 'pipeline') return '1';
  return scope === 'result'
    ? resultTableConfigPredicateSql(alias)
    : `${storedRawTableSourceKindSql(alias)} <> 'output'`;
}
export function workspaceTable(scope: DataGroupScope) {
  return scope === 'pipeline' ? 'data_pipelines' : 'data_raw_tables';
}

/** Re-check inside the writer lock. Never replace a stale target with a new match. */
export async function matchesDeleteTarget(
  ctx: DataStoreContext,
  id: string,
  pipeline: boolean,
  target: DataDeleteTarget
) {
  if (target.id !== id || (target.scope === 'pipeline') !== pipeline) return false;
  const rows = await ctx.metaQueryRows(
    `SELECT 1 FROM ${workspaceTable(target.scope)}
 WHERE id=$id AND created_at=$created AND updated_at=$updated AND name=$name AND ${workspaceKind(target.scope)}`,
    { id, created: target.createdAt, updated: target.updatedAt, name: target.name }
  );
  return rows.length === 1;
}
