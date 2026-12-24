// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import i18n from './i18n-test';
import { ScriptTimeline } from '../../src/renderer/components/scripts/ScriptTimeline';
import { ScriptRulesStep } from '../../src/renderer/components/scripts/ScriptRulesStep';
import { ScriptReview } from '../../src/renderer/components/scripts/ScriptReview';
import { ScriptResultPane } from '../../src/renderer/components/scripts/ScriptResultPane';
import { ScriptMetadataSection } from '../../src/renderer/components/scripts/ScriptMetadataSection';
import { ChatScriptCards } from '../../src/renderer/components/message/ChatScriptCards';
import type { ScriptPackageVersion } from '../../src/shared/automation/script-package';
const actions = vi.hoisted(() => ({ openScriptEditor: vi.fn(), openChatScriptDialog: vi.fn() }));
vi.mock('../../src/renderer/store', () => ({
  useAppStore: (read: (state: typeof actions) => unknown) => read(actions),
}));
vi.mock('../../src/renderer/components/secrets/secrets-ui', () => ({ SecretsEditor: () => null }));
vi.mock('../../src/renderer/components/GlassDataGridPreview', () => ({
  GlassDataGridPreview: () => null,
}));
const v: ScriptPackageVersion = {
  version: 2,
  createdAt: 1,
  updatedAt: 3,
  status: 'draft',
  entry: 'main.py',
  runtime: 'python',
  source: 'rule',
  rulePrompt: 'Keep totals',
};
const pkg = {
  id: 'pkg',
  name: 'Totals',
  versionCount: 2,
  entry: v.entry,
  dir: '/qa',
  depsReady: true,
  draft: v,
  runtime: v.runtime,
};
const trial = { ok: true, installedDeps: false, durationMs: 15, log: 'trial QA' };
const item = (id: string) => screen.getByTestId(id) as HTMLButtonElement;
const tap = (id: string) => fireEvent.click(item(id));
afterEach(cleanup);
beforeEach(async () => {
  await i18n.changeLanguage('zh');
});
it('版本：点击目标序号、打开管理；忙时禁用两者，空列表不允许管理', () => {
  const props = {
    versions: [v, { ...v, version: 1 }],
    notes: {},
    editing: false,
    selected: 2,
    prompt: '',
    base: null,
    onOpen: vi.fn(),
    onManage: vi.fn(),
    shortTime: String,
  };
  const { rerender } = render(<ScriptTimeline {...props} disabled={false} />);
  const byVersion = (n: number) => screen.getByText(`v${n}`).closest('button')!;
  expect(byVersion(2).getAttribute('aria-current')).toBe('true');
  fireEvent.click(byVersion(1));
  tap('script-versions');
  expect(props.onOpen.mock.calls).toEqual([[1]]);
  expect(props.onManage).toHaveBeenCalledOnce();
  rerender(<ScriptTimeline {...props} disabled />);
  expect(item('script-versions').disabled).toBe(true);
  expect(byVersion(1).disabled).toBe(true);
  rerender(<ScriptTimeline {...props} versions={[]} disabled={false} />);
  expect(item('script-versions').disabled).toBe(true);
});
it('审核：查看代码、修复异常结果和修改草稿说明；发布版只读', () => {
  const props = {
    version: v,
    trial,
    time: '12:00',
    testing: false,
    failed: false,
    onFix: vi.fn(),
    note: '',
    onChange: vi.fn(),
    onCode: vi.fn(),
    disabled: false,
    children: null,
  };
  const { rerender } = render(<ScriptReview {...props} />);
  tap('script-view-code');
  tap('script-result-wrong');
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'updated' } });
  expect(props.onCode).toHaveBeenCalledOnce();
  expect(props.onFix).toHaveBeenCalledOnce();
  expect(props.onChange.mock.calls).toEqual([['updated']]);
  rerender(<ScriptReview {...props} disabled />);
  expect((screen.getByRole('textbox') as HTMLTextAreaElement).disabled).toBe(true);
  rerender(<ScriptReview {...props} version={{ ...v, status: 'published' }} />);
  expect(screen.queryByRole('textbox')).toBeNull();
});
it('审核：展开、收起日志，替换试运行或进入执行态不保留旧内容', () => {
  const props = {
    version: v,
    trial,
    time: '12:00',
    testing: false,
    failed: false,
    onFix: vi.fn(),
    note: '',
    onChange: vi.fn(),
    onCode: vi.fn(),
    disabled: false,
    children: null,
  };
  const { rerender } = render(<ScriptReview {...props} />);
  tap('script-view-log');
  expect(screen.getByText('trial QA').hidden).toBe(false);
  tap('script-view-log');
  expect(screen.queryByText('trial QA')).toBeNull();
  tap('script-view-log');
  rerender(
    <ScriptReview
      {...props}
      failed
      trial={{ ...trial, ok: false, error: 'rejected', log: 'new' }}
    />
  );
  expect(screen.queryByText('trial QA')).toBeNull();
  expect(item('script-view-log').getAttribute('aria-expanded')).toBe('false');
  tap('script-view-log');
  expect(screen.getByText(/rejected/).textContent).toBe('rejected\nnew');
  expect(screen.queryByTestId('script-result-wrong')).toBeNull();
  rerender(<ScriptReview {...props} testing />);
  expect(screen.queryByTestId('script-view-log')).toBeNull();
});
it('试运行：只调回调一次，执行时隐藏重入入口，失败转修复弹窗', () => {
  const props = {
    testing: false,
    trial: null,
    trialFailedHere: false,
    trialReport: null,
    trialPreview: null,
    onRun: vi.fn(),
    onOpenTrialFixDialog: vi.fn(),
  };
  const { rerender } = render(<ScriptResultPane {...props} />);
  fireEvent.click(screen.getByRole('button', { name: '试运行' }));
  expect(props.onRun).toHaveBeenCalledOnce();
  rerender(<ScriptResultPane {...props} testing />);
  expect(screen.queryByRole('button')).toBeNull();
  rerender(
    <ScriptResultPane
      {...props}
      trialFailedHere
      trial={{ ...trial, ok: false }}
      trialReport={{ message: 'input missing', traceback: '', frames: [] }}
    />
  );
  expect(screen.getByTitle('input missing')).toBeTruthy();
  tap('script-result-fix');
  expect(props.onOpenTrialFixDialog).toHaveBeenCalledOnce();
  expect(props.onRun).toHaveBeenCalledOnce();
});
it('规则：展开聚焦、变更草稿、Esc 收起，生成时只读', () => {
  const props = {
    rulePrompt: 'draft',
    generating: false,
    baseVersion: null,
    baseOptions: [{ label: 'New', value: 'scratch' }],
    runtime: 'python' as const,
    summary: null,
    appConfig: null,
    modelMenuOpen: false,
    onRulePromptChange: vi.fn(),
    onBaseVersionChange: vi.fn(),
    onRuntimeChange: vi.fn(),
    onModelMenuOpenChange: vi.fn(),
    onModelConfigSetSelect: vi.fn(),
  };
  const { rerender } = render(<ScriptRulesStep {...props} />);
  const input = item('script-rule-prompt');
  const toggle = screen.getByRole('button', { name: i18n.t('scripts.editor.expand') });
  fireEvent.click(toggle);
  expect(document.activeElement).toBe(input);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  fireEvent.change(input, { target: { value: 'next' } });
  expect(props.onRulePromptChange.mock.calls).toEqual([['next']]);
  fireEvent.keyDown(input, { key: 'Escape' });
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  rerender(<ScriptRulesStep {...props} generating />);
  expect(item('script-rule-prompt').disabled).toBe(true);
});
it('来源：无脚本包或对话已删不可打开；可用时只定位原会话与目录', () => {
  const props = {
    summary: null,
    secretsKey: 1,
    generating: false,
    origin: { sessionId: 'origin', sessionTitle: 'Local', turn: 2 },
    originSessionExists: false,
    runtimeLabel: String,
    onOpenFolder: vi.fn(),
    onOpenOriginSession: vi.fn(),
  };
  const { rerender } = render(<ScriptMetadataSection {...props} />);
  const folder = () => screen.getByRole('button', { name: '打开文件夹' }) as HTMLButtonElement;
  expect(folder().disabled).toBe(true);
  expect(item('script-origin-open').disabled).toBe(true);
  rerender(
    <ScriptMetadataSection {...props} packageId={pkg.id} summary={pkg} originSessionExists />
  );
  fireEvent.click(folder());
  tap('script-origin-open');
  expect(props.onOpenFolder).toHaveBeenCalledOnce();
  expect(props.onOpenOriginSession.mock.calls).toEqual([['origin']]);
});
it('对话：回链打开审核；运行中无 ID 禁用，失败任务可查看且不重复卡片', () => {
  const sessionId = 'local';
  const info = { sessionId, packages: [pkg] };
  const { rerender } = render(<ChatScriptCards sessionTitle="Local" info={info} />);
  tap('chat-script-backlink-open');
  expect(actions.openScriptEditor.mock.calls).toEqual([[{ packageId: 'pkg', step: 'review' }]]);
  const job = () => within(item('chat-script-job')).getByRole('button') as HTMLButtonElement;
  rerender(
    <ChatScriptCards
      sessionTitle="Local"
      info={{ ...info, job: { status: 'running', sessionId } }}
    />
  );
  expect(job().disabled).toBe(true);
  rerender(
    <ChatScriptCards
      sessionTitle="Local"
      info={{ ...info, job: { status: 'failed', sessionId, packageId: 'pkg', error: 'offline' } }}
    />
  );
  expect(screen.queryByTestId('chat-script-backlink')).toBeNull();
  expect(screen.getByText(/offline/)).toBeTruthy();
  fireEvent.click(job());
  expect(actions.openScriptEditor).toHaveBeenCalledTimes(2);
  expect(actions.openScriptEditor).toHaveBeenLastCalledWith({ packageId: 'pkg', step: 'review' });
});
it('对话转脚本：无目标按钮禁用，有目标只打开对应轮次并带入时间', () => {
  const target = {
    turn: 3,
    userMessageId: 'user',
    anchorId: 'answer',
    userText: 'qa',
    answer: 'done',
    fetches: [],
    results: [],
    needsAuth: false,
    cancelled: false,
    proposed: true,
    messageIds: ['answer'],
  };
  const info = { sessionId: 'local', packages: [] };
  const { rerender } = render(
    <ChatScriptCards sessionTitle="Local" info={{ ...info, proposal: { target: null } }} />
  );
  expect(item('chat-script-proposal-convert').disabled).toBe(true);
  rerender(
    <ChatScriptCards
      sessionTitle="Local"
      info={{ ...info, proposal: { target, scheduleTime: '09:30' } }}
    />
  );
  tap('chat-script-proposal-convert');
  expect(actions.openChatScriptDialog.mock.calls).toEqual([
    [{ sessionId: 'local', messageId: 'answer', scheduleTime: '09:30' }],
  ]);
  expect(actions.openScriptEditor).not.toHaveBeenCalled();
});
