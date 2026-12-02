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
