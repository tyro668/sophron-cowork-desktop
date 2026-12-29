import { it, expect } from 'vitest';
import { validateIpcArgs } from '../../src/shared/contracts/ipc/validate';
import { IPC_INPUT_SCHEMAS } from '../../src/shared/contracts/ipc/schemas';
const list = (q: unknown) =>
  validateIpcArgs('automation.runs.list', IPC_INPUT_SCHEMAS['automation.runs.list'], ['job', q]);
it.each([
  { limit: 0 },
  { limit: 201 },
  { offset: -1 },
  { beforeOrder: -1 },
  { since: NaN },
  { limit: 10.5 },
  { raw: 'path' },
  { status: 'done' },
  { locale: 'xx' },
  { includeQueued: 1 },
])('rejects an invalid run query: %j', (q) => {
  expect(() => list(q)).toThrow();
});
it('accepts a scoped log cursor and business filter', () => {
  const q = {
    limit: 100,
    status: 'failed',
    beforeOrder: 32,
    since: 30,
    summary: 'field',
    locale: 'en',
  };
  expect(list(q)).toEqual(['job', q]);
});
