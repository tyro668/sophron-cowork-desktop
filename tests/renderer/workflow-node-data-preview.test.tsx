// @vitest-environment happy-dom
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import {
  WorkflowNodeDataPager,
  WorkflowNodeDataPreview,
} from '../../src/renderer/components/data-view/data-pipelines/workflow/WorkflowUi';
import type { DataRawTablePreview } from '../../src/renderer/types';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) =>
      options && 'count' in options ? `${key}:${String(options.count)}` : key,
  }),
}));

afterEach(cleanup);

const preview: DataRawTablePreview = {
  columns: ['日期', '渠道', '销售额', '退款金额', '净销售额'],
  columnTypes: [
    { name: '日期', type: 'date', storageType: 'date' },
    { name: '渠道', type: 'text', storageType: 'text' },
    { name: '销售额', type: 'decimal', storageType: 'decimal' },
    { name: '退款金额', type: 'decimal', storageType: 'decimal' },
    { name: '净销售额', type: 'decimal', storageType: 'decimal' },
  ],
  rows: [
    { 日期: '2026-12-14', 渠道: '天猫', 销售额: '39884', 退款金额: '845', 净销售额: '39039' },
    { 日期: '2026-12-14', 渠道: null, 销售额: 22317, 退款金额: null, 净销售额: 21801 },
  ],
  fileCount: 1,
  limit: 100,
  offset: 10,
  totalRows: 1248,
};

describe('WorkflowNodeDataPreview', () => {
  it('renders a DOM table with offset row numbers, formatted numeric types and null placeholders', () => {
    const view = render(
      <WorkflowNodeDataPreview preview={preview} isLoading={false} error={null} />
    );
    expect(view.getByTestId('node-data-table')).toBeTruthy();
    expect(view.queryByRole('tablist')).toBeNull();
    const rows = view.getAllByTestId('node-data-row');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('11');
    expect(rows[0].textContent).toContain('39,884.00');
    expect(rows[1].textContent).toContain('12');
    expect(rows[1].textContent).toContain('—');
    expect(rows[1].textContent).toContain('22,317.00');
    // Numeric cells are right aligned, text/date cells stay left aligned.
    const numericCell = view.getByText('39,884.00').closest('td');
    expect(numericCell?.className).toContain('text-right');
    const textCell = view.getByText('天猫').closest('td');
    expect(textCell?.className).toContain('text-left');
  });

  it('tints only the columns produced by the selected operator', () => {
    const view = render(
      <WorkflowNodeDataPreview
        preview={preview}
        isLoading={false}
        error={null}
        highlightColumns={['净销售额']}
      />
    );
    const tinted = view.container.querySelectorAll('[data-highlighted="true"]');
    // header cell + one cell in each of the two rows
    expect(tinted).toHaveLength(3);
    const header = view.getByRole('columnheader', { name: '净销售额' });
    expect(header.getAttribute('data-highlighted')).toBe('true');
    expect(header.className).toContain('text-accent');
    expect(
      view.getByRole('columnheader', { name: '销售额' }).getAttribute('data-highlighted')
    ).toBeNull();
  });

  it('shows loading and empty states instead of the table', () => {
    const loading = render(<WorkflowNodeDataPreview preview={null} isLoading error={null} />);
    expect(loading.getByTestId('node-data-loading')).toBeTruthy();
    cleanup();
    const empty = render(
      <WorkflowNodeDataPreview
        preview={{ ...preview, columns: [], rows: [] }}
        isLoading={false}
        error={null}
      />
    );
    expect(empty.getByTestId('node-data-empty')).toBeTruthy();
  });
});

describe('WorkflowNodeDataPager', () => {
  it('shows the total and pages, and requests page changes', () => {
    const onPageChange = vi.fn();
    const onPageSizeChange = vi.fn();
    const view = render(
      <WorkflowNodeDataPager
        preview={preview}
        currentPage={1}
        onPageChange={onPageChange}
        pageSizeOptions={[50, 100, 200]}
        onPageSizeChange={onPageSizeChange}
      />
    );
    expect(view.getByTestId('node-data-pager').textContent).toContain(
      'data.workflow.nodeDataTotal:1,248'
    );
    expect(view.getByTestId('node-data-page-size')).toBeTruthy();
    expect(view.getByRole('button', { name: '2' }).getAttribute('aria-current')).toBeNull();
    fireEvent.click(view.getByRole('button', { name: '2' }));
    expect(onPageChange).toHaveBeenCalledWith(2);
    expect(view.getByRole('button', { name: '1' }).getAttribute('aria-current')).toBe('page');
  });
});
