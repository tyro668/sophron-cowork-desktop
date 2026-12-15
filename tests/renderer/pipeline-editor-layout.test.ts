import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const W = 'src/renderer/components/data-view/data-pipelines/workflow/';
const read = (p: string) => readFileSync(p, 'utf8');

describe('pipeline editor layout', () => {
  it('header: ghost pill back button with no divider; 保存并运行 is charcoal pill CTA; canvas tools moved to canvas bar', () => {
    const editor = read(W + 'PipelineEditor.tsx');
    const header = read(W + 'PipelineHeader.tsx');
    expect(editor).toContain('grid-cols-[min(18vw,232px)_minmax(0,1fr)]');
    expect(header).toContain('pillGhostClass');
    expect(header).toContain('pillPrimaryClass');
    expect(header).not.toContain('w-[232px]');
    expect(header).toContain("t('data.workflow.runningShort')");
    expect(header).not.toContain("t('data.workflow.undo')");
    expect(header).not.toContain("t('data.workflow.tidyLayout')");
  });
  it('canvas toolbar: rounded white bar with pill controls; no floating Controls; rounded accent-aware MiniMap', () => {
    const s = read(W + 'WorkflowCanvas.tsx');
    expect(s).toContain('rounded-full');
    expect(s).toContain('bg-surface');
    for (const k of ['undo', 'redo', 'tidyLayout', 'zoomOut', 'zoomIn', 'fitView', 'toggleMinimap'])
      expect(s).toContain(`t('data.workflow.${k}')`);
    expect(s).not.toContain('<Controls');
    expect(s).toContain('borderRadius: 12');
    expect(s).toContain('nodeStrokeColor="var(--color-accent)"');
  });
  it('palette: clean rounded list items with accent-tinted hover, no left vertical bar', () => {
    const s = read(W + 'WorkflowOperatorPalette.tsx');
    expect(s).not.toContain('rounded-md border border-border-subtle');
    expect(s).not.toContain('border-b border-border-subtle px-2.5');
    expect(s).not.toContain('before:w-0.5 before:bg-accent');
    expect(s).toContain('rounded-xl');
    expect(s).toContain('hover:bg-accent-muted hover:text-accent');
  });
  it('step preview: soft table, header stats/preview pill, pager beside the bottom tabs', () => {
    const ui = read(W + 'WorkflowUi.tsx');
    expect(ui).toContain('data-testid="node-data-table"');
    expect(ui).toContain('data-testid="node-data-pager"');
    expect(ui).toContain('data-testid="node-data-page-size"');
    expect(ui).toContain('highlightColumns');
    const insp = read(W + 'WorkflowInspector.tsx');
    expect(insp).toContain('NODE_PREVIEW_PAGE_SIZES');
    expect(insp).toContain('data-testid="preview-to-here"');
    expect(insp).toContain('data-testid="node-data-stats"');
    expect(insp).toContain('WorkflowNodeDataPager');
    expect(insp).toContain('h-5 flex-shrink-0 items-center gap-1 rounded-full');
    const grid = read('src/renderer/components/GlassDataGridPreview.tsx');
    expect(grid).toContain('data-testid="grid-page-size"');
  });
});
