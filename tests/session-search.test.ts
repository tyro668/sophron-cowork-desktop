import { describe, expect, it } from 'vitest';
import {
  buildMatchSnippet,
  extractPlainTextFromStoredContent,
} from '../src/shared/session-search-utils';
import { searchSessionsInDatabase } from '../src/main/session/session-search';
import type { DatabaseInstance } from '../src/main/db/database';

describe('session search utilities', () => {
  it('extracts only text blocks from stored JSON message content and ignores binary/image blocks', () => {
    const stored = JSON.stringify([
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'SECRETTOKEN' } },
      { type: 'text', text: '分析上个月华东区门店客单价变化趋势' },
    ]);

    const plain = extractPlainTextFromStoredContent(stored);
    expect(plain).toBe('分析上个月华东区门店客单价变化趋势');
    expect(plain).not.toContain('SECRETTOKEN');
  });

  it('builds a contextual snippet around a mid-paragraph keyword', () => {
    const text =
      '第一阶段先完成原始表导入、字段类型校验、缺失值清洗与统一口径对齐，第二阶段重点排查客单价异常波动的根因并输出可视化结论。';
    const snippet = buildMatchSnippet(text, '客单价异常波动');
    expect(snippet).toBeDefined();
    expect(snippet).toContain('客单价异常波动');
    expect(snippet!.startsWith('…')).toBe(true);
  });

  it('ranks title matches first and includes message-body matches from SQLite', () => {
    const mockDb = {
      prepare(sql: string) {
        return {
          iterate() {
            return this.all();
          },
          all: () => {
            if (sql.includes('FROM sessions')) {
              return [{ id: 's-title', updated_at: 100 }];
            }
            return [
              {
                session_id: 's-msg',
                content: JSON.stringify([{ type: 'text', text: '季度库存周转率预警分析结果' }]),
                timestamp: 200,
              },
            ];
          },
        };
      },
    } as unknown as DatabaseInstance;

    const results = searchSessionsInDatabase(mockDb, '库存周转率');
    expect(results).toEqual([
      { sessionId: 's-title', matchedIn: 'title', matchedAt: 100 },
      {
        sessionId: 's-msg',
        matchedIn: 'message',
        matchedAt: 200,
        snippet: '季度库存周转率预警分析结果',
      },
    ]);
  });
});

it('searches message text and joined project names with the current SQLite schema', async () => {
  const { default: Database } = await import('better-sqlite3');
  const db = new Database(':memory:');
  try {
    db.exec(`CREATE TABLE sessions (id TEXT, title TEXT, project_id TEXT, cwd TEXT, updated_at INTEGER);
      CREATE TABLE projects (id TEXT, name TEXT, updated_at INTEGER);
      CREATE TABLE messages (session_id TEXT, role TEXT, content TEXT, timestamp INTEGER);
      INSERT INTO projects VALUES ('p','Project-X', 10);
      INSERT INTO sessions VALUES ('s','title',NULL,NULL,1),('t','test','p',NULL,2);
      INSERT INTO messages VALUES ('s','user','[{"type":"text","text":"detail QA774 orders_1212.csv"}]',3);`);
    const search = (q: string) => searchSessionsInDatabase(db as unknown as DatabaseInstance, q);
    expect(search('orders_1212.csv')).toMatchObject([{ sessionId: 's', matchedIn: 'message' }]);
    expect(search('QA774')).toMatchObject([
      { sessionId: 's', matchedIn: 'message', snippet: 'detail QA774 orders_1212.csv' },
    ]);
    expect(search('Project-X')).toMatchObject([{ sessionId: 't', matchedIn: 'title' }]);
    expect(search('title')).toMatchObject([{ sessionId: 's' }]);
  } finally {
    db.close();
  }
});
