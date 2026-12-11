import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8');

describe('all configuration UIs use the unified rounded-card style', () => {
  it('operator form grid is a grey rounded card with pill controls and no cell grid lines', () => {
    const css = read('src/renderer/components/workflow-forms/shared/form-grid.css');
    expect(css).toMatch(
      /\.opg-frame\s*\{[^}]*border-radius:\s*16px[^}]*background:\s*var\(--color-surface-muted\)/
    );
    expect(css).toMatch(/\.opg-c\s*\{[^}]*border:\s*0;/);
    expect(css).not.toMatch(/\.opg-c\s*\{[^}]*border-right:/);
    expect(css).toMatch(/\.opg-c\.ctl\s*\{[^}]*border-radius:\s*9999px/);
  });

  it('form rows and group titles have no per-property horizontal rules', () => {
    const css = read('src/renderer/styles/globals.css');
    expect(css).toMatch(/\.ui-form-row\s*\{[^}]*border-bottom:\s*0/);
    expect(css).toMatch(/\.ui-group-title\s*\{[^}]*border-bottom:\s*0/);
  });

  it('model config, automation actions and pipeline logs/DSL panes are card-based without row dividers', () => {
    for (const file of [
      'src/renderer/components/settings/SettingsAPI.tsx',
      'src/renderer/components/ApiConfigSetManager.tsx',
      'src/renderer/components/settings/schedule/action-config-editors.tsx',
      'src/renderer/components/settings/schedule/editorPanels.tsx',
      'src/renderer/components/data-view/data-pipelines/workflow/WorkflowRunLogsPanel.tsx',
    ]) {
      const src = read(file);
      expect(src, file).not.toContain('border-b border-border-subtle');
      expect(src, file).not.toContain('divide-y divide-border-subtle');
      expect(src, file).not.toContain('border-l border-border-subtle');
    }
    expect(read('src/renderer/components/settings/SettingsAPI.tsx')).toContain(
      'rounded-2xl bg-surface-muted'
    );
    expect(read('src/renderer/components/data-view/WorkflowOperatorConfigPanel.tsx')).toContain(
      'rounded-2xl border border-border-subtle bg-surface'
    );
  });

  it('AGENTS.md documents the unified config style with no flat exceptions', () => {
    const agents = read('AGENTS.md');
    expect(agents).toContain('所有配置界面统一为圆角卡片风格');
    expect(agents).toContain('禁止逐项横线分隔');
  });
});
