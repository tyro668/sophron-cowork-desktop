// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import i18n from './i18n-test';

const respondToPermissionMock = vi.fn();

vi.mock('../../src/renderer/hooks/useIPC', () => ({
  useIPC: () => ({
    respondToPermission: respondToPermissionMock,
  }),
}));

import { PermissionDialog } from '../../src/renderer/components/PermissionDialog';
import { ThinkingBlock } from '../../src/renderer/components/message/ThinkingBlock';

describe('PermissionDialog', () => {
  beforeEach(async () => {
    respondToPermissionMock.mockReset();
    await i18n.changeLanguage('en');
  });

  afterEach(cleanup);

  it('renders command preview immediately with risk badge, subtitle, and action hierarchy', () => {
    render(
      <I18nextProvider i18n={i18n}>
        <PermissionDialog
          permission={{
            sessionId: 'session-1',
            toolUseId: 'perm-1',
            toolName: 'bash',
            input: { command: 'rm -rf ./tmp-build\necho done' },
          }}
        />
      </I18nextProvider>
    );

    expect(screen.getByText('Permission Required')).toBeTruthy();
    expect(screen.getByText('Execute shell commands')).toBeTruthy();
    expect(screen.getByText('May modify')).toBeTruthy();
    expect(screen.getByText(/rm -rf \.\/tmp-build/)).toBeTruthy();
    expect(screen.getByText(/echo done/)).toBeTruthy();
    expect(screen.getByText(/This action may modify your system/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Deny/ }));
    expect(respondToPermissionMock).toHaveBeenCalledWith('perm-1', 'deny');

    fireEvent.click(screen.getByRole('button', { name: 'This time only' }));
    expect(respondToPermissionMock).toHaveBeenCalledWith('perm-1', 'allow');

    fireEvent.click(screen.getByRole('button', { name: 'Allow for this task' }));
    expect(respondToPermissionMock).toHaveBeenCalledWith('perm-1', 'allow_always');
  });

  it('shows read-only badge and notice for read-only shell commands', () => {
    render(
      <I18nextProvider i18n={i18n}>
        <PermissionDialog
          permission={{
            sessionId: 'session-1',
            toolUseId: 'perm-2',
            toolName: 'bash',
            input: { command: 'ls -la' },
          }}
        />
      </I18nextProvider>
    );

    expect(screen.getByText('Read-only')).toBeTruthy();
    expect(screen.getByText(/will not modify files/)).toBeTruthy();
  });

  it('renders structured key-value rows for non-command tool inputs and denies on Escape', () => {
    render(
      <I18nextProvider i18n={i18n}>
        <PermissionDialog
          permission={{
            sessionId: 'session-1',
            toolUseId: 'perm-3',
            toolName: 'write_file',
            input: {
              file_path: 'src/demo.ts',
              content: 'export const x = 1;\nexport const y = 2;',
            },
          }}
        />
      </I18nextProvider>
    );

    expect(screen.getByText('Write files in the workspace')).toBeTruthy();
    expect(screen.getByText('file_path')).toBeTruthy();
    expect(screen.getByText('src/demo.ts')).toBeTruthy();
    expect(screen.getByText('content')).toBeTruthy();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(respondToPermissionMock).toHaveBeenCalledWith('perm-3', 'deny');
  });
});

describe('ThinkingBlock streaming state', () => {
  afterEach(cleanup);

  it('shows the latest reasoning line while streaming', async () => {
    await i18n.changeLanguage('en');
    render(
      <I18nextProvider i18n={i18n}>
        <ThinkingBlock
          block={{
            type: 'thinking',
            thinking: 'First step analyzing files\nSecond step checking styles',
          }}
          isStreaming
        />
      </I18nextProvider>
    );

    expect(screen.getByText('Second step checking styles')).toBeTruthy();
  });
});
