import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const src = readFileSync(
  'src/renderer/components/data-view/result-tables/ResultTableEditor.tsx',
  'utf8'
);

describe('result table editor matches config design c09–c12', () => {
  it('重新运行 is a pill tool button, not a solid primary button', () => {
    expect(src).not.toContain('jade-primary-button border-l');
    expect(src).toContain(
      'my-auto inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3.5'
    );
  });
  it('basic info has 名称 + 来源类型/来源原始表; lineage has 打开加工 and 下游', () => {
    expect(src).toContain('data-testid="result-basic-name"');
    expect(src).toContain("t('data.resultTables.source.type')");
    expect(src).toContain("t('data.resultTables.source.rawTable')");
    expect(src).toContain("t('data.resultTables.lineage.openPipeline')");
    expect(src).toContain("t('data.resultTables.lineage.downstreamLabel')");
  });
  it('omits summary stat cards, uses RawTableTreeSelect for copy source, and moves delete to the top more menu', () => {
    expect(src).toContain('ui-config-flush min-h-0 flex-1 overflow-y-auto bg-surface');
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
});
