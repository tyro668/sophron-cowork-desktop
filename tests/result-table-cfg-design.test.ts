import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const src = readFileSync(
  'src/renderer/components/data-view/result-tables/ResultTableEditor.tsx',
  'utf8'
);

describe('result table editor matches config design c09–c12', () => {
  it('重新运行 is a secondary pill button, not a solid primary button', () => {
    expect(src).not.toContain('jade-primary-button border-l');
    expect(src).toContain('pillSecondaryClass');
    expect(src).toContain("t('data.resultTables.editor.runPipeline')");
  });
  it('basic info has 名称 + 来源类型/来源原始表; lineage has 打开加工 and 下游', () => {
    expect(src).toContain('data-testid="result-basic-name"');
    expect(src).toContain("t('data.resultTables.source.type')");
    expect(src).toContain("t('data.resultTables.source.rawTable')");
    expect(src).toContain("t('data.resultTables.lineage.openPipeline')");
    expect(src).toContain('{copy.readers}');
  });
  it('omits summary stat cards, uses RawTableTreeSelect for copy source, and moves delete to the top more menu', () => {
    expect(src).toContain('configFlushBodyClass');
    expect(src).not.toContain('StatCard');
    expect(src).toContain('<RawTableTreeSelect');
    expect(src).not.toContain('ui-group-danger');
    expect(src).not.toContain('data-testid="result-danger-zone"');
    expect(src).toContain("t('data.resultTables.danger.deleteAction')");
  });
  it('data and automation tabs reuse the flush grid', () => {
    // The data tab is just the grid: no filter / search / column count / export bar.
    expect(src).not.toMatch(/enableFilters|onExport=/);
    expect(src).toMatch(/<ResultTableAutomations[\s\S]*?grid\s*\/>/);
    expect(src).toContain('<TabsContent value="automation" className={configFlushBodyClass}>');
  });
  it('aligns basic-info fields in a dedicated grid with inline source-type info control', () => {
    const css = readFileSync('src/renderer/components/data-view/workspace.css', 'utf8');
    expect(src).toContain('className="dw-result-fields"');
    expect(src).toContain('className="ui-form-value dw-result-inline-control"');
    expect(css).toContain('.dw-result-config .dw-result-fields');
    expect(css).toContain('.dw-result-config .dw-result-inline-control');
    expect(css).toContain('flex-wrap: nowrap;');
    expect(css).not.toContain('.dw-result-config .ui-group:first-child');
  });
});
