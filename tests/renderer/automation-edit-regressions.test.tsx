// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import './i18n-test';
import {
  automationToDraft,
  draftToPayload,
  draftToUpdate,
} from '../../src/renderer/components/settings/schedule/model';
import type { Automation, AutomationTrigger } from '../../src/shared/automation/types';
import { McpServerForm } from '../../src/renderer/components/settings/connectors/McpServerForm';

const bounds = { timezone: 'Asia/Shanghai', startAt: 1797350400000, endAt: 1798732799000 };
const triggers: AutomationTrigger[] = [
  { kind: 'daily', times: ['09:00'], ...bounds },
  { kind: 'weekly', weekdays: [1], times: ['09:00'], ...bounds },
  { kind: 'monthly', daysOfMonth: [1], includeLastDay: true, times: ['09:00'], ...bounds },
  { kind: 'cron', expression: '0 9 * * 1', ...bounds },
];
it.each(triggers)('preserves $kind boundaries, branches and paused state on rename', (trigger) => {
  const original = {
    name: 'old',
    enabled: true,
    status: 'paused',
    trigger,
    actionGraph: {
      version: 1,
      nodes: ['A', 'B', 'C'].map((id) => ({
        id,
        enabled: id !== 'B',
        type: 'data.raw.preview',
        config: {},
      })),
      edges: ['B', 'C'].map((id) => ({ id, sourceNodeId: 'A', targetNodeId: id })),
    },
  } as Automation;
  const draft = { ...automationToDraft(original), name: 'new' };
  expect(draftToUpdate(draft, original, null)).toEqual({ name: 'new' });
  expect(draftToUpdate({ ...draft, enabled: true }, original, null)).toEqual({
    name: 'new',
    enabled: true,
  });
  const full = draftToPayload(draft, null);
  expect(full.trigger).toEqual(trigger);
  expect(full.actionGraph).toEqual(original.actionGraph);
});

it('preserves the new connector ID on a failed save and retry', () => {
  const onSave = vi.fn();
  const { container } = render(
    <McpServerForm onSave={onSave} onCancel={() => {}} isLoading={false} />
  );
  fireEvent.change(container.querySelector('#mcp-name-input')!, { target: { value: 'Retry' } });
  fireEvent.change(container.querySelector('#mcp-url-input')!, {
    target: { value: 'http://localhost/mcp' },
  });
  fireEvent.submit(container.querySelector('form')!);
  fireEvent.change(container.querySelector('#mcp-name-input')!, { target: { value: 'Fixed' } });
  fireEvent.submit(container.querySelector('form')!);
  expect(onSave).toHaveBeenCalledTimes(2);
  expect(onSave.mock.calls[1][0]).toMatchObject({ id: onSave.mock.calls[0][0].id, name: 'Fixed' });
});
