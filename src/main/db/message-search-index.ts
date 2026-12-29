import type Database from 'better-sqlite3';
import {
  extractPlainTextFromStoredContent,
  searchableTrigrams,
} from '../../shared/session-search-utils';

// FTS indexes only displayed text. Never duplicate the original JSON or the
// contents of tool / image blocks. Use an explicit integer key: messages.rowid
// is not stable across VACUUM. Pending pre-upgrade rows remain searchable.
export function installMessageSearchIndex(db: Database.Database) {
  db.exec(`
 CREATE INDEX IF NOT EXISTS idx_visible_messages_by_time ON messages(timestamp DESC) WHERE role IN ('user','assistant');
 CREATE TABLE IF NOT EXISTS message_search_keys (
   seq INTEGER PRIMARY KEY, message_id TEXT NOT NULL UNIQUE REFERENCES messages(id) ON DELETE CASCADE,
   pending INTEGER NOT NULL DEFAULT 0
 );
 CREATE INDEX IF NOT EXISTS message_search_pending ON message_search_keys(pending) WHERE pending=1;
 INSERT INTO message_search_keys(message_id,pending) SELECT id,1 FROM messages WHERE role IN ('user','assistant') ON CONFLICT(message_id) DO NOTHING;
 CREATE VIRTUAL TABLE IF NOT EXISTS message_search USING fts5(body,content='',contentless_delete=1,detail=none,tokenize='trigram case_sensitive 1');
 CREATE TRIGGER IF NOT EXISTS message_search_remove AFTER DELETE ON message_search_keys WHEN old.pending=0 BEGIN
    DELETE FROM message_search WHERE rowid=old.seq;
 END;
 CREATE TRIGGER IF NOT EXISTS message_search_insert AFTER INSERT ON messages WHEN new.role IN ('user','assistant') BEGIN
    INSERT INTO message_search_keys(message_id) VALUES(new.id);
    INSERT INTO message_search(rowid,body) VALUES(last_insert_rowid(),visible_text(new.content));
 END;
 CREATE TRIGGER IF NOT EXISTS message_search_update AFTER UPDATE OF role,content ON messages BEGIN
    DELETE FROM message_search_keys WHERE message_id=old.id;
    INSERT INTO message_search_keys(message_id) SELECT new.id WHERE new.role IN ('user','assistant');
    INSERT INTO message_search(rowid,body) SELECT seq,visible_text(new.content) FROM message_search_keys WHERE message_id=new.id;
 END;
 CREATE TRIGGER IF NOT EXISTS message_search_delete AFTER DELETE ON messages BEGIN
    DELETE FROM message_search_keys WHERE message_id=old.id;
 END;
 `);
}

export function registerSearchText(db: Database.Database) {
  db.function('visible_text', { deterministic: true }, (content: string) =>
    searchableTrigrams(
      extractPlainTextFromStoredContent(content)
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase()
        .replaceAll('\0', ' ')
    )
  );
}

/** Never parse the entire pre-upgrade message history during app startup. */
export function backfillSearchBatch(db: Database.Database) {
  return db.transaction(() => {
    const rows = db
      .prepare(`SELECT seq FROM message_search_keys WHERE pending=1 ORDER BY seq LIMIT 32`)
      .all() as { seq: number }[];
    if (!rows.length) return false;
    const last = rows[rows.length - 1].seq;
    db.prepare(
      `INSERT INTO message_search(rowid,body)
 SELECT k.seq,visible_text(m.content) FROM message_search_keys k JOIN messages m ON m.id=k.message_id
 WHERE k.pending=1 AND k.seq<=?`
    ).run(last);
    db.prepare(`UPDATE message_search_keys SET pending=0 WHERE pending=1 AND seq<=?`).run(last);
    return true;
  })();
}
