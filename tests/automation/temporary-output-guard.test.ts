import { expect, it } from 'vitest';
import { TemporaryOutputGuard } from '../../src/main/automation/temporary-output-guard';

function plan(edges: Record<string, string[]>) {
  const guard = new TemporaryOutputGuard(new Map(Object.entries(edges)));
  function action(id: string, type: string, config: Record<string, unknown>) {
    return guard.prepare({ id, type, config, enabled: true }, config);
  }
  return {
    trial: (id: string) => action(id, 'data.pipeline.run', { outputMode: 'temporary' })!,
    save: (id: string) => action(id, 'data.pipeline.run', { outputMode: 'persisted' })!,
    preview: (resultTableId: string) => action('read', 'data.result.preview', { resultTableId }),
    transform: (tableId: string) =>
      action('read', 'cloud.table.process', { source: { location: 'local', tableId } }),
  };
}

it('requires a receipt for each actual output, not just a planned write', () => {
  const g = plan({ trial: ['save'], save: ['read'] });
  g.trial('trial').onTemporaryTargets!(['X', 'Y']);
  const write = g.save('save');
  expect(() => write.assertResultReadable!('X')).toThrow('E_TEMPORARY_OUTPUT_READ');
  expect(() => g.preview('X')).toThrow('E_TEMPORARY_OUTPUT_READ');
  write.onCommittedTargets!(['X']);
  expect(() => g.preview('X')).not.toThrow();
  expect(() => g.preview('Y')).toThrow('E_TEMPORARY_OUTPUT_READ');
  expect(() => g.transform('Y')).toThrow('E_TEMPORARY_OUTPUT_READ');
  expect(() => g.transform('Z')).not.toThrow();
});

it('a sibling commit or a commit before a second trial never clears that reader', () => {
  const g = plan({ trial: ['save', 'sibling'], save: ['again'], again: ['read'] });
  g.trial('trial').onTemporaryTargets!(['X', 'Y']);
  g.save('save').onCommittedTargets!(['X']);
  g.trial('again').onTemporaryTargets!(['X']);
  g.save('sibling').onCommittedTargets!(['Y']);
  expect(() => g.preview('X')).toThrow('E_TEMPORARY_OUTPUT_READ');
  expect(() => g.preview('Y')).toThrow('E_TEMPORARY_OUTPUT_READ');
});
