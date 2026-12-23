// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import i18n from './i18n-test';
import type { ListProps } from '../../src/renderer/features/automation/ui/AutomationList';
import type { Automation } from '../../src/shared/automation/types';
import {
  AutomationListPanel,
  type GroupPagedListProps,
} from '../../src/renderer/components/settings/schedule/listPanels';
import zh from '../../src/shared/i18n/locales/zh.json';

afterEach(cleanup);

it.each([
  ['metadata', 'main'],
  ['graph', 'main'],
  ['metadata', 'paged'],
  ['graph', 'paged'],
])(
  'lists a damaged %s task in the %s list with a working off switch but no direct restart',
  (kind, list) => {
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
    const base: Omit<ListProps, 'onNewGroup'> = {
      automations: [task],
      groups: [],
      selectedId: task.id,
      searchQuery: '',
      isLoading: false,
      onCreate: vi.fn(),
      onSearchChange: vi.fn(),
      onRefresh: vi.fn(),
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
    const props: GroupPagedListProps | ListProps =
      list === 'main'
        ? { ...base, onNewGroup: vi.fn() }
        : {
            ...base,
            groupCounts: { ungrouped: 1 },
            groupPages: {},
            selectedAutomation: task,
            onGroupPageChange: vi.fn(),
            onRun: vi.fn(),
            onEdit: vi.fn(),
            onDelete: vi.fn(),
          };
    const view = render(<AutomationListPanel {...props} />);
    if (list === 'main') {
      const row = view.getByText(task.name).closest('.au-task')!;
      expect(row.querySelector('.au-status')?.getAttribute('data-status')).toBe('invalid');
      expect(row.querySelector('.au-tools button')?.hasAttribute('disabled')).toBe(true);
      expect(view.getByText('schedule.runNow').hasAttribute('disabled')).toBe(true);
      expect(view.getByText(i18n.t('automationUI.enabled', { count: 0 }))).toBeTruthy();
    }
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
