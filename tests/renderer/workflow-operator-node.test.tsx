// @vitest-environment happy-dom
import { cleanup, fireEvent, render } from '@testing-library/react';
import { ReactFlow } from '@xyflow/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { WorkflowOperatorNode } from '../../src/renderer/components/data-view/data-pipelines/workflow/WorkflowUi';
import type { WorkflowFlowNode } from '../../src/renderer/components/data-view/data-pipelines/workflow/workflow-model';
import i18n from './i18n-test';

beforeAll(async () => {
  await i18n.changeLanguage('zh');
});
afterEach(cleanup);

function renderOperator(
  type: WorkflowFlowNode['data']['workflowNode']['type'],
  label: string,
  extras: Partial<WorkflowFlowNode['data']> = {}
) {
  const node: WorkflowFlowNode = {
    id: 'step',
    type: 'operator',
    position: { x: 0, y: 0 },
    data: {
      workflowNode: {
        id: 'step',
        pipelineId: 'pipeline',
        type,
        label,
        config: {},
        x: 0,
        y: 0,
        createdAt: 0,
        updatedAt: 0,
      },
      ...extras,
    },
  };
  const view = render(
    <ReactFlow<WorkflowFlowNode>
      defaultNodes={[node]}
      nodeTypes={{ operator: WorkflowOperatorNode }}
    />
  );
  return view.container.querySelector<HTMLElement>('[data-node-id="step"]')!;
}

function portPositions(node: HTMLElement, side: 'left' | 'right') {
  return Array.from(node.querySelectorAll<HTMLElement>(`[data-handlepos="${side}"]`), (p) => [
    p.dataset.handleid,
    p.style.top,
  ]);
}

describe('compact workflow operators', () => {
  it('shows one label and a type icon in a 148 × 36 node', () => {
    const node = renderOperator('aggregate', '聚合');
    expect([node.style.width, node.style.height]).toEqual(['148px', '36px']);
    expect(node.textContent).toBe('聚合');
    expect(node.querySelector('svg')).toBeTruthy();
    expect(portPositions(node, 'left')).toEqual([['input', '50%']]);
  });
  it('keeps the full name and type on hover and separates both join inputs', () => {
    const label = '按订单编号匹配门店每日营业流水';
    const node = renderOperator('join', label);
    expect(node.title).toBe(`${label} · 表连接`);
    expect(node.querySelector('.truncate')?.textContent).toContain(label);
    expect(portPositions(node, 'left')).toEqual([
      ['left', '25%'],
      ['right', '75%'],
    ]);
  });
  it('keeps the normal and reject outlets distinct even on an invalid node', () => {
    const node = renderOperator('expect', '校验', { invalid: true });
    expect(portPositions(node, 'right')).toEqual([
      ['output', '25%'],
      ['reject', '75%'],
    ]);
    expect(node.textContent).toContain('!');
  });
  it('preserves all collapsed inputs and the expand action', () => {
    const onToggleComposite = vi.fn();
    const node = renderOperator('join', '合并', {
      composite: { label: '清洗组', size: 3, inputs: ['left', 'right', 'in2'] },
      onToggleComposite,
    });
    const positions = portPositions(node, 'left');
    expect(new Set(positions.map(([, top]) => top)).size).toBe(3);
    expect(node.textContent).toContain('×3');
    fireEvent.click(node.querySelector('button')!);
    expect(onToggleComposite).toHaveBeenCalledWith('step');
  });
});
