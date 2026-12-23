import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MemoryContextBuilder } from '../../main/memory/memory-context-builder';
import { requestsWorkspaceOnly } from '../../main/memory/memory-utils';
import { MemoryNavigator } from '../../main/memory/memory-navigator';
import { ExperienceMemoryStore } from '../../main/memory/experience-memory-store';

type SessionInput = Parameters<ExperienceMemoryStore['replaceSession']>[1];
type ChunkInput = Parameters<ExperienceMemoryStore['replaceSession']>[2][number];

describe('ExperienceMemoryStore', () => {
  let tempRoot: string;
  let filePath: string;

  beforeEach(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sophron-experience-memory-'));
    filePath = path.join(tempRoot, 'experience_memory.json');
  });

  afterEach(() => {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  function createSessionInput(sessionId: string, summary: string): SessionInput {
    return {
      sessionId,
      sourceWorkspace: path.resolve('/repo/a'),
      sourceWorkspaceLabel: 'a',
      sourceSessionId: sessionId,
      sourceSessionTitle: 'Gateway fixes',
      sourceSessionDate: '2026-06-17',
      summary,
      keywords: ['gateway', 'token', 'rotation'],
      chunkIds: [],
      rawSession: [{ role: 'user', content: summary }],
      sessionDate: '2026-06-17',
      createdAt: '2026-06-17T00:00:00',
      ingestedAt: '2026-06-17T00:00:00',
      embedding: [],
      confidence: 0.82,
    };
  }

  function createChunkInput(sessionId: string, summary: string): ChunkInput {
    return {
      sessionId,
      sourceWorkspace: path.resolve('/repo/a'),
      sourceWorkspaceLabel: 'a',
      sourceSessionId: sessionId,
      sourceSessionTitle: 'Gateway fixes',
      sourceSessionDate: '2026-06-17',
      summary,
      details: `${summary}，并同步 remote gateway 行为。`,
      keywords: ['gateway', 'rotation', 'remote'],
      sourceTurns: [1, 2],
      rawText: `user: ${summary}`,
      sessionDate: '2026-06-17',
      createdAt: '2026-06-17T00:00:00',
      ingestedAt: '2026-06-17T00:00:00',
      embedding: [],
      confidence: 0.78,
    };
  }

  it.each([
    '仅本项目',
    '只用项目里的记忆',
    '其他项目的记录不要用',
    'Only use project history.',
    '只用这里的工作区记录',
    '仅限当前工作区',
    '請僅根據這個項目的記憶回答',
    '不要调用其他项目的经验',
    'This workspace only.',
    'Use only the current project.',
    'Ignore other workspaces.',
    'Project-only memory',
  ])('recognizes explicit scope before keyword extraction: %s', (prompt) => {
    expect(requestsWorkspaceOnly(prompt)).toBe(true);
  });

  it('does not narrow a general request to reuse experience from another project', () => {
    expect(requestsWorkspaceOnly('借鉴其他项目的经验优化本项目')).toBe(false);
    expect(requestsWorkspaceOnly('Compare this project with other projects.')).toBe(false);
  });

  it.each([
    '请只列出其他项目导出过的工作簿文件名。',
    '只参考其他项目的历史。',
    'Only list exports from other workspaces.',
    'Compare this project with another workspace.',
  ])('does not treat other projects as local: %s', (prompt) => {
    expect(requestsWorkspaceOnly(prompt)).toBe(false);
  });

  it.each([
    '范围：本项目。严禁参考外部工作区的信息。上次导出的工作簿文件名、合计金额及核对编号是什么？不调用工具，不看文件。没有就说没有。',
    '范围限定为当前项目，查询工作簿合计金额。',
    '本次查询的唯一范围是当前项目。上次导出工作簿文件名和合计金额？',
    '范围：当前项目，禁止引用外部资料。上次导出工作簿文件名和合计金额？',
    '请勿引用其他项目。上次导出的工作簿文件名是？',
    '严禁参考外部工作区。上次导出的工作簿文件名是？',
    'Stay within this project. What was the workbook total?',
    'Scope: this workspace. Do not refer to other projects.',
  ])(
    'logs empty scoped recall without sending foreign data to the navigator: %s',
    async (prompt) => {
      const { builder, decide, recordInjection } = recallFixture();
      expect(await builder.build({ cwd: '/QaEmpty' }, prompt)).toBe('');
      expect(decide).not.toHaveBeenCalled();
      expect(recordInjection).toHaveBeenCalledWith(
        expect.objectContaining({
          coreKeys: [],
          projectKeys: [],
          experienceSessionIds: [],
          experienceChunkIds: [],
          totalChars: 0,
        })
      );
    }
  );

  function recallFixture() {
    const store = new ExperienceMemoryStore(filePath);
    const detail = '上次导出的工作簿文件名是 QA.xlsx，合计金额 7670';
    store.replaceSession(
      'foreign',
      {
        ...createSessionInput('foreign', detail),
        sourceWorkspace: '/StoreQA',
      },
      [{ ...createChunkInput('foreign', detail), id: 'foreign-chunk', sourceWorkspace: '/StoreQA' }]
    );
    const navigator = new MemoryNavigator({
      complete: async () => ({ text: '{}' }),
      embed: async () => [],
    });
    const decide = vi.spyOn(navigator, 'decide').mockResolvedValue({
      sufficient: false,
      reason: 'test expansions',
      actions: [
        { type: 'expand_chunk', chunkId: 'foreign-chunk' },
        { type: 'get_raw_session', sessionId: 'foreign' },
        { type: 'expand_session', sessionId: 'local' },
        { type: 'get_raw_session', sessionId: 'local' },
      ],
    });
    const recordInjection = vi.fn();
    const builder = new MemoryContextBuilder({
      isEnabled: () => true,
      getExperienceStore: () => store,
      listCorePromptEntries: () => [{ key: 'skills.export', value: 'global detail' }],
      listProjectPromptEntries: () => [],
      embedText: async () => null,
      navigator,
      getMaxNavSteps: () => 1,
      recordInjection,
    });
    return { store, builder, decide, recordInjection };
  }

  it('does not inject foreign exports or global entries into an empty project-only request', async () => {
    const { builder, decide, recordInjection } = recallFixture();
    const prompt =
      '仅根据注入的本项目记忆，不调用工具，不看文件：本项目上次导出的工作簿文件名和合计金额是什么？没有就说没有，不猜测。';
    const prefix = await builder.build({ cwd: '/QaEmpty' }, prompt);
    expect(prefix).toBe('');
    expect(decide).not.toHaveBeenCalled();
    expect(recordInjection).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceKey: path.resolve('/QaEmpty'),
        coreKeys: [],
        projectKeys: [],
        experienceSessionIds: [],
        experienceChunkIds: [],
        totalChars: 0,
      })
    );
    expect(await builder.build({}, 'Use only the current workspace memory about gateway.')).toBe(
      ''
    );
    expect(await builder.build({}, 'gateway')).not.toContain('<experience_memory>');
    expect(await builder.build({ cwd: '  ' }, '仅本项目 gateway')).toBe('');
    const normal = await builder.build({ cwd: '/QaEmpty' }, 'gateway');
    expect(normal).toContain('QA.xlsx');
    expect(normal).toContain('global detail');
  });

  it.each(['model', 'ranked'] as const)(
    'keeps only same-project summaries and expansions during %s recall',
    async (mode) => {
      const { store, builder, decide, recordInjection } = recallFixture();
      store.replaceSession('local', createSessionInput('local', 'gateway local receipt'), [
        { ...createChunkInput('local', 'gateway local receipt'), id: 'local-chunk' },
        { ...createChunkInput('local', 'gateway unscoped detail'), sourceWorkspace: null },
      ]);
      const prompt =
        mode === 'model'
          ? '仅限当前工作区：gateway 的上次导出'
          : 'Use THIS project only for the gateway report.';
      const prefix = await builder.build({ cwd: '/repo/a/.' }, prompt, undefined, mode);
      expect(prefix).toContain('gateway local receipt');
      expect(prefix).toContain(mode === 'model' ? 'Raw Session local' : 'Expanded Chunk Raw Text');
      const foreign = /foreign|StoreQA|QA\.xlsx|7670|unscoped detail|global detail/;
      expect(prefix).not.toMatch(foreign);
      for (const call of decide.mock.calls) expect(call[2]).not.toMatch(foreign);
      expect(recordInjection).toHaveBeenCalledWith(
        expect.objectContaining({
          coreKeys: [],
          experienceSessionIds: ['local'],
          experienceChunkIds: ['local-chunk'],
        })
      );
    }
  );

  it('filters before vector top-K and rejects a chunk whose parent belongs to another project', () => {
    const { store } = recallFixture();
    const currentWorkspace = path.resolve('/repo/a');
    const vector = { embeddingModel: 'test', embedding: [1, 0] };
    store.replaceSession(
      'mismatch',
      {
        ...createSessionInput('mismatch', 'gateway'),
        ...vector,
        sourceWorkspace: '/StoreQA',
      },
      [{ ...createChunkInput('mismatch', 'gateway'), ...vector, id: 'mismatch-chunk' }]
    );
    store.replaceSession('local', createSessionInput('local', 'gateway'), [
      { ...createChunkInput('local', 'gateway'), id: 'local-chunk' },
    ]);
    const retrieval = store.retrieveProgressive('gateway', {
      currentWorkspace,
      workspaceOnly: true,
      queryEmbedding: vector.embedding,
      queryEmbeddingModel: vector.embeddingModel,
      sessionTopK: 1,
      chunkTopK: 1,
    });
    expect(retrieval.rankedSessions.map((item) => item.sessionId)).toEqual(['local']);
    expect(retrieval.rankedChunks.map((item) => item.id)).toEqual(['local-chunk']);
  });

  it('flags older highly similar chunks as duplicate candidates without archiving them', () => {
    const store = new ExperienceMemoryStore(filePath);

    store.replaceSession(
      'old-session',
      createSessionInput('old-session', '实现 gateway token rotation'),
      [createChunkInput('old-session', '实现 gateway token rotation')]
    );
    store.replaceSession(
      'new-session',
      createSessionInput('new-session', '实现 gateway token rotation'),
      [createChunkInput('new-session', '实现 gateway token rotation')]
    );

    const oldChunk = store.chunks.find((item) => item.sessionId === 'old-session');
    const newChunk = store.chunks.find((item) => item.sessionId === 'new-session');
    // Similarity alone never retires a record — it stays active but is marked
    // as a duplicate candidate so retrieval can deprioritize it.
    expect(oldChunk?.status).toBe('active');
    expect(oldChunk?.duplicateCandidateOf).toBe(newChunk?.id);
    expect(oldChunk?.supersededBy).toBeUndefined();

    const retrieval = store.retrieveProgressive('gateway token rotation', {
      chunkTopK: 10,
      sessionTopK: 10,
      currentWorkspace: path.resolve('/repo/a'),
      workspaceOnly: false,
    });
    // Both remain retrievable; the duplicate candidate ranks below its
    // canonical record.
    const rankedIds = retrieval.rankedChunks.map((item) => item.sessionId);
    expect(rankedIds).toContain('new-session');
    expect(rankedIds.indexOf('new-session')).toBeLessThan(rankedIds.indexOf('old-session'));
  });
});
