import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(p, 'utf8');

describe('config / detail views use the flush group variant', () => {
  const css = read('src/renderer/styles/globals.css');

  it('defines a descendant flush variant and keeps the default inset .ui-group card', () => {
    expect(css).toContain('.ui-config-flush .ui-group');
    expect(css).toContain('margin: var(--space-group) var(--space-inset) 0;');
    expect(css).toContain('.ui-config-flush {\n  padding: 4px 20px 20px;');
    expect(css).toContain('border-radius: var(--radius-group);');
    expect(css).toMatch(
      /\.ui-config-flush \.ui-group:not\(\.ui-group-fill\) > ul[^{]*\{[^}]*padding-right: 10px;/s
    );
  });

  it('applies the variant to the config / detail bodies', () => {
    expect(read('src/renderer/components/data-view/raw-table-editor-workbench.tsx')).toContain(
      'ui-config-flush'
    );
    expect(read('src/renderer/components/data-view/result-tables/ResultTableEditor.tsx')).toContain(
      'ui-config-flush'
    );
    expect(read('src/renderer/components/settings/schedule/AutomationDetailView.tsx')).toContain(
      'ui-config-flush'
    );
    expect(
      read('src/renderer/components/data-view/cloud-datasource/cloud-datasource-forms.tsx')
    ).toContain('configFlushBodyClass');
    expect(read('src/renderer/components/data-view/data-view-styles.ts')).toContain(
      "export const configFlushBodyClass = 'ui-config-flush min-h-0 flex-1 overflow-auto bg-surface'"
    );
    expect(read('src/renderer/components/data-view/raw-source-detail.tsx')).toContain(
      'configFlushBodyClass'
    );
    expect(read('src/renderer/components/data-view/raw-source-detail.tsx')).not.toContain(
      'groupClass'
    );
    const workbench = read('src/renderer/components/data-view/raw-table-editor-workbench.tsx');
    const results = read('src/renderer/components/data-view/result-tables/ResultTableEditor.tsx');
    expect(workbench).toContain(
      '<TabsContent value="automation" className={configFlushBodyClass}>'
    );
    expect(results).toContain('<TabsContent value="automation" className={configFlushBodyClass}>');
    expect(read('src/renderer/components/data-view/raw-tables.tsx')).not.toContain(
      'configFlushBodyClass'
    );
  });

  it('leaves the wizard on the inset groupClass', () => {
    expect(read('src/renderer/components/data-view/raw-source-wizard/shared.tsx')).toContain(
      "export const groupClass = 'ui-group ui-form-flush !mx-0 !mb-2 !mt-0 bg-surface'"
    );
    expect(
      read('src/renderer/components/data-view/cloud-datasource/cloud-datasource-forms.tsx')
    ).not.toContain('groupClass');
  });
});
