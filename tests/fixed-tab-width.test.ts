import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  FIXED_TAB_WIDTH,
  fixedTabGroupWidth,
  fixedTabWidthClass,
  bottomTabTriggerClass,
} from '../src/renderer/components/data-view/shared';

describe('fixed equal tab width', () => {
  it('uses one shared width; 3 tabs = cloud tree width', () => {
    expect(FIXED_TAB_WIDTH).toBe(112);
    expect(fixedTabWidthClass).toContain(`w-[${FIXED_TAB_WIDTH}px]`);
    expect(bottomTabTriggerClass).toContain(`w-[${FIXED_TAB_WIDTH}px]`);
    expect(fixedTabGroupWidth(3)).toBe(336);
  });
  it('is applied to data top tabs, cloud tree and cloud bottom tabs', () => {
    const page = readFileSync('src/renderer/features/data/pages/DataViewPage.tsx', 'utf8');
    const analysisSidebar = readFileSync(
      'src/renderer/components/data-view/analysis-space/AnalysisSpaceSidebar.tsx',
      'utf8'
    );
    const datasourceSidebar = readFileSync(
      'src/renderer/components/data-view/cloud-datasource/CloudDatasourceSidebar.tsx',
      'utf8'
    );
    const analysisSpaceList = readFileSync(
      'src/renderer/components/data-view/analysis-space/AnalysisSpaceContentList.tsx',
      'utf8'
    );
    expect(page).toContain('className={fixedUnderlineTabTriggerClass}');
    expect(analysisSidebar).toContain('style={{ width: fixedTabGroupWidth(3) }}');
    expect(datasourceSidebar).toContain('style={{ width: fixedTabGroupWidth(3) }}');
    expect(analysisSpaceList).toContain('${fixedTabWidthClass}');
  });
});

describe('automation page tabs', () => {
  it('places equally sized configuration and log tabs below the workspace', () => {
    const src = readFileSync('src/renderer/components/settings/SettingsSchedule.tsx', 'utf8');
    const css = readFileSync('src/renderer/features/automation/ui/automation.css', 'utf8');
    expect(src).toContain('<footer className="au-footer">');
    expect(src.indexOf('className="au-footer"')).toBeGreaterThan(src.indexOf('</main>'));
    expect(src).toContain("['automations', 'runs']");
    expect(src).toContain('aria-pressed={activeListTab === tab}');
    expect(css).toMatch(/\.au-segments button\s*\{\s*flex: 1;/);
  });
});

describe('operator inspector tabs', () => {
  it('use the fixed tab width, title + truncate, and scroll when narrow', () => {
    const src = readFileSync(
      'src/renderer/components/data-view/data-pipelines/workflow/WorkflowInspector.tsx',
      'utf8'
    );
    expect(src).toContain('${fixedTabWidthClass}');
    expect(src).toContain('title={tab.label}');
    expect(src).toContain('<span className="truncate">{tab.label}</span>');
    expect(src).toContain('overflow-x-auto');
    expect(src).not.toContain('px-3.5 text-[12px]');
  });
});
