import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const stylesPath = path.resolve(process.cwd(), 'src/renderer/styles/globals.css');

describe('dark theme palette', () => {
  it('uses the high-contrast neutral dark palette for the default theme', () => {
    const source = fs.readFileSync(stylesPath, 'utf8');
    expect(source).toContain('--color-background: #12151b;');
    expect(source).toContain('--color-surface: #1b1f28;');
    expect(source).toContain('--color-text-primary: #f3f5f8;');
  });

  it('uses the jade light palette with pure white elevated surfaces', () => {
    const source = fs.readFileSync(stylesPath, 'utf8');
    expect(source).toContain('--app-backdrop: #f4f7f6;');
    expect(source).toContain('--color-background: #ffffff;');
    expect(source).toContain('--color-surface: #ffffff;');
    expect(source).toContain('--color-text-primary: #18221f;');
    expect(source).toContain('--color-text-secondary: #4e5a58;');
  });

  it('keeps the accent replaceable through semantic palettes', () => {
    const source = fs.readFileSync(stylesPath, 'utf8');
    expect(source).toContain('--color-accent: #00d5c3;');
    expect(source).toContain('--color-accent-hover: #39e6d1;');
    expect(source).toContain('--color-accent: #00796f;');
    expect(source).toContain('--color-cta: #38edd6;');
    for (const theme of ['lake', 'lavender', 'orange', 'rose']) {
      expect(source).toContain(`:root:not(.light)[data-accent-theme='${theme}']`);
      expect(source).toContain(`:root.light[data-accent-theme='${theme}']`);
    }
  });
});
