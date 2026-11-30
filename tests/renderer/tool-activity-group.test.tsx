// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import i18n from './i18n-test';
import { ToolActivityGroup } from '../../src/renderer/components/message/ToolActivityGroup';
import type { ContentBlock, ToolUseContent } from '../../src/renderer/types';

describe('ToolActivityGroup (Codex summary style)', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('zh');
  });

  afterEach(cleanup);

  it('summarizes a single completed bash command and expands details on click', () => {
    const cmd: ToolUseContent = {
      type: 'tool_use',
      id: 't1',
      name: 'bash',
      input: { command: 'echo hello-codex' },
    };
    const allBlocks: ContentBlock[] = [
      cmd,
      { type: 'tool_result', toolUseId: 't1', content: 'hello-codex', isError: false },
    ];

    render(
      <I18nextProvider i18n={i18n}>
        <ToolActivityGroup blocks={[cmd]} allBlocks={allBlocks} />
      </I18nextProvider>
    );

    const button = screen.getByRole('button', { name: /已执行 1 命令/ });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText(/echo hello-codex/)).toBeNull();

    fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText(/echo hello-codex/)).toBeTruthy();
    expect(screen.getByText('hello-codex')).toBeTruthy();
  });

  it('summarizes a single completed file edit with filename', () => {
    const edit: ToolUseContent = {
      type: 'tool_use',
      id: 't2',
      name: 'edit_file',
      input: { file_path: 'src/views/Overview_V5.html' },
    };
    const allBlocks: ContentBlock[] = [
      edit,
      { type: 'tool_result', toolUseId: 't2', content: 'ok', isError: false },
    ];

    render(
      <I18nextProvider i18n={i18n}>
        <ToolActivityGroup blocks={[edit]} allBlocks={allBlocks} />
      </I18nextProvider>
    );

    expect(screen.getByText('已修改')).toBeTruthy();
    expect(screen.getByText('Overview_V5.html')).toBeTruthy();
  });

  it('aggregates consecutive completed tool calls into one quiet Codex summary row', () => {
    const cmd: ToolUseContent = {
      type: 'tool_use',
      id: 't3',
      name: 'bash',
      input: { command: 'npm test' },
    };
    const edit: ToolUseContent = {
      type: 'tool_use',
      id: 't4',
      name: 'write_file',
      input: { file_path: 'src/app.ts' },
    };
    const allBlocks: ContentBlock[] = [
      cmd,
      { type: 'tool_result', toolUseId: 't3', content: 'pass', isError: false },
      edit,
      { type: 'tool_result', toolUseId: 't4', content: 'written', isError: false },
    ];

    render(
      <I18nextProvider i18n={i18n}>
        <ToolActivityGroup blocks={[cmd, edit]} allBlocks={allBlocks} />
      </I18nextProvider>
    );

    const summaryButton = screen.getByRole('button', { name: /已执行 1 命令，已修改 1 文件/ });
    fireEvent.click(summaryButton);
    expect(screen.getByText('$ npm test')).toBeTruthy();
    expect(screen.getByText('Write src/app.ts')).toBeTruthy();
  });
});
