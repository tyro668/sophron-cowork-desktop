// @vitest-environment happy-dom
import { AutomationRunLogPanel } from '../../src/renderer/components/settings/schedule/listPanels';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AutomationLogs } from '../../src/renderer/features/automation/ui/AutomationLogs';
import i18n from './i18n-test';
const tr = (k: string) => String(i18n.t(k));
afterEach(async () => {
  cleanup();
  await i18n.changeLanguage('en');
});
it.each(['条件不满足', ' AmOuNt '])(
  'S06 搜索业务失败原因 %s 后只显示金额规则，不检索底层运行 ID',
  async (q) => {
    await i18n.changeLanguage('zh');
    const entries = [
      '1 of 3 row(s) violate the assertion; check [amount] > 0',
      'row count 1 does not satisfy rows >= 2',
    ].map((reason, i) => ({
      automation: { id: String(i), name: ['订单', '销售'][i] },
      run: {
        status: 'failed',
        triggerReason: 'manual',
        startedAt: 1,
        createdAt: 1,
        finishedAt: 1,
        id: `hidden-id-${i}`,
        artifactCount: 0,
        error: `Expect failed at node check-node-${i}: ${reason}`,
      },
    }));
    render(
      <AutomationLogs
        entries={entries as never}
        automations={[]}
        isLoading={false}
        tr={tr}
        onRefresh={vi.fn()}
      />
    );
    const search = (value: string) =>
      fireEvent.change(screen.getByRole('textbox'), { target: { value } });
    search(q);
    expect(screen.queryByRole('button', { name: /订单/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /销售/ })).toBeNull();
    search('check-node-0');
    expect(screen.queryByRole('button', { name: /订单/ })).toBeNull();
    search('销售');
    expect(screen.getByRole('button', { name: /销售/ })).toBeTruthy();
  }
);

const search = (value: string) =>
  fireEvent.change(screen.getByRole('textbox'), { target: { value } });
const reason =
  'Expect failed at node secret-step: 1 of 3 row(s) violate the assertion; check [amount] > 0';
function setup(legacy = false) {
  const now = Date.now();
  const entries = [
    reason,
    reason.replace('secret-step', 'older-step'),
    'failure in /tmp/forensic.csv',
    null,
  ].map((error, i) => ({
    automation: { id: `job-${i}`, name: ['Alpha', 'Beta', 'Gamma', 'Delta'][i] },
    run: {
      id: `internal-${i}`,
      status: error ? 'failed' : 'succeeded',
      automationId: `job-${i}`,
      triggerReason: 'manual',
      startedAt: now - i * 2 * 86400000,
      createdAt: now - i * 2 * 86400000,
      finishedAt: now - i * 2 * 86400000,
      artifactCount: 0,
      error,
    },
  }));
  const onRefresh = vi.fn();
  const props = {
    entries: entries as never,
    automations: entries.map((x) => ({ ...x.automation, actionGraph: { nodes: [] } })) as never,
    tr,
    onRefresh,
    isLoading: false,
  };
  const Panel = legacy ? AutomationRunLogPanel : AutomationLogs;
  return { ...render(<Panel {...props} />), props, entries, onRefresh };
}
it.each([false, true])(
  '摘要查找 legacy=%s：仅查业务解释和名称，不查原始错误、路径、节点、内部ID',
  (legacy) => {
    const { onRefresh } = setup(legacy);
    for (const value of ['  AmOuNt ', 'CONDITION NOT MET', '1/3']) {
      search(value);
      expect(screen.queryAllByText('Alpha').length).toBeGreaterThan(0);
      expect(screen.queryAllByText('Beta').length).toBeGreaterThan(0);
      expect(screen.queryByText('Gamma')).toBeNull();
      expect(screen.queryByText('Delta')).toBeNull();
    }
    for (const value of [
      'secret-step',
      'internal-1',
      'Expect failed',
      'violate the assertion',
      'forensic.csv',
      'job-1',
      'no such text',
    ]) {
      search(value);
      expect(screen.getByText(tr('schedule.runsEmpty'))).toBeTruthy();
      expect(screen.queryByText(reason)).toBeNull();
      expect(screen.queryByText('Alpha')).toBeNull();
    }
    search('   ');
    expect(screen.queryAllByText('Delta').length).toBeGreaterThan(0);
    expect(onRefresh).not.toHaveBeenCalled();
  }
);
async function choose(name: string, label: string) {
  fireEvent.keyDown(screen.getByRole('combobox', { name }), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('option', { name: label }));
}
it('摘要与日期和状态取交集，切换、无匹配、还原选中行及详情同步，不重跑', async () => {
  const { onRefresh } = setup();
  search('amount');
  fireEvent.click(screen.getByRole('button', { name: /Beta/ }));
  const active = (name: string) =>
    expect(
      document.querySelector('button.au-log-row[aria-pressed="true"] strong')?.textContent
    ).toBe(name);
  active('Beta');
  expect(screen.getByText(reason.replace('secret-step', 'older-step'))).toBeTruthy();
  await choose('All time', 'Last 24 hours');
  active('Alpha');
  expect(screen.getByText(reason)).toBeTruthy();
  await choose('All statuses', 'Succeeded');
  expect(screen.getByText(tr('schedule.runsEmpty'))).toBeTruthy();
  expect(screen.queryByText(reason)).toBeNull();
  expect(document.querySelector('button.au-log-row')).toBeNull();
  await choose('All statuses', 'Failed');
  active('Alpha');
  await choose('All time', 'All time');
  active('Beta');
  search('Alpha');
  active('Alpha');
  search('');
  active('Beta');
  expect(onRefresh).not.toHaveBeenCalled();
});
it('列表刷新移除命中项时不残留旧详情，恢复命中自动选首条', () => {
  const { rerender, entries, props } = setup();
  search('amount');
  expect(screen.getByText(reason)).toBeTruthy();
  rerender(<AutomationLogs {...props} entries={entries.slice(2) as never} />);
  expect(screen.getByText(tr('schedule.runsEmpty'))).toBeTruthy();
  expect(screen.queryByText(reason)).toBeNull();
  rerender(<AutomationLogs {...props} entries={entries.slice(1) as never} />);
  expect(screen.getByText(reason.replace('secret-step', 'older-step'))).toBeTruthy();
  expect(screen.queryByText(reason)).toBeNull();
});
