import { automationClient } from '../../../features/automation/api/automation-client';
import { matchesRunSearch } from '../../../utils/check-summary';
import { getRunSortTime } from './listPanels';
import type { AutomationRunLogEntry } from './types';

export const logStatuses = ['all', 'succeeded', 'failed', 'running', 'cancelled'] as const;
export interface RunFilters {
  status: (typeof logStatuses)[number];
  query: string;
  days: string;
}
export const defaultRunFilters: RunFilters = { status: 'all', query: '', days: 'all' };

export function runMatcher({ status, query, days }: RunFilters, tr: (key: string) => string) {
  const search = query.trim().toLowerCase();
  const since = days === 'all' ? null : Date.now() - Number(days) * 86400000;
  return ({ run, automation }: AutomationRunLogEntry) =>
    (status === 'all' ||
      status === run.status ||
      (status === 'running' && run.status === 'queued')) &&
    (since === null || getRunSortTime(run) >= since) &&
    matchesRunSearch(automation.name, run.error, search, tr);
}

const previewSize = 20;
const pageSize = 100;

// listRuns applies status before pagination. Scan bounded pages for the same
// localized summaries the user sees, never raw diagnostics, paths or node IDs.
// Wall time can go backwards: an old date does not imply the next page is old.
export async function loadRunWindow(
  tasks: AutomationRunLogEntry['automation'][],
  filters: RunFilters,
  page: number,
  tr: (key: string) => string,
  current: () => boolean,
  locale: 'zh' | 'en' = 'en'
) {
  const preview = page === 1 && !filters.query.trim() && filters.days === 'all';
  const limit = pageSize * page;
  const taskLimit = preview ? previewSize : limit;
  const matches = runMatcher(filters, tr);
  const { status } = filters;
  const search = filters.query.trim().toLowerCase();
  const since =
    filters.days === 'all' ? undefined : Math.max(0, Date.now() - Number(filters.days) * 86400000);
  const entries = new Map<string, AutomationRunLogEntry>();
  // No task may contribute rows older than another task's first omitted
  // hit. Otherwise loading the next page inserts records into the middle.
  let newestOmitted = -Infinity;
  let hasMore = false;
  let nextTask = 0;
  async function worker() {
    while (current() && nextTask < tasks.length) {
      const { id, name } = tasks[nextTask++];
      let beforeOrder: number | undefined;
      let offset = 0;
      let count = 0;
      let lastId: string | undefined;
      while (current()) {
        // Probe only if the preview is exactly full. Deeper searches stop
        // after one extra match: lower matches cannot enter the merged page.
        const size = preview ? (offset ? 1 : previewSize) : pageSize;
        const rows = await automationClient.listRuns(id, {
          limit: size,
          ...(since !== undefined ? { since } : {}),
          ...(search && !name.toLowerCase().includes(search) ? { summary: search, locale } : {}),
          status,
          ...(beforeOrder !== undefined ? { beforeOrder } : offset ? { offset } : {}),
          ...(status === 'running' ? { includeQueued: true } : {}),
        });
        if (!current()) return;
        if (!rows.length) break;
        const tail = rows[rows.length - 1].id;
        if (tail === lastId) throw new Error(tr('schedule.runsLoadFailed'));
        lastId = tail;
        for (const run of rows) {
          const entry = { automation: { id, name }, run };
          if (entries.has(run.id) || !matches(entry)) continue;
          if (++count > taskLimit) {
            if (preview && Number.isSafeInteger(run.historyOrder))
              newestOmitted = Math.max(newestOmitted, run.historyOrder!);
            hasMore = true;
            break;
          }
          entries.set(run.id, entry);
        }
        if (rows.length < size || count > taskLimit) break;
        beforeOrder = rows[rows.length - 1].historyOrder;
        offset += rows.length;
      }
    }
  }
  // Avoid queuing one IPC request per task on each keystroke.
  await Promise.all(Array.from({ length: Math.min(4, tasks.length) }, worker));
  const merged = [...entries.values()];
  const ordered = merged.every(({ run }) => Number.isSafeInteger(run.historyOrder));
  merged.sort(({ run: a }, { run: b }) =>
    ordered ? b.historyOrder! - a.historyOrder! : getRunSortTime(b) - getRunSortTime(a)
  );
  const prefix =
    ordered && preview ? merged.filter(({ run }) => run.historyOrder! > newestOmitted) : merged;
  return { entries: prefix.slice(0, limit), hasMore: hasMore || merged.length > limit };
}
