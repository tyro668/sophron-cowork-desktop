// @vitest-environment happy-dom
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, act, fireEvent as f, screen as s, waitFor } from '@testing-library/react';
import i18n from './i18n-test';
import { useAppStore } from '../../src/renderer/store';
import { ConfirmDialogProvider } from '../../src/renderer/components/ConfirmDialog';
import { ScriptPackageWorkbench } from '../../src/renderer/components/scripts/script-package-workbench';
import { automationClient } from '../../src/renderer/features/automation/api/automation-client';
import {
  FixContinueActionCells,
  GenerateActionCells,
} from '../../src/renderer/components/data-view/WorkbenchActionBarCells';
import { useState } from 'react';
const click = (e: HTMLElement) =>
  act(async () => {
    f.click(e);
  });
const id = (k: string) => s.getByTestId('script-' + k);
const go = (k: string) => click(id(k));
const text = (key: string) => s.getByText(i18n.t(key));
const type = (el: HTMLElement, value: string) => f.change(el, { target: { value } });
const v2 = {
    version: 2,
    source: 'rule',
    status: 'draft',
    createdAt: 123456789,
    commit: 'bb',
    rulePrompt: 'monthly forecast',
    files: [
      { path: 'main.py', content: 'a = 1\n' },
      { path: 'helper.py', content: 'b = 2\n' },
    ],
  },
  v1 = { ...v2, version: 1, status: 'published', commit: 'aa', rulePrompt: 'yesterday' };
const summary = {
  id: 'p',
  name: '汇总',
  entry: 'main.py',
  runtime: 'python',
  draft: v2,
  published: v1,
};
beforeEach(async () => {
  await i18n.changeLanguage('zh');
  vi.stubGlobal('electronAPI', { skills: { getAll: vi.fn(async () => []) } });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
async function editor(target: object = { packageId: 'p' }) {
  const api = {
    get: vi.fn().mockResolvedValue(summary),
    versions: vi.fn().mockResolvedValue([v2, v1]),
    editorState: vi.fn().mockResolvedValue({}),
    versionDetail: vi.fn(async (_, n) => (n === 2 ? v2 : v1)),
    setMeta: vi.fn().mockResolvedValue(summary),
    publish: vi.fn().mockResolvedValue(summary),
    testRun: vi.fn().mockResolvedValue({
      ok: false,
      version: 2,
      durationMs: 20,
      error: 'File "main.py", line 1\nValueError: amount missing',
      log: 'missing gross',
    }),
    deleteVersion: vi.fn().mockResolvedValue(true),
    lastOutput: vi.fn().mockResolvedValue(null),
    generateDraft: vi.fn().mockRejectedValue(Error('offline')),
    cancelGenerate: vi.fn().mockResolvedValue(true),
    onGenerateProgress: vi.fn(() => vi.fn()),
    open: vi.fn(),
  };
  vi.spyOn(automationClient, 'scripts', 'get').mockReturnValue(api as never);
  const list = vi.spyOn(automationClient, 'list').mockResolvedValue({ automations: [] } as never);
  const close = vi.fn(),
    navigate = vi
      .spyOn(useAppStore.getState(), 'navigateToTableAutomation')
      .mockImplementation(() => {});
  await act(async () => {
    render(
      <ConfirmDialogProvider>
        <ScriptPackageWorkbench target={{ nonce: 1, ...target }} onClose={close} />
      </ConfirmDialogProvider>
    );
  });
  return { ...api, close, navigate, list };
}
it('N301 改名和规则保存，失败显示并可重试', async () => {
  const a = await editor();
  await click(s.getByLabelText('编辑'));
  const field = s.getByLabelText('脚本包名称');
  type(field, '  月结  ');
  f.keyDown(field, { key: 'Enter' });
  await click(text('scripts.editor.editRules'));
  type(id('rule-prompt'), '按月汇总');
  a.setMeta.mockRejectedValueOnce(new Error('config locked'));
  await go('editor-save');
  expect(id('editor-error').textContent).toContain('config locked');
  await go('editor-save');
  expect(a.setMeta).toHaveBeenLastCalledWith(
    'p',
    expect.objectContaining({
      displayName: '月结',
      editor: expect.objectContaining({ rulePrompt: '按月汇总' }),
    })
  );
  expect(s.queryByTestId('script-editor-error')).toBeNull();
});
it('N302 试跑失败，关闭后重开保留诊断，点击定位不执行', async () => {
  const a = await editor();
  const copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
  await go('editor-trial');
  expect(a.testRun).toHaveBeenCalledWith('p', expect.any(Number), 2);
  await go('trial-failure');
  const note = s.getByTestId('fix-error-note');
  type(note, '保留编号');
  expect((note as HTMLTextAreaElement).value).toEqual('保留编号');
  await click(s.getByTestId('fix-error-copy'));
  expect(copy.mock.calls[0][0]).toContain('amount missing');
  await click(s.getByTestId('fix-error-location'));
  expect(s.getByTestId('normalizer-project-tree')).toBeTruthy();
  await go('toggle-code');
  expect(a.testRun).toHaveBeenCalledTimes(1);
  expect(a.generateDraft).not.toHaveBeenCalled();
});
it('N303 数据、自动化与配置来回，不新建和不试跑', async () => {
  const a = await editor();
  await click(s.getByText('数据'));
  expect(a.lastOutput).toHaveBeenCalledWith('p');
  await click(s.getByText('自动化'));
  expect(a.list).toHaveBeenCalledOnce();
  await click(s.getByText('配置'));
  const btn = s.getByLabelText('脚本包与版本记录');
  const init = btn.getAttribute('aria-expanded');
  await click(btn);
  expect(btn.getAttribute('aria-expanded')).not.toEqual(init);
  await click(btn);
  expect(a.testRun).not.toHaveBeenCalled();
  expect(a.navigate).not.toHaveBeenCalled();
});
it('N304 发布重试只针对所选版本，自动化只打开预填', async () => {
  const a = await editor();
  a.testRun.mockResolvedValueOnce({
    ok: true,
    version: 2,
    columns: ['x'],
    previewRows: [{ x: '42' }],
    durationMs: 1,
  });
  await go('editor-trial');
  a.publish.mockRejectedValueOnce(new Error('version locked'));
  await go('publish');
  expect(id('editor-error').textContent).toContain('version locked');
  expect(a.navigate).not.toHaveBeenCalled();
  a.versionDetail.mockResolvedValue({ ...v2, status: 'published' });
  a.get.mockResolvedValue({
    ...summary,
    origin: { sessionId: 's', sessionTitle: 'orders', messageId: 'm' },
    published: { ...v2, status: 'published' },
    draft: undefined,
  });
  a.versions.mockResolvedValue([{ ...v2, status: 'published' }, v1]);
  await go('publish');
  expect(a.publish.mock.calls).toEqual([
    ['p', 2],
    ['p', 2],
  ]);
  await go('create-automation');
  expect(a.close).toHaveBeenCalledOnce();
  expect(a.navigate).toHaveBeenCalledWith({
    scriptPackage: { id: 'p', name: '汇总', time: '09:00' },
  });
});
it('N305 规则生成未完成时取消，取消事件带当前 progressId', async () => {
  const a = await editor();
  await click(text('scripts.editor.editRules'));
  let reject!: (e: Error) => void;
  a.generateDraft.mockImplementationOnce(
    () =>
      new Promise((_, r) => {
        reject = r;
      })
  );
  await go('generate');
  await go('agent-cancel');
  expect(a.cancelGenerate).toHaveBeenCalledWith(a.generateDraft.mock.calls[0][0].progressId);
  await act(async () => reject(new Error('offline')));
  expect(a.publish).not.toHaveBeenCalled();
  await click(s.getByText('上一步'));
  expect(id('rule-prompt')).toBeTruthy();
});
it('N306 返回不执行', async () => {
  const a = await editor();
  await go('editor-back');
  expect(a.close).toHaveBeenCalledOnce();
  expect(a.generateDraft).not.toHaveBeenCalled();
});
it('N307 继续编辑不误发组合输入，查看改动与发送独立', async () => {
  const send = vi.fn(),
    diff = vi.fn();
  function Host() {
    const [q, set] = useState('');
    return (
      <FixContinueActionCells
        backCell={null}
        toolCellClassName=""
        continueText={q}
        onContinueTextChange={set}
        onSendContinue={() => send(q)}
        onViewChanges={diff}
      />
    );
  }
  render(<Host />);
  const field = s.getByTestId('fix-continue-input');
  await click(s.getByTestId('fix-continue-send'));
  expect(send).not.toHaveBeenCalled();
  type(field, '保留编号');
  f.keyDown(field, { key: 'Enter', isComposing: true });
  await click(s.getByTestId('fix-view-changes'));
  expect(diff).toHaveBeenCalledOnce();
  expect(send).not.toHaveBeenCalled();
  await click(s.getByTestId('fix-continue-send'));
  expect(send.mock.calls).toEqual([['保留编号']]);
});
it('N308 可重试和查看草稿互斥', async () => {
  const onRegenerate = vi.fn(),
    onViewCode = vi.fn();
  const cell = (retry: boolean) => (
    <GenerateActionCells
      cancelTestId="cancel-draft"
      backCell={null}
      note={null}
      generating={false}
      canRegenerate
      canViewCode
      showRegenerate={retry}
      onCancel={vi.fn()}
      onRegenerate={onRegenerate}
      onViewCode={onViewCode}
    />
  );
  const r = render(cell(true));
  await click(s.getByRole('button'));
  expect(onRegenerate).toHaveBeenCalledOnce();
  expect(onViewCode).not.toHaveBeenCalled();
  r.rerender(cell(false));
  await click(s.getByRole('button'));
  expect(onViewCode).toHaveBeenCalledOnce();
});
it('N309 历史页不能直接启用未试跑版本，打开旧版后试跑显式绑定', async () => {
  const a = await editor();
  await click(s.getByRole('button', { name: '管理版本' }));
  await click(s.getByTestId('normalizer-version-publish'));
  expect(a.publish).not.toHaveBeenCalled();
  expect(s.queryByRole('dialog')).toBeNull();
  await click(s.getByRole('button', { name: '管理版本' }));
  await click(s.getAllByTestId('version-open').at(-1)!);
  await go('editor-trial');
  expect(a.testRun).toHaveBeenCalledWith('p', expect.any(Number), 1);
  expect(a.publish).not.toHaveBeenCalled();
});
it('N310 历史删除失败显示，已启用版本禁止删除', async () => {
  const a = await editor();
  a.deleteVersion.mockRejectedValueOnce(Error('version in use'));
  await click(s.getByRole('button', { name: '管理版本' }));
  const rows = s.getAllByTestId('normalizer-version-row');
  const remove = (i: number) => Array.from(rows[i].querySelectorAll('button')).at(-1)!;
  expect(remove(1).disabled).toBe(true);
  await click(remove(0));
  expect(a.deleteVersion).toHaveBeenCalledWith('p', 2);
  f.keyDown(remove(0), { key: 'Escape', code: 'Escape' });
  await waitFor(() => expect(s.queryByRole('dialog')).toBeNull());
  expect(id('editor-error').textContent).toContain('version in use');
});
