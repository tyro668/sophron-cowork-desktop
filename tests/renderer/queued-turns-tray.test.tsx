// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import i18n from './i18n-test';
import { QueuedTurnsTray } from '../../src/renderer/components/chat/QueuedTurnsTray';
import type { QueuedTurn } from '../../src/renderer/types';

const sampleItems: QueuedTurn[] = [
  {
    turnId: 't1',
    messageId: 'm1',
    prompt: '先检查 SQL 性能瓶颈',
    content: [{ type: 'text', text: '先检查 SQL 性能瓶颈' }],
    mode: 'queue',
    createdAt: 1000,
  },
  {
    turnId: 't2',
    messageId: 'm2',
    prompt: '顺便生成测试报告',
    content: [{ type: 'text', text: '顺便生成测试报告' }],
    mode: 'steer',
    createdAt: 2000,
  },
];

describe('QueuedTurnsTray', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('zh');
  });

  afterEach(cleanup);

  it('supports steer/queue toggle, reorder, inline edit, and remove', () => {
    const onSetMode = vi.fn();
    const onUpdate = vi.fn();
    const onReorder = vi.fn();
    const onRemove = vi.fn();

    render(
      <I18nextProvider i18n={i18n}>
        <QueuedTurnsTray
          items={sampleItems}
          onSetMode={onSetMode}
          onUpdate={onUpdate}
          onReorder={onReorder}
          onRemove={onRemove}
        />
      </I18nextProvider>
    );

    expect(screen.getByText('待执行队列 (2)')).toBeTruthy();
    expect(screen.getByText('先检查 SQL 性能瓶颈')).toBeTruthy();
    expect(screen.getByText('引导中')).toBeTruthy();

    // Switch first queued item to steer
    fireEvent.click(screen.getByRole('button', { name: '引导' }));
    expect(onSetMode).toHaveBeenCalledWith('t1', 'steer');

    // Switch second steering item back to queue
    fireEvent.click(screen.getByRole('button', { name: '排队' }));
    expect(onSetMode).toHaveBeenCalledWith('t2', 'queue');

    // Reorder second item up
    const moveUpButtons = screen.getAllByRole('button', { name: '上移' });
    fireEvent.click(moveUpButtons[1]);
    expect(onReorder).toHaveBeenCalledWith('t2', 'up');

    // Inline edit first item
    const editButtons = screen.getAllByRole('button', { name: '编辑' });
    fireEvent.click(editButtons[0]);
    const textarea = screen.getByDisplayValue('先检查 SQL 性能瓶颈');
    fireEvent.change(textarea, { target: { value: '优先排查慢查询索引' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(onUpdate).toHaveBeenCalledWith('t1', '优先排查慢查询索引');

    // Remove second item
    const removeButtons = screen.getAllByRole('button', { name: '移出队列' });
    fireEvent.click(removeButtons[1]);
    expect(onRemove).toHaveBeenCalledWith('t2');
  });
});
