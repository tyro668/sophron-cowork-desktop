import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const stylesPath = path.resolve(process.cwd(), 'src/renderer/styles/globals.css');

describe('dark theme palette', () => {
  it('uses the neutral grey dark palette for the default theme', () => {
    const source = fs.readFileSync(stylesPath, 'utf8');
    expect(source).toContain('--color-background: #1f1f1f;');
    expect(source).toContain('--color-surface: #262626;');
    expect(source).toContain('--color-text-primary: #ededed;');
  });

  it('uses the white / light-grey palette for the light theme', () => {
    const source = fs.readFileSync(stylesPath, 'utf8');
    expect(source).toContain('--app-backdrop: #f8f8f8;');
    expect(source).toContain('--color-background: #ffffff;');
    expect(source).toContain('--color-surface-active: #e9e9e9;');
    expect(source).toContain('--color-text-primary: #141414;');
    expect(source).toContain('--color-primary: #333333;');
  });

  it('keeps the accent replaceable through semantic palettes', () => {
    const source = fs.readFileSync(stylesPath, 'utf8');
    expect(source).toContain('--color-accent: #26c265;');
    expect(source).toContain('--color-accent-hover: #20a656;');
    expect(source).not.toContain('Neutral palette re-hued');
    for (const theme of ['lake', 'lavender', 'orange', 'rose']) {
      expect(source).toContain(`:root:not(.light)[data-accent-theme='${theme}']`);
      expect(source).toContain(`:root.light[data-accent-theme='${theme}']`);
    }
  });
});

describe('accent theme switching', () => {
  const source = fs.readFileSync(stylesPath, 'utf8');
  const themes = ['mint', 'lake', 'lavender', 'orange', 'rose'];
  const accentVars = [
    '--color-accent:',
    '--color-accent-hover:',
    '--color-accent-muted:',
    '--color-accent-text:',
    '--color-accent-rgb:',
    '--color-accent-muted-rgb:',
    '--color-accent-text-rgb:',
  ];

  function block(selector: string): string {
    const start = source.indexOf(`${selector} {`);
    expect(start, `missing block ${selector}`).toBeGreaterThan(-1);
    return source.slice(start, source.indexOf('\n  }', start));
  }

  it('defines explicit light and dark accent token blocks for every color scheme', () => {
    for (const theme of themes) {
      for (const selector of [
        `:root:not(.light)[data-accent-theme='${theme}']`,
        `:root.light[data-accent-theme='${theme}']`,
      ]) {
        const body = block(selector);
        for (const v of accentVars) expect(body, `${selector} ${v}`).toContain(v);
      }
    }
  });

  it('accent blocks only touch accent tokens so the neutral chrome stays grey', () => {
    for (const theme of themes) {
      for (const selector of [
        `:root:not(.light)[data-accent-theme='${theme}']`,
        `:root.light[data-accent-theme='${theme}']`,
      ]) {
        const names = [...block(selector).matchAll(/--([a-z-]+):/g)].map((m) => m[1]);
        for (const n of names) {
          expect(n, `${selector} sets non-accent token --${n}`).toMatch(
            /^color-(accent|brand-mark)/
          );
        }
      }
    }
  });

  it('applies data-accent-theme for every scheme (including mint) at runtime', () => {
    const app = fs.readFileSync(path.resolve(process.cwd(), 'src/renderer/App.tsx'), 'utf8');
    expect(app).toContain("setAttribute('data-accent-theme', settings.accentTheme || 'mint')");
    expect(app).not.toContain("accent !== 'mint'");
  });

  it('keeps accent visible: selected states and the active rail icon use accent tokens', () => {
    const read = (p: string) => fs.readFileSync(path.resolve(process.cwd(), p), 'utf8');
    expect(read('src/renderer/components/sidebar/SidebarActivityRail.tsx')).toContain(
      'bg-accent text-accent-foreground'
    );
    expect(read('src/renderer/components/ui/tabs.tsx')).toContain('bg-accent-muted text-accent');
    expect(read('src/renderer/components/SettingsPanel.tsx')).toContain('bg-accent-muted');
    expect(read('src/renderer/components/settings/SettingsGeneral.tsx')).toContain(
      "swatch: '#26c265'"
    );
  });
});
