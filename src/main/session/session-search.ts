import type { SessionSearchMatch } from '../../shared/contracts';
import {
  searchableTrigrams,
  buildMatchSnippet,
  extractPlainTextFromStoredContent,
} from '../../shared/session-search-utils';

const DEFAULT_SEARCH_LIMIT = 40;
const MAX_SEARCH_LIMIT = 100;
interface SearchReader {
  prepare(sql: string): {
    all(...params: (string | number)[]): unknown[];
    iterate(...params: (string | number)[]): Iterable<unknown>;
  };
}

function escapeSqlLikePattern(input: string): string {
  return input.replace(/[\\%_]/g, '\\$&');
}

export function searchSessionsInDatabase(
  db: SearchReader,
  rawQuery: string,
  requestedLimit = DEFAULT_SEARCH_LIMIT
): SessionSearchMatch[] {
  const normalizedQuery = rawQuery.trim().replace(/\s+/g, ' ').toLowerCase();
  if (!normalizedQuery) {
    return [];
  }

  const limit = Math.max(1, Math.min(MAX_SEARCH_LIMIT, Math.trunc(requestedLimit)));
  const likePattern = `%${escapeSqlLikePattern(normalizedQuery)}%`;
  const matchesBySession = new Map<string, SessionSearchMatch>();

  const titleRows = db
    .prepare(
      `SELECT s.id, s.updated_at
       FROM sessions s
       LEFT JOIN projects p ON p.id = s.project_id
       WHERE LOWER(s.title) LIKE ? ESCAPE '\\'
          OR LOWER(COALESCE(p.name, '')) LIKE ? ESCAPE '\\'
          OR LOWER(COALESCE(s.cwd, '')) LIKE ? ESCAPE '\\'
       ORDER BY s.updated_at DESC,s.id
       LIMIT ?`
    )
    .all(likePattern, likePattern, likePattern, limit) as Array<{
    id: string;
    updated_at: number;
  }>;

  for (const row of titleRows) {
    matchesBySession.set(row.id, {
      sessionId: row.id,
      matchedIn: 'title',
      matchedAt: row.updated_at,
    });
  }

  // Avoid scanning a ubiquitous posting list when a small workspace already
  // has its newest snippet for every session. Count only up to our limit.
  const sessionLimit = db.prepare('SELECT id FROM sessions LIMIT ?').all(limit).length;
  let snippets = 0;
  for (const row of messageCandidates(db, normalizedQuery)) {
    const existing = matchesBySession.get(row.session_id);
    if (existing?.snippet) {
      continue;
    }

    const plainText = extractPlainTextFromStoredContent(row.content);
    const snippet = buildMatchSnippet(plainText, normalizedQuery);
    if (!snippet) {
      continue;
    }

    if (existing) {
      existing.snippet = snippet;
    } else {
      matchesBySession.set(row.session_id, {
        sessionId: row.session_id,
        snippet,
        matchedIn: 'message',
        matchedAt: row.timestamp,
      });
    }

    if (++snippets >= sessionLimit || matchesBySession.size >= limit) {
      break;
    }
  }

  return Array.from(matchesBySession.values())
    .sort((a, b) => {
      if (a.matchedIn !== b.matchedIn) {
        return a.matchedIn === 'title' ? -1 : 1;
      }
      return b.matchedAt - a.matchedAt;
    })
    .slice(0, limit);
}

interface MessageCandidate {
  session_id: string;
  content: string;
  timestamp: number;
}

// First yield a small recent prefix directly from the time index. A ubiquitous
// term can then finish without materializing and sorting its entire posting list.
// Trigrams only narrow candidates: always verify against the exact displayed text.
function* messageCandidates(db: SearchReader, query: string): Generator<MessageCandidate> {
  const chars = Array.from(searchableTrigrams(query));
  const indexed =
    chars.length >= 3 &&
    !query.includes('\0') &&
    db.prepare("SELECT 1 FROM sqlite_master WHERE name='message_search'").all().length > 0;
  const select = `SELECT session_id,content,timestamp FROM messages WHERE role IN ('user','assistant')`;
  const order = ` ORDER BY timestamp DESC,rowid ASC`;
  const recent = db.prepare(select + order + (indexed ? ' LIMIT 128' : ''));
  let count = 0;
  for (const row of recent.iterate()) {
    count++;
    yield row as MessageCandidate;
  }
  if (!indexed || count < 128) return;
  const filter = ` AND id IN (
 SELECT k.message_id FROM message_search JOIN message_search_keys k ON k.seq=message_search.rowid WHERE message_search MATCH ?
 UNION ALL SELECT message_id FROM message_search_keys WHERE pending=1)`;
  // detail=none accepts individual trigrams, not phrases. Include the end
  // of the query as well so a common prefix cannot force a full scan.
  const grams = new Set<string>();
  for (let i = 0; i <= Math.min(chars.length - 3, 7); i++)
    grams.add(chars.slice(i, i + 3).join(''));
  grams.add(chars.slice(-3).join(''));
  const term = [...grams].map((g) => '"' + g.replaceAll('"', '""') + '"').join(' AND ');
  yield* db.prepare(select + filter + order).iterate(term) as Iterable<MessageCandidate>;
}
