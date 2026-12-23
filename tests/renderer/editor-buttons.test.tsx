// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within, act } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { EditorView } from '@codemirror/view';
import { WorkflowOperatorConfigPanel } from '../../src/renderer/components/data-view/WorkflowOperatorConfigPanel';
import { ActionStepCard } from '../../src/renderer/components/settings/schedule/action-config-editors';
import i18n from './i18n-test';
import type { DataWorkflowNode } from '../../src/renderer/types';
const tr = (k: string) => String(i18n.t(k));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const node: DataWorkflowNode = {
  id: 'n1',
  type: 'filter',
  createdAt: 1,
  updatedAt: 1,
  label: 'Filter',
  x: 0,
  y: 0,
  config: {},
  pipelineId: 'p',
};
const dsl = 'filter where [id] > 2';
function mount(expanded = false, busy = false) {
  const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  const props = {
    node,
    workflowNodes: [node],
    fieldCompletions: ['id'],
    operatorDsl: dsl,
    operatorDslStatus: null,
    operatorDslDiagnostics: [],
    isEditingOperatorDsl: true,
    isDslDialogOpen: expanded,
    isRunningOperatorDsl: busy,
    formatEditorDiagnostic: vi.fn(),
    onNodeChange: vi.fn(),
    onDslChange: vi.fn(),
    onStartDslEdit: vi.fn(),
    onCancelDslEdit: vi.fn(),
    onFormatDsl: vi.fn(),
    onApplyDsl: vi.fn(),
  };
  const view = render(<WorkflowOperatorConfigPanel mode="dsl" {...props} />);
  const area = within(expanded ? screen.getByRole('dialog') : view.container);
  return {
    ...props,
    write,
    area,
    btn: (key: string) => area.getByRole('button', { name: tr(key) }) as HTMLButtonElement,
  };
}
it.each([false, true])('加工代码：复制不改内容，格式化、展开或关闭、应用，展开=%s', (expanded) => {
  const p = mount(expanded);
  fireEvent.click(p.btn('data.workflow.copyDsl'));
  expect(p.write.mock.calls).toEqual([[dsl]]);
  expect(p.onDslChange).not.toHaveBeenCalled();
  fireEvent.click(p.btn('data.workflow.formatDsl'));
  expect(p.onFormatDsl).toHaveBeenCalledOnce();
  fireEvent.click(p.btn('data.workflow.applyOperatorDsl'));
  expect(p.onApplyDsl).toHaveBeenCalledOnce();
  fireEvent.click(p.btn('common.cancel'));
  expect(p.onCancelDslEdit).toHaveBeenCalledOnce();
  if (expanded) {
    fireEvent.click(p.btn('common.close'));
    expect(p.onCancelDslEdit).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(p.onCancelDslEdit).toHaveBeenCalledTimes(3);
  } else {
    fireEvent.click(p.btn('common.expand'));
    expect(p.onStartDslEdit).toHaveBeenCalledOnce();
  }
  expect(p.onNodeChange).not.toHaveBeenCalled();
});
it.each([false, true])(
  '加工代码：通过真实 CodeMirror 文档事务修改不自动应用，展开=%s',
  (expanded) => {
    const p = mount(expanded);
    const editor = EditorView.findFromDOM(p.area.getByRole('textbox'));
    expect(editor?.state.doc.toString()).toBe(dsl);
    act(() =>
      editor!.dispatch({ changes: { from: dsl.length - 1, to: dsl.length, insert: '42' } })
    );
    expect(p.onDslChange.mock.calls).toEqual([['filter where [id] > 42']]);
    expect(p.onApplyDsl).not.toHaveBeenCalled();
    expect(p.onNodeChange).not.toHaveBeenCalled();
  }
);
it.each([false, true])('加工代码：运行中禁止重复应用与取消，展开=%s', (expanded) => {
  const p = mount(expanded, true);
  for (const id of [
    'common.cancel',
    'data.workflow.applyOperatorDsl',
    ...(expanded ? ['common.close'] : []),
  ]) {
    expect(p.btn(id).disabled).toBe(true);
    fireEvent.click(p.btn(id));
  }
  fireEvent.keyDown(p.area.getByRole('textbox'), { key: 'Escape' });
  expect(p.onCancelDslEdit).not.toHaveBeenCalled();
  expect(p.onApplyDsl).not.toHaveBeenCalled();
});
it.each(['first', 'middle', 'last', 'only'])('自动化动作：顺序和删除边界 %s', (pos) => {
  const onMove = vi.fn(),
    onRemove = vi.fn(),
    onChange = vi.fn();
  const first = pos === 'first' || pos === 'only',
    last = pos === 'last' || pos === 'only';
  render(
    <ActionStepCard
      node={{ id: 'a1', enabled: true, type: 'conversation.run', config: { prompt: 'hello' } }}
      index={first ? 0 : 1}
      dataPipelines={[]}
      rawTables={[]}
      resultTables={[]}
      appConfig={null}
      onGeneratedPipelineSuccess={vi.fn()}
      onRemove={pos === 'only' ? undefined : onRemove}
      onChange={onChange}
      onMove={onMove}
      isFirst={first}
      isLast={last}
      tr={tr}
    />
  );
  for (const [key, disabled] of [
    ['schedule.moveUp', first],
    ['schedule.moveDown', last],
    ['common.delete', pos === 'only'],
  ] as const) {
    const b = screen.getByRole('button', { name: tr(key) });
    expect((b as HTMLButtonElement).disabled).toBe(disabled);
    fireEvent.click(b);
  }
  expect(onMove.mock.calls).toEqual([...(first ? [] : [[-1]]), ...(last ? [] : [[1]])]);
  expect(onRemove).toHaveBeenCalledTimes(pos === 'only' ? 0 : 1);
  expect(onChange).not.toHaveBeenCalled();
});
