// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ScriptReview } from '../../src/renderer/components/scripts/ScriptReview';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
afterEach(cleanup);

it.each([true, false])('renders the trial pane directly without tabs or log text (ok=%s)', (ok) => {
  const view = render(
    <ScriptReview
      trial={{ ok, durationMs: 20, installedDeps: false, log: 'internal trial log' }}
      version={null}
      testing={false}
      failed={!ok}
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
  expect(view.getByTestId('trial-pane')).toBeTruthy();
  expect(view.queryByRole('tablist', { hidden: true })).toBeNull();
  expect(view.container.textContent).not.toContain('internal trial log');
});
