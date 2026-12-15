import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  FIXED_TAB_WIDTH,
  fixedTabGroupWidth,
  fixedTabWidthClass,
  bottomTabBarClass,
} from '../src/renderer/components/data-view/shared';

describe('fixed equal tab width', () => {
  it('uses one shared width; 3 tabs = cloud tree width', () => {
    expect(FIXED_TAB_WIDTH).toBe(112);
    expect(fixedTabWidthClass).toContain(`w-[${FIXED_TAB_WIDTH}px]`);
    expect(fixedTabGroupWidth(3)).toBe(336);
  });
  it('uses the top tab width for the data header and cloud tree', () => {
    const page = readFileSync('src/renderer/features/data/pages/DataViewPage.tsx', 'utf8');
    const analysisSidebar = readFileSync(
      'src/renderer/components/data-view/analysis-space/AnalysisSpaceSidebar.tsx',
      'utf8'
    );
    const datasourceSidebar = readFileSync(
      'src/renderer/components/data-view/cloud-datasource/CloudDatasourceSidebar.tsx',
      'utf8'
    );
    expect(page).toContain('className={fixedUnderlineTabTriggerClass}');
    expect(analysisSidebar).toContain('style={{ width: fixedTabGroupWidth(3) }}');
    expect(datasourceSidebar).toContain('style={{ width: fixedTabGroupWidth(3) }}');
  });

  it('loads equal-width bottom segments without needing the data workspace', () => {
    expect(bottomTabBarClass).toContain('dw-bottom-tabs');
    const css = readFileSync('src/renderer/styles/bottom-tabs.css', 'utf8');
    expect(readFileSync('src/renderer/main.tsx', 'utf8')).toContain('./styles/bottom-tabs.css');
    expect(css).not.toContain('.data-workspace');
    expect(css).toMatch(/grid-auto-columns: minmax\(74px, 1fr\)/);
  });

  it.each([
    'analysis-space/AnalysisSpaceContentList',
    'raw-source-detail',
    'raw-table-editor-workbench',
    '../scripts/script-package-workbench',
    'result-tables/ResultTableEditor',
  ])('uses the same bottom tabs for %s', (component) => {
    const src = readFileSync(`src/renderer/components/data-view/${component}.tsx`, 'utf8');
    expect(src).toContain('bottomTabBarClass');
    expect(src).toContain('<TabsList className={bottomTabListClass}');
    expect(src).toContain('className={bottomTabTriggerClass}');
    expect(src).not.toContain('data-fixed-tab');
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
  it('sit in the shared bottom bar with the data pager on the right', () => {
    const src = readFileSync(
      'src/renderer/components/data-view/data-pipelines/workflow/WorkflowInspector.tsx',
      'utf8'
    );
    expect(src).toContain('bottomTabBarClass');
    expect(src).toContain('<TabsList className={bottomTabListClass}');
    expect(src).toContain('className={bottomTabTriggerClass}');
    expect(src).not.toContain('data-fixed-tab');
    expect(src.indexOf('data-testid="inspector-tabs"')).toBeGreaterThan(
      src.indexOf('</TabsContent>')
    );
  });
});
