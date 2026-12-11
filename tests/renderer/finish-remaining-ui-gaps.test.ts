import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  pillPrimaryClass,
  pillFooterClass,
  roundIconButtonClass,
  darkTooltipClass,
} from '../../src/renderer/components/ui/pill-styles';
import { titleCellClass } from '../../src/renderer/components/data-view/raw-source-wizard/shared';

const R = 'src/renderer/components/';
const read = (p: string) => readFileSync(R + p, 'utf8');

describe('remaining 千问办公-style UI gaps', () => {
  it('shared pill helpers: charcoal primary, round icon, padded footer, dark tooltip', () => {
    expect(pillPrimaryClass).toContain('rounded-full');
    expect(pillPrimaryClass).toContain('bg-primary');
    expect(pillPrimaryClass).not.toContain('bg-accent');
    expect(roundIconButtonClass).toContain('rounded-full');
    expect(pillFooterClass).toContain('justify-end');
    expect(pillFooterClass).not.toContain('border-t');
    expect(darkTooltipClass).toContain('bg-tooltip');
  });

  it('titleCellClass is a pill, not a vertical-divider cell', () => {
    expect(titleCellClass).toContain('rounded-full');
    expect(titleCellClass).not.toContain('border-l');
  });

  it.each([
    'settings/connectors/McpServerForm.tsx',
    'workflow-forms/shared/GlassExpressionInput.tsx',
    'workflow-forms/calculate-field/CalculationFunctionWizard.tsx',
    'scripts/script-package-workbench.tsx',
    'chat-script/ChatToScriptDialog.tsx',
    'data-view/WorkbenchActionBarCells.tsx',
    'data-view/fix-error-panel.tsx',
    'data-view/WorkbenchCodeReviewPane.tsx',
    'data-view/cloud-space.tsx',
    'data-view/raw-table-preview-dialog.tsx',
  ])('%s has no flush border-l divider cells or accent-filled primaries', (file) => {
    const src = read(file);
    expect(src).not.toMatch(/ui-accent-cell[^"]*border-l/);
    expect(src).not.toMatch(/h-full[^"`]*border-l border-border-subtle/);
    expect(src).not.toMatch(/bg-accent text-accent-foreground hover:bg-accent-hover/);
    expect(src).not.toContain('divide-y');
  });

  it('expression editor and calc wizard use pill footers and no left accent bar', () => {
    const expr = read('workflow-forms/shared/GlassExpressionInput.tsx');
    const calc = read('workflow-forms/calculate-field/CalculationFunctionWizard.tsx');
    for (const src of [expr, calc]) {
      expect(src).not.toContain('border-l-2 border-l-accent');
      expect(src).toContain('pillPrimaryClass');
    }
    expect(expr).not.toContain('shadow-[inset_0_-2px_0_var(--color-accent)]');
    expect(expr).toContain('roundIconButtonClass');
  });

  it('selected rows use rounded highlight without inset left accent bars', () => {
    for (const file of [
      'settings/skills/SkillTablePrimitives.tsx',
      'settings/SettingsConnectors.tsx',
      'data-view/cloud-datasource/CloudDatasourceSidebar.tsx',
      'data-view/analysis-space/AnalysisSpaceSidebar.tsx',
      'data-view/group-ui.tsx',
      'data-view/raw-table-tree.tsx',
      'data-view/raw-table-version-history.tsx',
    ]) {
      expect(read(file)).not.toMatch(/shadow-\[inset_[23]px_0_0_var\(--color-accent\)\]/);
    }
  });

  it('permission dialog: rounded details card and charcoal pill primary', () => {
    const src = read('PermissionDialog.tsx');
    expect(src).not.toContain('divide-y');
    expect(src).toContain('rounded-full bg-primary');
    expect(src).not.toContain('rounded-lg bg-accent');
  });

  it('pipeline header back button is a pill without a right divider', () => {
    const src = read('data-view/data-pipelines/workflow/PipelineHeader.tsx');
    expect(src).toContain('w-[232px]');
    expect(src).not.toContain('border-r border-border-subtle px-4');
  });

  it('tooltips are dark (bg-tooltip), not bordered surface boxes', () => {
    expect(read('chat/ChatHeader.tsx')).toContain('rounded-full bg-tooltip');
    expect(read('data-view/result-tables/ResultTablePrimitives.tsx')).toContain('bg-tooltip');
    expect(read('data-view/raw-source-wizard/shared.tsx')).not.toContain(
      'border border-border bg-surface px-2.5 py-1.5'
    );
  });
});
