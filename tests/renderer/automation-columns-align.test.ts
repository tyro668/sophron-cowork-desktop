import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const read = (f: string) => fs.readFileSync(path.resolve(process.cwd(), f), 'utf8');

describe('automation detail columns align on one grid', () => {
  const detail = read('src/renderer/components/settings/schedule/AutomationDetailView.tsx');
  const actions = read('src/renderer/components/settings/schedule/action-config-editors.tsx');
  const css = read('src/renderer/styles/globals.css');

  it('gives the left column a section header matching the actions header height', () => {
    expect(detail).toContain('data-testid="automation-basic-header"');
    expect(detail).toContain('flex min-h-9 items-center justify-between px-1');
    expect(detail).toContain("tr('schedule.basicConfigTitle')");
    expect(detail).toContain('flex min-w-0 flex-col gap-3');
    expect(actions).toContain('flex items-center justify-between px-1');
    expect(actions).toContain('flex min-w-0 flex-col gap-3');
  });

  it('uses 12px outer padding to line up with the px-3 header bar', () => {
    expect(detail).toContain('automation-detail-grid');
    expect(css).toMatch(/\.ui-config-flush\.automation-detail-grid\s*\{[^}]*padding:\s*12px/);
  });

  it('compensates classic scrollbar gutters on both columns', () => {
    expect(detail).toContain('useScrollbarGutterCompensation(leftColumnRef)');
    expect(detail).toContain('useScrollbarGutterCompensation(rightColumnRef)');
    expect(actions).toContain('ref={scrollRef}');
  });

  it('localizes the new left section header', () => {
    expect(JSON.parse(read('src/shared/i18n/locales/zh.json')).schedule.basicConfigTitle).toBe(
      '基础配置'
    );
    expect(JSON.parse(read('src/shared/i18n/locales/en.json')).schedule.basicConfigTitle).toBe(
      'Basic settings'
    );
  });
});
