import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(p, 'utf8');
const workbench = read('src/renderer/components/data-view/raw-table-editor-workbench.tsx');
const rulesStep = read('src/renderer/components/data-view/raw-table-editor/CustomizeRulesStep.tsx');
const reviewCode = read('src/renderer/components/data-view/WorkbenchCodeReviewPane.tsx');
const versionsDialog = read('src/renderer/components/data-view/WorkbenchVersionsDialog.tsx');
const consoleSrc = read('src/renderer/components/data-view/raw-table-generation-console.tsx');
const versions = read('src/renderer/components/data-view/raw-table-version-history.tsx');

describe('raw table 自定义 flow matches config design c15–c19', () => {
  it('处理流程 row keeps the › chevron separators without chip backgrounds', () => {
    const breadcrumb = read('src/renderer/components/data-view/WorkbenchActionBarCells.tsx');
    expect(workbench).toContain('data-testid="raw-customize-steps"');
    expect(workbench).toContain("t('data.rawTables.editor.customizeFlowLabel')");
    expect(breadcrumb).toContain('mx-2.5 h-3.5 w-3.5 flex-shrink-0 text-text-muted');
    expect(workbench).not.toContain('flex h-4.5 w-4.5 items-center justify-center rounded-full');
  });
  it('rules step: model above flush prompt, no secrets/examples rows, bottom action row', () => {
    const globalsCss = read('src/renderer/styles/globals.css');
    expect(rulesStep).toContain('ui-form-row ui-form-row-fill min-h-0 flex-1');
    expect(rulesStep).not.toContain('!pr-0');
    expect(globalsCss).toContain('.ui-form-row.ui-form-row-fill {\n  align-items: stretch;\n}');
    expect(rulesStep).toContain('ui-composer-flush min-h-0 flex-1');
    expect(rulesStep).toContain("t('data.rawTables.editor.customizeModelLabel')");
    expect(rulesStep).toContain('data-testid="raw-customize-prompt-count"');
    expect(rulesStep).not.toContain('SecretsEditor');
    expect(rulesStep).not.toContain('examplesLabel');
    expect(rulesStep.indexOf("t('data.rawTables.editor.customizeModelLabel')")).toBeLessThan(
      rulesStep.indexOf('ui-composer-flush min-h-0 flex-1')
    );
    expect(workbench).toContain('data-testid="raw-customize-actions"');
    expect(workbench).toContain(
      'className="ui-group flex min-h-[48px] flex-shrink-0 items-center gap-2.5 px-4 py-2"'
    );
    expect(workbench).not.toContain('!border-b-0');
    expect(workbench).toContain('data-testid="raw-customize-generate"');
    expect(workbench).not.toContain(
      'min-w-[8rem] items-center justify-center gap-1.5 rounded-lg bg-accent'
    );
  });
  it('generate step: status row, error kept in log, regenerate cell, no red banner', () => {
    expect(consoleSrc).toContain('data-testid="generation-status-row"');
    expect(consoleSrc).toContain('data-testid="generation-copy-log"');
    expect(consoleSrc).toContain('data-testid="generation-error-line"');
    expect(workbench).toContain('regenerateTestId="raw-customize-regenerate"');
    expect(workbench).not.toContain('mx-4 flex-shrink-0 rounded-lg border border-error/20');
  });
  it('review step: code pane directly in config tab without inline data grid, temporary modal preview for unconfirmed drafts', () => {
    expect(reviewCode).toContain(
      'flex h-10 flex-shrink-0 items-center justify-between gap-2 border-b border-border-subtle bg-surface px-3'
    );
    expect(reviewCode).toContain('pillGhostClass');
    // After an AI 修复 the header gains the 差异/全文 pill dropdown.
    expect(reviewCode).toContain("value: 'diff'");
    expect(reviewCode).toContain("value: 'full'");
    expect(reviewCode).toContain('rounded-full border border-border-muted bg-surface');
    expect(workbench).toContain('data-testid="raw-customize-preview-result"');
    expect(workbench).not.toContain('CustomizeReviewResultPane');
    expect(workbench.indexOf('data-testid="raw-customize-preview-result"')).toBeLessThan(
      workbench.indexOf('data-testid="raw-customize-pane"')
    );
    expect(workbench).toContain('data-testid="raw-customize-version-summary"');
    expect(workbench).toContain('data-testid="raw-customize-reedit"');
    expect(workbench).toContain('data-testid="raw-customize-actions"');
    expect(workbench).toContain('pillPrimaryClass');
    expect(workbench).toContain('pillSecondaryClass');
    expect(workbench).toContain('pillGhostClass');
    expect(versions).not.toContain('ring-1 ring-inset ring-accent/20');
  });
  it('version history: flush 6-column grid in a p-0 gap-0 dialog', () => {
    expect(versions).toContain('grid-cols-[96px_88px_108px_minmax(0,1fr)_108px_40px]');
    expect(versions).toContain('data-testid="normalizer-version-publish"');
    expect(workbench).toContain('headerTestId="normalizer-versions-header"');
    expect(versionsDialog).toContain('data-testid={headerTestId}');
    expect(versionsDialog).toContain('gap-0');
    expect(versionsDialog).not.toContain('className="w-full max-w-4xl p-5"');
  });
});
