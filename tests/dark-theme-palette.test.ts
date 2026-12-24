import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const stylesPath = path.resolve(process.cwd(), 'src/renderer/styles/globals.css');

describe('dark theme palette', () => {
  it('uses the high-contrast neutral dark palette for the default theme', () => {
    const source = fs.readFileSync(stylesPath, 'utf8');
    expect(source).toContain('--color-background: #111515;');
    expect(source).toContain('--color-surface: #171c1b;');
    expect(source).toContain('--color-text-primary: #f0f4f3;');
  });

  it('uses the jade light palette with pure white elevated surfaces', () => {
    const source = fs.readFileSync(stylesPath, 'utf8');
    expect(source).toContain('--app-backdrop: #f7f8f8;');
    expect(source).toContain('--color-background: #ffffff;');
    expect(source).toContain('--color-surface: #ffffff;');
    expect(source).toContain('--color-text-primary: #151d1b;');
    expect(source).toContain('--color-text-secondary: #47524f;');
  });

  it('keeps the accent replaceable through semantic palettes', () => {
    const source = fs.readFileSync(stylesPath, 'utf8');
    expect(source).toContain('--color-accent: #32b89a;');
    expect(source).toContain('--color-accent-hover: #45cba9;');
    expect(source).toContain('--color-accent: #0f7d65;');
    expect(source).toContain('--color-cta: #0f7d65;');
    for (const theme of ['lake', 'lavender', 'orange', 'rose']) {
      expect(source).toContain(`:root:not(.light)[data-accent-theme='${theme}']`);
      expect(source).toContain(`:root.light[data-accent-theme='${theme}']`);
    }
  });
});
