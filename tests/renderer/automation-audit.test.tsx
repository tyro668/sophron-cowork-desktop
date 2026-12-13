// @vitest-environment happy-dom
import { fireEvent, render, screen, waitFor, cleanup } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import i18n from './i18n-test';
import type { ComponentProps } from 'react';
import { SettingsSchedule } from '../../src/renderer/components/settings/SettingsSchedule';
import type { AutomationDetailView } from '../../src/renderer/components/settings/schedule/AutomationDetailView';
import type { AutomationListPanel } from '../../src/renderer/components/settings/schedule/listPanels';
import {
  missingSource,
  SessionReceipt,
} from '../../src/renderer/components/settings/schedule/run-feedback';
import { orderedRunNodes } from '../../src/renderer/components/data-view/data-pipelines/workflow/WorkflowRunLogsPanel';
import { useAppStore } from '../../src/renderer/store';
import type { AutomationCreateInput, Session } from '../../src/renderer/types';
import { showToast } from '../../src/renderer/utils/toast';

vi.mock('../../src/renderer/components/settings/schedule/types', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('../../src/renderer/components/settings/schedule/types')
  >()),
  isElectron: true,
}));
vi.mock('../../src/renderer/utils/toast', () => ({ showToast: vi.fn() }));
vi.mock('../../src/renderer/components/ConfirmDialog', () => ({
  useConfirmDialog: () => ({ confirm: vi.fn(() => false) }),
}));
vi.mock('../../src/renderer/features/data/api/data-pipeline-resources', () => ({
  loadDataPipelineResources: async () => ({ pipelines: [], rawTables: [], resultTables: [] }),
}));
vi.mock('../../src/renderer/components/settings/schedule/listPanels', () => ({
  AutomationListPanel: ({
    searchQuery,
    onSearchChange,
    onCreate,
  }: ComponentProps<typeof AutomationListPanel>) => (
    <>
      <input
        aria-label="query"
        value={searchQuery}
        onChange={(e) => onSearchChange(e.target.value)}
      />
      <button onClick={onCreate}>new</button>
    </>
  ),
  AutomationRunLogPanel: () => null,
  getRunSortTime: () => 0,
}));
vi.mock('../../src/renderer/components/settings/schedule/AutomationDetailView', () => ({
  AutomationDetailView: ({
    draft,
    onDraftChange,
    onSave,
    onBack,
    onRun,
    isDraftDirty,
    selectedAutomation,
  }: ComponentProps<typeof AutomationDetailView>) => (
    <>
      <span>
        {selectedAutomation?.id} {isDraftDirty ? 'edited' : 'clean'}
      </span>
      <input
        aria-label="title"
        value={draft.name}
        onChange={(e) =>
          onDraftChange({
            ...draft,
            name: e.target.value,
            actionGraph: {
              version: 1,
              nodes: [
                { id: 'one', enabled: true, type: 'conversation.run', config: { prompt: 'hello' } },
              ],
              edges: [],
            },
          })
        }
      />
      <button onClick={onSave}>save</button>
      <button onClick={onBack}>back</button>
      <button onClick={onRun}>run</button>
    </>
  ),
}));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
it('keeps the saved baseline outside search results, updates by id, and reports a failed run', async () => {
  const create = vi.fn(async (input: AutomationCreateInput) => ({ ...input, id: 'saved-id' }));
  const update = vi.fn(async (id: string, patch: Partial<AutomationCreateInput>) => ({
    ...create.mock.calls[0][0],
    ...patch,
    id,
  }));
  const list = vi.fn(async () => ({ automations: [], groupCounts: {} }));
  vi.stubGlobal('electronAPI', {
    automation: {
      list,
      create,
      update,
      listActionDefinitions: async () => [],
      groups: { list: async () => [] },
      runNow: async () => ({ id: 'failed-run', status: 'failed' }),
    },
  });
  render(<SettingsSchedule isActive />);
  fireEvent.change(screen.getByLabelText('query'), { target: { value: 'old' } });
  fireEvent.click(screen.getByText('new'));
  fireEvent.change(screen.getByLabelText('title'), { target: { value: 'different' } });
  fireEvent.click(screen.getByText('save'));
  await screen.findByText('saved-id clean');
  expect(list).toHaveBeenCalledWith(expect.objectContaining({ query: 'old' }));
  fireEvent.change(screen.getByLabelText('title'), { target: { value: 'new-name' } });
  fireEvent.click(screen.getByText('save'));
  await screen.findByText('saved-id clean');
  expect(create).toHaveBeenCalledTimes(1);
  expect(update).toHaveBeenCalledWith('saved-id', expect.objectContaining({ name: 'new-name' }));
  fireEvent.click(screen.getByText('run'));
  await waitFor(() =>
    expect(showToast).toHaveBeenCalledWith(
      'error',
      expect.stringContaining('new-name'),
      expect.objectContaining({ onAction: expect.any(Function) })
    )
  );
  expect(showToast).not.toHaveBeenCalledWith('success', expect.anything());
  fireEvent.click(screen.getByText('back'));
  expect(((await screen.findByLabelText('query')) as HTMLInputElement).value).toBe('old');
});
it('shows only the file name in the summary while retaining the copyable path', () => {
  const failure = missingSource(
    "Stopped: ENOENT: no such file or directory, stat '/workspace/A B.csv'"
  );
  expect(failure?.summary(i18n.t)).toBe(i18n.t('schedule.missingFile', { name: 'A B.csv' }));
  expect(failure?.path).toBe('/workspace/A B.csv');
  expect(missingSource('network failure')).toBeNull();
});
it('opens the linked session and marks removed sessions unavailable', () => {
  useAppStore.setState({ sessions: [{ id: 'receipt', title: 'Delivery' } as Session] });
  const view = render(<SessionReceipt id="receipt" />);
  fireEvent.click(screen.getByText(i18n.t('schedule.openReceipt')));
  expect(useAppStore.getState().activeSessionId).toBe('receipt');
  view.rerender(<SessionReceipt id="deleted" />);
  expect(screen.getByText(i18n.t('schedule.goneReceipt'))).toBeTruthy();
});
it('orders historical run statistics by dependency instead of node ID or canvas position', () => {
  const nodes = [
    { id: 'n2', type: 'output' },
    { id: 'n1', type: 'filter' },
    { id: 'orders', type: 'input' },
  ];
  const edges = [
    { sourceNodeId: 'orders', targetNodeId: 'n1' },
    { sourceNodeId: 'n1', targetNodeId: 'n2' },
  ];
  expect(orderedRunNodes([], [], JSON.stringify({ nodes, edges })).map((n) => n.id)).toEqual([
    'orders',
    'n1',
    'n2',
  ]);
});
