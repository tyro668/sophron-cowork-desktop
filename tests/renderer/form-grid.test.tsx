// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Cell,
  FormGrid,
  GlassCommitTextInput,
  SegmentCells,
} from '../../src/renderer/components/workflow-forms/shared/FormGrid';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function render(element: ReturnType<typeof createElement>) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => root.render(element));
  return {
    host,
    cleanup: async () => {
      await act(async () => root.unmount());
      host.remove();
    },
  };
}

function type(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  setter.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('FormGrid', () => {
  it('uses one grid-template-columns and spans cells', async () => {
    const { host, cleanup } = await render(
      createElement(FormGrid, { columns: '104px 1fr 112px' }, [
        createElement(Cell, { key: 'a', v: ['lab'] }, 'A'),
        createElement(Cell, { key: 'b', span: 2 }, 'B'),
      ])
    );
    const grid = host.querySelector('.opg') as HTMLElement;
    expect(grid.style.gridTemplateColumns).toBe('104px 1fr 112px');
    expect((grid.children[1] as HTMLElement).style.gridColumn).toBe('span 2 / span 2');
    await cleanup();
  });

  it('segment cells mark the active option and emit changes', async () => {
    const onChange = vi.fn();
    const { host, cleanup } = await render(
      createElement(SegmentCells<'a' | 'b'>, {
        value: 'a',
        options: [
          { value: 'a', label: 'A' },
          { value: 'b', label: 'B' },
        ],
        onChange,
      })
    );
    const buttons = host.querySelectorAll('button');
    expect(buttons[0].className).toContain('on');
    await act(async () => buttons[1].click());
    expect(onChange).toHaveBeenCalledWith('b');
    await cleanup();
  });
});

describe('GlassCommitTextInput', () => {
  it('commits only on blur / Enter and restores on Escape', async () => {
    const onCommit = vi.fn();
    const { host, cleanup } = await render(
      createElement(GlassCommitTextInput, { value: '销售额', onCommit })
    );
    const input = host.querySelector('input') as HTMLInputElement;
    await act(async () => {
      input.focus();
      type(input, '销售额合计');
    });
    expect(onCommit).not.toHaveBeenCalled();
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(onCommit).toHaveBeenLastCalledWith('销售额合计');

    onCommit.mockClear();
    await act(async () => {
      input.focus();
      type(input, 'xyz');
    });
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(onCommit).not.toHaveBeenCalled();
    expect(input.value).toBe('销售额');
    await cleanup();
  });
});

describe('validateAggregateMetrics', () => {
  it('flags empty expression, duplicate alias and group-by collision', async () => {
    const { validateAggregateMetrics } =
      await import('../../src/renderer/components/workflow-forms/shared/metricValidation');
    const issues = validateAggregateMetrics(
      [
        { function: 'sum', expression: '[金额]', alias: '销售额' },
        { function: 'count', expression: '', alias: '省' },
        { function: 'avg', expression: '', alias: '销售额' },
      ],
      ['省']
    );
    expect(issues[0].messages).toEqual([]);
    expect(issues[1].aliasError).toBe(true);
    expect(issues[1].expressionError).toBe(false);
    expect(issues[2].expressionError).toBe(true);
    expect(issues[2].messages.map((m) => m.key)).toEqual([
      'metricExpressionEmpty',
      'metricAliasDuplicate',
    ]);
  });
});

describe('validateFieldMappings', () => {
  it('flags duplicate result names and collisions with untouched upstream fields', async () => {
    const { validateFieldMappings } =
      await import('../../src/renderer/components/workflow-forms/FormFieldMapping');
    const issues = validateFieldMappings(
      [
        { id: 'a', source: '省份', targetMode: 'rename', targetValue: '省' },
        { id: 'b', source: '金额', targetMode: 'suffix', targetValue: '_元' },
        { id: 'c', source: '城市', targetMode: 'rename', targetValue: '省' },
        { id: 'd', source: '单价', targetMode: 'rename', targetValue: '数量' },
      ],
      ['省份', '金额', '城市', '单价', '数量']
    );
    expect(issues[0]).toBeNull();
    expect(issues[1]).toBeNull();
    expect(issues[2]).toEqual({
      key: 'fieldMappingDuplicateTarget',
      params: { name: '省', row: 1 },
    });
    expect(issues[3]?.key).toBe('fieldMappingTargetExists');
  });
});

describe('WorkflowInputSourceConfig', () => {
  it('shows table info for name-bound DSL inputs and a select placeholder when tables exist', async () => {
    const { WorkflowInputSourceConfig } =
      await import('../../src/renderer/components/data-view/data-pipelines/workflow/WorkflowInputSourceConfig');
    const rawTable = {
      id: 'rt1',
      name: '销售订单',
      sourceKind: 'excel',
      rowCount: 2000,
      columnCount: 14,
      updatedAt: new Date(2026, 9, 18, 9, 12).getTime(),
    };
    const bound = await render(
      createElement(WorkflowInputSourceConfig, {
        node: {
          id: 'i',
          type: 'input',
          config: { rawTableId: '销售订单', alias: 'orders' },
        },
        rawTables: [rawTable],
        isLoading: false,
        onNodeChange: () => undefined,
      } as never)
    );
    expect(bound.host.textContent).toContain('orders');
    expect(bound.host.textContent).toContain('销售订单');
    expect(bound.host.textContent).toContain('14 fields · 2,000 rows');
    expect(bound.host.querySelector('[data-testid="raw-table-tree-select-trigger"]')).toBeTruthy();
    await bound.cleanup();
  });

  it('labels an input bound to a deleted raw table instead of showing its id', async () => {
    const { WorkflowInputSourceConfig } =
      await import('../../src/renderer/components/data-view/data-pipelines/workflow/WorkflowInputSourceConfig');
    const view = await render(
      createElement(WorkflowInputSourceConfig, {
        node: { id: 'i', type: 'input', config: { rawTableId: '8e3b7d7a-gone', alias: 'src' } },
        rawTables: [
          {
            id: 'rt1',
            name: '销售订单',
            sourceKind: 'excel',
            rowCount: 1,
            columnCount: 1,
            updatedAt: 1,
          },
        ],
        isLoading: false,
        onNodeChange: () => undefined,
      } as never)
    );
    expect(view.host.textContent).toContain('Raw table was deleted');
    expect(view.host.textContent).not.toContain('8e3b7d7a-gone');
    await view.cleanup();
  });
});

describe('WorkflowOutputConfig', () => {
  it('reuses ResultTableTreeSelect for existing result table selection', async () => {
    const { WorkflowOutputConfig } =
      await import('../../src/renderer/components/data-view/data-pipelines/workflow/WorkflowOutputConfig');
    const onNodeChange = vi.fn();
    const view = await render(
      createElement(WorkflowOutputConfig, {
        node: {
          id: 'o',
          type: 'output',
          config: {
            outputStrategy: 'existing',
            outputResultTableId: 'res1',
            resultTableName: '旧的自动表名',
          },
        },
        resultTables: [
          {
            id: 'res1',
            name: '月度销售汇总',
            tableName: 'res_monthly_sales',
            relatedPipelineNames: [],
            updatedAt: 1,
          },
          {
            id: 'res2',
            name: '区域利润表',
            tableName: 'res_region_profit',
            relatedPipelineNames: [],
            updatedAt: 2,
          },
        ],
        onNodeChange,
      } as never)
    );
    const trigger = view.host.querySelector(
      '[data-testid="result-table-tree-select-trigger"]'
    ) as HTMLButtonElement | null;
    expect(trigger).toBeTruthy();
    expect(trigger?.textContent).toContain('月度销售汇总');
    expect(view.host.querySelector('b')?.textContent).toBe('月度销售汇总');
    expect(view.host.textContent).not.toContain('旧的自动表名');

    await act(async () => {
      trigger?.click();
    });
    const rows = document.querySelectorAll('[data-testid="result-table-tree-row"]');
    expect(rows.length).toBe(2);
    await act(async () => {
      (rows[1] as HTMLElement).click();
    });
    expect(onNodeChange).toHaveBeenCalledTimes(1);
    const updater = onNodeChange.mock.calls[0][0] as (node: {
      config: Record<string, unknown>;
    }) => { config: Record<string, unknown> };
    expect(updater({ config: { outputStrategy: 'existing' } }).config).toMatchObject({
      outputStrategy: 'existing',
      outputResultTableId: 'res2',
      table: 'res_region_profit',
      resultTableName: '区域利润表',
    });
    await view.cleanup();
  });
});

it('commits a literal fill when leaving the field after live draft validation', async () => {
  const { default: FormMissingValue } =
    await import('../../src/renderer/components/workflow-forms/FormMissingValue');
  const node = {
    type: 'missing_value',
    config: {
      strategy: 'by_column',
      rules: [{ id: 'one', field: 'channel', method: 'literal_fill', value: '' }],
    },
  };
  const onNodeChange = vi.fn();
  const { host, cleanup } = await render(
    createElement(FormMissingValue, {
      node,
      onNodeChange,
      fieldCompletions: [],
      pipelineId: 'p',
      sourceNode: null,
    } as never)
  );
  try {
    const input = host.querySelector(
      'input[aria-invalid],input[aria-label][type=text]:last-child'
    ) as HTMLInputElement;
    await act(async () => {
      input.focus();
      type(input, 'unknown');
    });
    expect(input.getAttribute('aria-invalid')).toBeNull();
    await act(async () => input.blur());
    expect(onNodeChange).toHaveBeenCalledTimes(1);
    expect(onNodeChange.mock.calls[0][0](node).config.rules[0].value).toBe('unknown');
  } finally {
    await cleanup();
  }
});
