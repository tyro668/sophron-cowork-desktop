import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8');
const D = 'src/renderer/components/';

describe('AI generate dialog and automation header errors', () => {
  it('AI generate dialog uses a spaced card, inset rounded notices and right-aligned pill footer', () => {
    const src = read(D + 'data-view/data-pipelines/DataPipelineAiGenerateDialog.tsx');
    expect(src).toContain('ui-form-flush space-y-3 rounded-2xl bg-surface-muted');
    expect(src).toContain('mt-3 flex items-start gap-2 rounded-xl bg-accent-muted/45');
    expect(src).toContain('flex flex-shrink-0 items-center justify-end gap-2 px-5 pb-4 pt-3');
    expect(src).not.toContain('grid h-11 flex-shrink-0 grid-cols-2 border-t');
    expect(src).not.toContain('border-t border-border-subtle bg-accent-muted/45');
  });

  it('no dialog keeps the old full-bleed 50/50 split footer', () => {
    for (const f of [
      'data-view/result-tables/ResultTableCreateDialog.tsx',
      'data-view/raw-table-cloud-source-dialog.tsx',
      'sidebar/SidebarLoginDialog.tsx',
    ]) {
      expect(read(D + f), f).not.toMatch(/grid (h-\d+ )?(flex-shrink-0 )?grid-cols-2 border-t/);
    }
  });

  it('automation cloud load errors move into the header after the title', () => {
    expect(read(D + 'settings/schedule/cloud-resource-selector.tsx')).toContain(
      '{error && !errorInHeader && ('
    );
    expect(read(D + 'settings/schedule/editorPanels.tsx')).toContain(
      '<AutomationHeaderErrorNotices'
    );
    expect(read(D + 'settings/schedule/AutomationDetailView.tsx')).toContain(
      '<AutomationErrorNoticesProvider>'
    );
    const notices = read(D + 'settings/schedule/automation-error-notices.tsx');
    expect(notices).toContain('rounded-full bg-error/10');
    expect(notices).toContain('data-testid="automation-header-errors"');
  });
});
