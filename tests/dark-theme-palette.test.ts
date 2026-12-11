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
