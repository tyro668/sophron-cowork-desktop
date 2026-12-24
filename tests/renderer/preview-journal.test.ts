import { expect, it } from 'vitest';
import {
  previewScope,
  previewJournal,
} from '../../src/renderer/components/data-view/preview-checks';
import type { DataRawTableConfig } from '../../src/shared/contracts';
const config = {
  sourceKind: 'excel',
  sheetNames: ['east', 'west'],
  headerRow: 1,
  dataProcessing: {
    strategy: 'customize',
    artifactId: 'a',
    artifactVersionId: 'v1',
    rulePrompt: 'monthly totals',
    fileTreeHash: 'tree',
  },
} as const;
const scope = (patch: Record<string, unknown> = {}, file = '/finance/raw.xlsx') =>
  previewScope(file, 'excel', { ...config, ...patch } as unknown as DataRawTableConfig);
const get = () => {
  const m = new Map<string, string>();
  const j = (id = 'monthly', version = 'v1') =>
    previewJournal(id, version, () => ({
      getItem: (k) => m.get(k) ?? null,
      setItem: (k, v) => {
        m.set(k, v);
      },
    }));
  return { j, m };
};
it.each(['denied', 'failed', 'checking'] as const)(
  'W02 %s 只影响同一表同一版本；迟到响应不能覆盖新状态',
  (reason) => {
    const { j, m } = get();
    const prev = j().start(scope())!;
    const now = j().start(scope(), reason)!;
    expect(j().block(scope())).toBe(reason);
    expect(j('other').block(scope())).toBeUndefined();
    expect(j('monthly', 'v2').block(scope())).toBeUndefined();
    expect(j().finish(prev, 'passed')).toBe(false);
    expect(j().block(scope({}, '/other'))).toBe(reason);
    const retry = j().start(scope())!;
    expect(j().finish(retry, 'passed')).toBe(true);
    expect(j().finish(now, 'failed')).toBe(false);
    expect(j().block(scope())).toBeUndefined();
    expect(JSON.stringify([...m])).not.toMatch(/monthly|finance|tree|west|totals|v1"/);
  }
);
it.each([
  ['path', scope({}, '/other')],
  ['header', scope({ headerRow: 2 })],
  ['sheet order', scope({ sheetNames: ['west', 'east'] })],
  ['rule', scope({ dataProcessing: { ...config.dataProcessing, rulePrompt: 'sum' } })],
  ['files', scope({ dataProcessing: { ...config.dataProcessing, fileTreeHash: 'fixed' } })],
  ['deps', scope({ dataProcessing: { ...config.dataProcessing, dependencyLockHash: 'v3' } })],
])('W03 %s 更新需重验，状态和对象键顺序不是输入', (_, changed) => {
  const { j } = get();
  const ticket = j().start(scope())!;
  expect(j().finish(ticket, 'passed')).toBe(true);
  expect(j().block(changed)).toBe('changed');
  expect(
    j().block(
      scope({ dataProcessing: { artifactVersionStatus: 'published', ...config.dataProcessing } })
    )
  ).toBeUndefined();
});
it('W04 存储损坏可由重新验证替换，不可用时不予放行', () => {
  const { m, j } = get();
  j().start(scope());
  m.forEach((_, k) => m.set(k, '!'));
  expect(j().block(scope())).toBe('storage');
  const ticket = j().start(scope())!;
  expect(j().finish(ticket, 'passed')).toBe(true);
  const unavailable = previewJournal('t', 'v', () => {
    throw Error('disk');
  });
  expect(unavailable.block(scope())).toBe('storage');
  expect(unavailable.start(scope())).toBeNull();
});
