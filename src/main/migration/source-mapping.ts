import { readdir, stat } from 'node:fs/promises';
import { join, win32 } from 'node:path';
import type Database from 'better-sqlite3';
import type { SourceMatch } from '../../shared/contracts/migration';
import { verify } from './errors';

interface Source {
  id: string;
  source_path: string;
  source_kind: string;
  build_mode: string;
}

function readSources(db: Database.Database) {
  return db
    .prepare<[], Source>(
      `SELECT id,source_path,source_kind,build_mode FROM data_raw_sources
    WHERE source_kind IN ('excel','csv','folder') ORDER BY source_path,id`
    )
    .all();
}

function memberPath(target: string, key: string | null, mode: string) {
  if (mode !== 'folder_per_file') return target;
  const parts = key?.split(/[\\/]/);
  if (
    !parts?.length ||
    parts.some((part) => !part || part === '.' || part === '..' || part.includes(':'))
  )
    return;
  return join(target, ...parts);
}

// Only inspect the user-selected directory after an explicit post-restore request.
// Do not follow paths from the old computer or read file contents.
export async function matchSources(db: Database.Database, directory: string) {
  const entries = await readdir(directory, { withFileTypes: true });
  const byName = new Map(entries.map((entry) => [entry.name, entry]));
  const sources = readSources(db);
  const seen = new Map<string, Set<string>>();
  for (const { source_path: path } of sources) {
    const name = win32.basename(path);
    const locations = seen.get(name) ?? new Set<string>();
    locations.add(path);
    seen.set(name, locations);
  }
  const members = db.prepare<
    [string],
    { id: string; member_key: string | null; source_path: string }
  >('SELECT id,member_key,source_path FROM data_raw_tables WHERE source_id=? ORDER BY id');
  const matches: SourceMatch[] = [];
  const changes: {
    source: Source;
    target: string;
    tables: { id: string; before: string; after: string }[];
  }[] = [];
  for (const source of sources) {
    const before = source.source_path;
    const name = win32.basename(before);
    const entry = byName.get(name);
    const match: SourceMatch = { id: source.id, from: before, status: 'missing' };
    matches.push(match);
    if (!entry || !(source.source_kind === 'folder' ? entry.isDirectory() : entry.isFile()))
      continue;
    if ((seen.get(name)?.size ?? 0) > 1) {
      match.status = 'conflict';
      continue;
    }
    const target = join(directory, entry.name);
    if (target === before) {
      match.status = 'current';
      continue;
    }
    const rows = members.all(source.id);
    const tables = [];
    for (const row of rows) {
      const after = memberPath(target, row.member_key, source.build_mode);
      if (!after || (after !== target && !(await stat(after).catch(() => null))?.isFile())) break;
      tables.push({ id: row.id, before: row.source_path, after });
    }
    if (tables.length !== rows.length) continue;
    changes.push({ source, target, tables });
    match.status = 'matched';
    match.to = target;
  }
  return { matches, changes };
}

export function applySourceMapping(
  db: Database.Database,
  plan: Awaited<ReturnType<typeof matchSources>>
) {
  const source = db.prepare(
    'UPDATE data_raw_sources SET source_path=?,updated_at=max(updated_at+1,?) WHERE id=? AND source_path=?'
  );
  const table = db.prepare(
    'UPDATE data_raw_tables SET source_path=?,updated_at=max(updated_at+1,?) WHERE id=? AND source_id=? AND source_path=?'
  );
  const pipeline = db.prepare(
    'UPDATE data_pipelines SET source_path=? WHERE source_raw_table_id=? AND source_path=?'
  );
  const now = Date.now();
  db.transaction(() => {
    for (const change of plan.changes) {
      const { id, source_path } = change.source;
      verify(source.run(change.target, now, id, source_path).changes === 1, 'expired');
      for (const { id: tableId, before, after } of change.tables) {
        verify(table.run(after, now, tableId, id, before).changes === 1, 'expired');
        pipeline.run(after, tableId, before);
      }
    }
  }).immediate();
}
