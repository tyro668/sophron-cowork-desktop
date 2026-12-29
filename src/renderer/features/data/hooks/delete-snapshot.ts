import type { DataDeleteTarget, DataGroupScope } from '../../../../shared/contracts';
import { dataClient } from '../api/data-client';
import type { DataActionsDeps } from './data-action-deps';

interface DeleteOptions extends Pick<DataActionsDeps, 'confirmDelete' | 't'> {
  scope: DataGroupScope;
  query: string;
  count: number;
  message: string;
  visible: Omit<DataDeleteTarget, 'scope'>[];
}

/** Capture once before confirmation; never keep querying a shrinking page zero. */
export async function deleteSnapshot({
  scope,
  query,
  count,
  message,
  visible,
  confirmDelete,
  t,
}: DeleteOptions) {
  const targets = await dataClient.listDeleteTargets({ scope, query });
  const byId = new Map(targets.map((row) => [row.id, row]));
  const changed = () => new Error(t('data.deleteSelectionChanged'));
  if (
    targets.length !== count ||
    byId.size !== count ||
    targets.some((item) => item.scope !== scope) ||
    visible.some((row) => {
      const target = byId.get(row.id);
      return (
        !target ||
        target.createdAt !== row.createdAt ||
        target.updatedAt !== row.updatedAt ||
        target.name !== row.name
      );
    })
  )
    throw changed();
  if (!(await confirmDelete({ message }))) return false;
  for (const item of targets) {
    const { success } =
      scope === 'pipeline'
        ? await dataClient.deletePipeline(item.id, item)
        : await dataClient.deleteRawTable(item.id, item);
    if (!success) throw changed();
  }
  return true;
}
