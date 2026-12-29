import { it, expect } from 'vitest';
import { openDatabase } from '../src/main/db/database';
import { searchSessionsInDatabase as search } from '../src/main/session/session-search';
import {
  buildMatchSnippet,
  extractPlainTextFromStoredContent,
} from '../src/shared/session-search-utils';
for (const [name, parts, q] of [
  ['only displayed text', ['text'], 'text'],
  ['plain phrase', ['code 123'], 'code 123'],
  ['embedded quotes', ['货号"示例"甲'], '货号"示例"甲'],
  ['embedded backslash', ['目录\\明细'], '目录\\明细'],
] as const) {
  it('visible text ' + name, () => {
    const db = openDatabase(':memory:');
    const raw = db.raw;
    try {
      const put = raw.prepare(
        'INSERT INTO sessions(id,title,created_at,updated_at) VALUES(?,?,1,1)'
      );
      put.run('match', 'A');
      put.run('other', 'B');
      const msg = raw.prepare(
        `INSERT INTO messages(id,session_id,role,content,timestamp) values(?,?,'user',?,?)`
      );
      const content = JSON.stringify(parts.map((text) => ({ type: 'text', text })));
      msg.run('a', 'match', content, 1);
      const visible = extractPlainTextFromStoredContent(content);
      const expected = buildMatchSnippet(visible, q.toLowerCase());
      expect(expected).toBeTruthy();
      const first = search(db, q, 40).map((r) => r.sessionId);
      if (q === 'text')
        for (let i = 0; i < 300; i++)
          msg.run(`x${i}`, 'other', JSON.stringify([{ type: 'text', text: `样例${i}` }]), i + 2);
      const after = search(db, q, 40).map((r) => r.sessionId);
      expect(first).toEqual(['match']);
      expect(after).toEqual(['match']);
    } finally {
      db.close();
    }
  });
}

it('applies the limit after distinct sessions, not after 300 rows from the noisy one', () => {
  const db = openDatabase(':memory:');
  try {
    const insert = db.prepare(
      `INSERT INTO messages(id,session_id,role,content,timestamp) VALUES (?,?,'assistant',?,?)`
    );
    for (const id of ['s0', 's1'])
      db.prepare('INSERT INTO sessions(id,title,created_at,updated_at) VALUES (?,?,1,1)').run(
        id,
        id
      );
    for (let i = 0; i <= 301; i++)
      insert.run(`m${i}`, i ? 's1' : 's0', JSON.stringify(`item ${i}`), i);
    expect(search(db, 'item', 2).map((x) => [x.sessionId, x.snippet])).toEqual([
      ['s1', 'item 301'],
      ['s0', 'item 0'],
    ]);
  } finally {
    db.close();
  }
});

it('keeps older, edited and unindexed visible text searchable, not tool data or removed messages', () => {
  const db = openDatabase(':memory:');
  const raw = db.raw;
  try {
    raw.exec(
      `INSERT INTO sessions(id,title,created_at,updated_at) VALUES('s','test',0,0),('bg','other',0,0)`
    );
    const put = raw.prepare(
      `INSERT INTO messages(id,session_id,role,content,timestamp) VALUES(?,?,?,?,?)`
    );
    put.run(
      'orig',
      's',
      'assistant',
      JSON.stringify([
        { type: 'text', text: 'a"B  c\\D' },
        { type: 'image', data: 'hidden image text' },
      ]),
      1
    );
    for (let i = 0; i < 301; i++) put.run(`m${i}`, 'bg', 'user', 'abc', i + 2);
    const hits = (q: string) => search(db, q).map((x) => x.sessionId);
    expect(hits('a"B c\\D')).toEqual(['s']);
    expect(hits('hidden image')).toEqual([]);
    raw.prepare(`UPDATE messages SET content=? WHERE id='orig'`).run('updated text');
    expect(hits('a"B')).toEqual([]);
    expect(hits('updated')).toEqual(['s']);
    raw.exec(`VACUUM`);
    expect(hits('updated')).toEqual(['s']);
    raw.exec(`UPDATE messages SET role='tool' WHERE id='orig'`);
    expect(hits('updated')).toEqual([]);
    raw.exec(`UPDATE messages SET role='user' WHERE id='orig'`);
    expect(hits('updated')).toEqual(['s']);
    raw.exec(`DELETE FROM sessions WHERE id='s'`);
    expect(hits('updated')).toEqual([]);
    expect(
      raw.prepare(`SELECT count(*) n FROM message_search WHERE message_search MATCH 'upd'`).get()
    ).toEqual({ n: 0 });
  } finally {
    db.close();
  }
});

it('verifies short Han terms (including JSON escapes) and rare suffixes after the recent window', () => {
  const db = openDatabase(':memory:');
  try {
    const raw = db.raw;
    raw.exec(
      `INSERT INTO sessions(id,title,created_at,updated_at) VALUES('s','test',0,0),('bg','other',0,0)`
    );
    const put = raw.prepare(
      `INSERT INTO messages(id,session_id,role,content,timestamp) VALUES(?,?,'user',?,?)`
    );
    put.run('a', 's', '[{"type":"text","text":"到\\u676d\\u5dde市 Sales SummaryXYZ"}]', 1);
    for (let i = 0; i < 300; i++)
      put.run(
        'b' + i,
        'bg',
        JSON.stringify([
          { type: 'text', text: 'Sales Summary 2026' },
          { type: 'tool_use', text: '杭州 Sales SummaryXYZ' },
        ]),
        i + 2
      );
    for (const q of ['杭', '杭州', 'Sales SummaryXYZ', '州市 Sales SummaryXYZ', '到杭州', '市 S'])
      expect(search(db, q).map((x) => x.sessionId)).toEqual(['s']);
    expect(search(db, 'Sales SummaryQ')).toEqual([]);
  } finally {
    db.close();
  }
});
