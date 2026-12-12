import type { SessionSearchMatch } from '../../shared/contracts';
import {
  buildMatchSnippet,
  extractPlainTextFromStoredContent,
} from '../../shared/session-search-utils';
import type { DatabaseInstance } from '../db/database';

const DEFAULT_SEARCH_LIMIT = 40;
const MAX_SEARCH_LIMIT = 100;
const MAX_CANDIDATE_MESSAGES = 300;

function escapeSqlLikePattern(input: string): string {
  return input.replace(/[\\%_]/g, '\\$&');
}

export function searchSessionsInDatabase(
  db: DatabaseInstance,
  rawQuery: string,
  requestedLimit = DEFAULT_SEARCH_LIMIT
): SessionSearchMatch[] {
  const normalizedQuery = rawQuery.trim().toLowerCase();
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
       ORDER BY s.updated_at DESC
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

  const messageRows = db
    .prepare(
      `SELECT session_id, content, timestamp
       FROM messages
       WHERE role IN ('user', 'assistant')
         AND LOWER(content) LIKE ? ESCAPE '\\'
       ORDER BY timestamp DESC
       LIMIT ?`
    )
    .all(likePattern, MAX_CANDIDATE_MESSAGES) as Array<{
    session_id: string;
    content: string;
    timestamp: number;
  }>;

  for (const row of messageRows) {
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

    if (matchesBySession.size >= limit && titleRows.length >= limit) {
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
