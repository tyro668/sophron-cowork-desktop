import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { formatNextRun } from '../src/renderer/components/settings/schedule/editorPanels';

const read = (f: string) => fs.readFileSync(path.resolve(process.cwd(), f), 'utf8');
const dir = 'src/renderer/components/settings/schedule/';
const detailView = read(dir + 'AutomationDetailView.tsx');

describe('automation editor follows config design c01–c04', () => {
  const panels = read(dir + 'editorPanels.tsx');
  const actions = read(dir + 'action-config-editors.tsx');

  it('uses full-width dropdowns for 触发方式 / 执行频率 / 处理方式 / 失败时 (no segments)', () => {
    expect(panels).not.toContain('SegmentedControl');
    expect(actions).not.toContain('SegmentedControl');
    for (const key of ['schedule.triggerMethod', 'schedule.frequency']) {
      expect(panels).toContain(`ariaLabel={tr('${key}')}`);
    }
    expect(actions).toContain("ariaLabel={tr('schedule.dataProcessModeLabel')}");
    expect(actions).toContain("ariaLabel={tr('schedule.onFailureLabel')}");
  });

  it('puts all groups in flush form cells and adds the 下次执行 row', () => {
    expect(detailView).toContain('ui-config-flush min-h-0 flex-1 overflow-y-auto md:grid');
    expect(panels.match(/ui-group ui-form-flush/g)?.length).toBeGreaterThanOrEqual(2);
    expect(actions).toContain('ui-group ui-form-flush');
    expect(panels).toContain('data-testid="automation-next-run"');
  });

  it('renders actions as grid rows with connector rows, not cards', () => {
    // No sequence-number column; steps reorder with 上移 / 下移.
    expect(actions).not.toContain('grid-cols-[40px_minmax(0,1fr)]');
    expect(actions).not.toContain('{index + 1}');
    expect(actions).toContain('data-testid="automation-action-connector"');
    expect(actions).not.toMatch(/<div className="ui-group bg-surface">/);
  });

  it('header actions are pills without dividers; 立即运行 is an accent-text pill, not a primary block', () => {
    expect(panels).toContain('ui-accent-cell h-8 rounded-full');
    expect(panels).not.toContain('border-l border-border-subtle');
    expect(panels).not.toContain('variant="primary"');
  });

  it('formats the next run as MM-DD weekday HH:mm', () => {
    const ts = new Date(2026, 9, 26, 9, 0).getTime();
    expect(formatNextRun(ts, 'zh-CN')).toBe('10-26 周一 09:00');
  });

  it('keeps automation rows on an equal 40px grid with no per-row horizontal rules', () => {
    const css = read('src/renderer/styles/globals.css');
    const controls = read(dir + 'editor-controls.tsx');
    expect(css).toMatch(/\.ui-group-title\s*\{[^}]*border-bottom:\s*0/);
    expect(css).toMatch(/\.ui-form-row\s*\{[^}]*border-bottom:\s*0/);
    expect(css).toMatch(/\.ui-form-flush\s+\.ui-form-row:last-child\s*\{[^}]*min-height:\s*40px/);
    expect(actions).not.toContain('border-b border-border-subtle');
    expect(actions).not.toContain('h-[30px]');
    expect(controls).not.toContain('h-[30px]');
  });
});
