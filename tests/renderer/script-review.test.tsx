// @vitest-environment happy-dom
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { ScriptTestRunResult } from '../../src/shared/automation/script-package';
import { ScriptReview } from '../../src/renderer/components/scripts/ScriptReview';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
afterEach(cleanup);

function review(trial: ScriptTestRunResult | null, testing = false) {
  return (
    <ScriptReview
      trial={trial}
      version={{
        version: 2,
        status: 'draft',
        entry: 'main.py',
        source: 'rule',
        runtime: 'python',
        createdAt: 1,
        updatedAt: 1,
      }}
      testing={testing}
      failed={trial?.ok === false}
      time="12:00"
      onFix={vi.fn()}
      note=""
      onChange={vi.fn()}
      onCode={vi.fn()}
      disabled={false}
    >
      <div data-testid="trial-pane" />
    </ScriptReview>
  );
}
const result = { ok: true, durationMs: 20, installedDeps: false, log: 'internal trial log' };

it.each([true, false])('shows logs after the script button only on demand (ok=%s)', (ok) => {
  const view = render(review({ ...result, ok, error: ok ? undefined : 'trial failed' }));
  const pane = view.getByTestId('trial-pane');
  expect(view.queryByRole('tablist', { hidden: true })).toBeNull();
  const toggle = view.getByTestId('script-view-log');
  expect(toggle.previousElementSibling).toBe(view.getByTestId('script-view-code'));
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(view.container.textContent).not.toContain(result.log);
  fireEvent.click(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  const log = document.getElementById(toggle.getAttribute('aria-controls')!);
  expect(log?.textContent).toBe(ok ? result.log : `trial failed\n${result.log}`);
  expect(view.getByTestId('trial-pane')).toBe(pane);
  fireEvent.click(toggle);
  expect(view.container.textContent).not.toContain(result.log);
});

it('does not display old logs during or after another run', () => {
  const view = render(review(result));
  fireEvent.click(view.getByTestId('script-view-log'));
  view.rerender(review(result, true));
  expect(view.queryByTestId('script-view-log')).toBeNull();
  expect(view.container.textContent).not.toContain(result.log);
  view.rerender(review({ ...result, log: '' }));
  const toggle = view.getByTestId('script-view-log');
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(toggle);
  expect(view.getByText('scripts.editor.noLogs')).toBeTruthy();
  view.rerender(review(null));
  expect(view.queryByTestId('script-view-log')).toBeNull();
});
