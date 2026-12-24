import { v4, v5 } from 'uuid';
import type {
  DataRawTableConfig,
  DataRawTableNormalizerArtifactVersion as Version,
} from '../../../shared/contracts';

// Local UX only: these receipts are neither execution consent nor a sandbox decision.
// Use opaque identifiers. Never write paths, prompts, code, diagnostics or rows to storage.
const fingerprint = (value: unknown) =>
  v5(
    JSON.stringify(value, (_, item) =>
      item && typeof item === 'object' && !Array.isArray(item)
        ? Object.fromEntries(
            Object.keys(item)
              .sort()
              .map((key) => [key, item[key]])
          )
        : item
    ),
    v5.URL
  );

export function previewScope(
  path: string,
  kind: string,
  config: DataRawTableConfig,
  version?: Version
) {
  const { dataProcessing, ...source } = config;
  const active = dataProcessing?.strategy === 'customize' ? dataProcessing : undefined;
  const current = !version || version.id === active?.artifactVersionId;
  // Published status is a lifecycle label, not an input. A repair can rewrite a draft
  // in place, so the version id alone does not identify the program.
  return fingerprint({
    path,
    kind,
    source,
    artifact: version?.artifactId ?? active?.artifactId,
    rule: current ? active?.rulePrompt : version.rulePrompt,
    tree: version?.fileTreeHash ?? active?.fileTreeHash,
    runtime: version?.runtime ?? active?.runtime,
    entry: version?.entrypoint ?? active?.entrypoint,
    dependencies: version?.dependencyLockHash ?? active?.dependencyLockHash,
    prepare: version?.dependencyPrepare ?? active?.dependencyPrepare,
  });
}
export type CheckStatus = 'checking' | 'denied' | 'failed' | 'passed';
export type CheckBlock = Exclude<CheckStatus, 'passed'> | 'changed' | 'storage';
export type CheckTicket = { scope: string; attempt: string };
export function previewJournal(
  table: string,
  version: string,
  storage: () => Pick<Storage, 'getItem' | 'setItem'> = () => window.localStorage
) {
  const key = `jiusi.raw-check.v1:${fingerprint([table, version])}`;
  function read(): (CheckTicket & { status: CheckStatus }) | null {
    const text = storage().getItem(key);
    if (text === null) return null;
    const record = JSON.parse(text);
    if (
      typeof record?.scope !== 'string' ||
      typeof record.attempt !== 'string' ||
      !['checking', 'denied', 'failed', 'passed'].includes(record.status)
    )
      throw Error('Invalid preview receipt');
    return record;
  }
  function write(ticket: CheckTicket, status: CheckStatus) {
    try {
      storage().setItem(key, JSON.stringify({ ...ticket, status }));
      return true;
    } catch {
      return false;
    }
  }
  return {
    block(scope: string): CheckBlock | undefined {
      try {
        const record = read();
        if (!record) return undefined; // No history: preserve existing drafts' workflow.
        if (record.status !== 'passed') return record.status;
        return record.scope === scope ? undefined : 'changed';
      } catch {
        return 'storage';
      }
    },
    start(scope: string, status: Exclude<CheckStatus, 'passed'> = 'checking') {
      const ticket = { scope, attempt: v4() };
      return write(ticket, status) ? ticket : null;
    },
    finish(ticket: CheckTicket, status: Exclude<CheckStatus, 'checking'>) {
      try {
        const record = read();
        return (
          record?.status === 'checking' &&
          record.attempt === ticket.attempt &&
          record.scope === ticket.scope &&
          write(ticket, status)
        );
      } catch {
        return false;
      }
    },
  };
}
