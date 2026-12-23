// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import './i18n-test';
import type { Automation } from '../../src/shared/automation/types';
import {
  AutomationListPanel,
  type GroupPagedListProps,
} from '../../src/renderer/components/settings/schedule/listPanels';
import zh from '../../src/shared/i18n/locales/zh.json';

afterEach(cleanup);

it.each(['metadata', 'graph'])(
  'lists a damaged %s task with a working off switch but no direct restart',
  (kind) => {
    const task: Automation = {
      id: 'damaged',
      name: 'bad row',
      description: null,
      projectId: null,
      groupId: null,
      createdAt: Date.now(),
      delivery: null,
      lastError: null,
      lastRunAt: null,
      lastRunStatus: null,
      nextRunAt: null,
      lockedRunId: null,
      concurrencyPolicy: { overlapPolicy: 'skip' },
      failurePolicy: {
        disableOnFailure: false,
        notifyOnFailure: true,
        retry: { enabled: false, maxAttempts: 0, backoffMs: 60000 },
      },
      enabled: true,
      status: 'enabled',
      updatedAt: Date.now(),
      trigger: { kind: 'manual', timezone: 'UTC' },
      actionGraph: {
        version: 1,
        nodes: [],
        edges: [],
        ...(kind === 'graph' ? { invalid: true } : {}),
      },
      ...(kind === 'metadata' ? { invalidMetadata: ['trigger'] } : {}),
    };
    const toggle = vi.fn();
    const props: GroupPagedListProps = {
      automations: [task],
      groups: [],
      groupCounts: { ungrouped: 1 },
      groupPages: {},
      selectedId: null,
      selectedAutomation: null,
      searchQuery: '',
      isLoading: false,
      onCreate: vi.fn(),
      onSearchChange: vi.fn(),
      onRefresh: vi.fn(),
      onGroupPageChange: vi.fn(),
      onRun: vi.fn(),
      onEdit: vi.fn(),
      onDelete: vi.fn(),
      onToggleEnabled: toggle,
      onAssignToGroup: vi.fn(),
      onRenameGroup: vi.fn(),
      onDeleteGroup: vi.fn(),
      onSelect: vi.fn(),
      tr: (key) =>
        key === 'schedule.status.invalid'
          ? zh.schedule.status.invalid
          : key === 'dataOperations.automationInvalidMetadata'
            ? zh.dataOperations.automationInvalidMetadata
            : key,
    };
    const view = render(<AutomationListPanel {...props} />);
    expect(view.getByText('配置损坏')).toBeTruthy();
    expect(view.getByText(zh.dataOperations.automationInvalidMetadata)).toBeTruthy();
    fireEvent.click(view.getByRole('switch'));
    expect(toggle).toHaveBeenCalledWith(task, false);
    view.rerender(
      <AutomationListPanel
        {...props}
        automations={[{ ...task, enabled: false, status: 'disabled' }]}
      />
    );
    expect(view.getByRole('switch').hasAttribute('disabled')).toBe(true);
    fireEvent.click(view.getByRole('switch'));
    expect(toggle).toHaveBeenCalledTimes(1);
  }
);
