// @vitest-environment happy-dom
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, act, fireEvent as f, screen as s, waitFor } from '@testing-library/react';
import i18n from './i18n-test';
import { useAppStore } from '../../src/renderer/store';
import { ConfirmDialogProvider } from '../../src/renderer/components/ConfirmDialog';
import { ScriptPackageWorkbench } from '../../src/renderer/components/scripts/script-package-workbench';
import { automationClient } from '../../src/renderer/features/automation/api/automation-client';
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
import { within } from '@testing-library/react';
import { WorkbenchCodeReviewPane } from '../../src/renderer/components/data-view/WorkbenchCodeReviewPane';
import { CustomizeRulesStep } from '../../src/renderer/components/data-view/raw-table-editor/CustomizeRulesStep';
import { GroupNameDialog, GroupHeaderRow } from '../../src/renderer/components/data-view/group-ui';
import { DataMoreMenu } from '../../src/renderer/components/data-view/shared';
import { ConfigTabBar } from '../../src/renderer/components/data-view/raw-source-wizard/shared';
const enterMenu = async (el: HTMLElement) => {
  f.keyDown(el, { key: 'Enter' });
  return await s.findByRole('menu');
};
const select = async (label: string, option: string | RegExp) => {
  const trigger = s.getByRole('combobox', { name: label });
  f.keyDown(trigger, { key: 'Enter' });
  await click(await s.findByRole('option', { name: option }));
  return trigger;
};
it('T01 试跑草稿，关闭诊断保持版本注释且不发布', async () => {
  const a = await editor();
  const note = document.querySelector('textarea')!;
  type(note, '保留零值');
  await click(within(id('no-trial')).getByRole('button'));
  expect(a.testRun).toHaveBeenCalledWith('p', expect.any(Number), 2);
  if (!s.queryByRole('dialog')) await go('trial-failure');
  await click(within(s.getByRole('dialog')).getByLabelText('关闭'));
  expect(s.queryByRole('dialog')).toBeNull();
  expect(document.querySelector('textarea')!.value).toBe('保留零值');
  expect(a.publish).not.toHaveBeenCalled();
});
it('T02 基于 v1 切到 Node 并打开模型菜单，不触发生成', async () => {
  const a = await editor();
  await click(text('scripts.editor.editRules'));
  expect((await select('基于版本', /v1/)).textContent).toContain('v1');
  expect((await select('脚本语言', 'Node.js')).textContent).toContain('Node.js');
  await enterMenu(s.getByText('无模型').closest('button')!);
  expect(s.getByRole('menuitem').textContent).toContain('管理模型');
  expect(a.generateDraft).not.toHaveBeenCalled();
});
it('T03 代码对照按同一文件从差异切完整', async () => {
  const file = { path: 'helper.py', content: 'x=2' };
  const view = vi.fn();
  render(
    <WorkbenchCodeReviewPane
      files={[file]}
      selectedFile={file}
      selectedFilePath={file.path}
      showingFix={true}
      diffBaseContent="x=1"
      codeView="diff"
      codeCopied={false}
      focusLine={null}
      changeMarkers={{}}
      onCodeViewChange={view}
      onCopyCode={vi.fn()}
      onSelectFilePath={vi.fn()}
    />
  );
  await select(i18n.t('fixError.viewDiff'), i18n.t('fixError.viewFull'));
  expect(view).toHaveBeenCalledWith('full');
});
it('T04 自定义处理的模型开合只请求菜单不改规则', async () => {
  const open = vi.fn(),
    patch = vi.fn();
  render(
    <CustomizeRulesStep
      dataProcessing={{ strategy: 'customize', rulePrompt: '原文' }}
      selectedSkillNames={[]}
      appConfig={null}
      disabled={false}
      modelMenuOpen={false}
      onModelMenuOpenChange={open}
      onPatchProcessing={patch}
    />
  );
  f.keyDown(s.getByText('无模型').closest('button')!, { key: 'Enter' });
  await waitFor(() => expect(open).toHaveBeenCalledWith(true));
  expect(patch).not.toHaveBeenCalled();
});
it('T05 分组改名输入后按 Esc 不保存', async () => {
  const open = vi.fn(),
    submit = vi.fn();
  render(<GroupNameDialog open initialName="订单" onOpenChange={open} onSubmit={submit} />);
  const el = await s.findByRole('textbox');
  type(el, 'temp');
  f.keyDown(el, { key: 'Escape' });
  await waitFor(() => expect(open).toHaveBeenCalledWith(false));
  expect(submit).not.toHaveBeenCalled();
});
it('T06 原始表分组解散只触发指定组', async () => {
  const group = { id: 'a', name: '订单', scope: 'raw' },
    del = vi.fn();
  render(
    <table>
      <tbody>
        <GroupHeaderRow
          colSpan={2}
          group={group}
          count={2}
          collapsed={false}
          onToggle={vi.fn()}
          onDelete={del}
          onRename={vi.fn()}
        />
      </tbody>
    </table>
  );
  const menu = await enterMenu(s.getByLabelText(i18n.t('data.groups.actions')));
  await click(within(menu).getByText(i18n.t('data.groups.delete')));
  expect(del.mock.calls).toEqual([[group]]);
});
it('T07 子菜单只触发选中项', async () => {
  const a = vi.fn(),
    b = vi.fn();
  render(
    <DataMoreMenu
      items={[
        {
          key: 'sub',
          label: '移动',
          children: [
            { key: 'a', label: '甲', onClick: a },
            { key: 'b', label: '乙', onClick: b },
          ],
        },
      ]}
    />
  );
  const menu = await enterMenu(s.getByRole('button'));
  f.keyDown(within(menu).getByText('移动').closest('[role=menuitem]')!, { key: 'ArrowRight' });
  await click(await s.findByText('乙'));
  expect(a).not.toHaveBeenCalled();
  expect(b).toHaveBeenCalledOnce();
});
it('T08 向导底部仅配置激活，另外两项禁用；非切换行为', () => {
  render(<ConfigTabBar tr={(k) => k} />);
  expect(
    within(s.getByRole('tablist'))
      .getAllByRole('tab')
      .map((t) => [t.getAttribute('aria-selected'), (t as HTMLButtonElement).disabled])
  ).toEqual([
    ['true', false],
    ['false', true],
    ['false', true],
  ]);
});
it('T10 试跑失败后只撤销当前修复，不重跑或发布', async () => {
  const a = await editor();
  let reject!: (e: Error) => void;
  a.generateDraft.mockImplementationOnce(() => new Promise((_, no) => (reject = no)));
  await go('editor-trial');
  await go('trial-failure');
  type(s.getByTestId('fix-error-note'), '保留原票号');
  await click(s.getByTestId('fix-error-fix'));
  await waitFor(() => expect(a.generateDraft).toHaveBeenCalledOnce());
  const input = a.generateDraft.mock.calls[0][0];
  expect(input.baseVersion).toBe(2);
  expect(input.fix).toBeTruthy();
  expect(input.progressId).toBeTruthy();
  await go('agent-cancel');
  expect(a.cancelGenerate.mock.calls).toEqual([[input.progressId]]);
  await act(async () => reject(new Error('cancelled')));
  expect(a.publish).not.toHaveBeenCalled();
  expect(a.testRun).toHaveBeenCalledOnce();
  expect(s.queryByTestId('script-agent-cancel')).toBeNull();
});
