import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const read = (relPath: string) => fs.readFileSync(path.resolve(ROOT, relPath), 'utf8');

function extractCssBlock(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\}`));
  return match?.[1] ?? '';
}

function readHexToken(block: string, tokenName: string): string | null {
  const escaped = tokenName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = block.match(new RegExp(`${escaped}:\\s*(#[0-9a-fA-F]{6})\\s*;`));
  return match ? match[1].toLowerCase() : null;
}

function relativeLuminance(hex: string): number {
  const channels = [hex.slice(1, 3), hex.slice(3, 5), hex.slice(5, 7)].map((part) => {
    const srgb = Number.parseInt(part, 16) / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

describe('crisp-contrast design system', () => {
  const globalsCss = read('src/renderer/styles/globals.css');
  const darkBlock = extractCssBlock(globalsCss, ':root');
  const lightBlock = extractCssBlock(globalsCss, ':root.light');

  it('defines crisp light-mode canvas, pure-white surface, border, CTA, tooltip, and text tokens', () => {
    expect(lightBlock).not.toBe('');

    const requiredLightTokens = [
      '--app-backdrop',
      '--color-background',
      '--color-background-secondary',
      '--color-surface',
      '--color-surface-muted',
      '--color-surface-hover',
      '--color-surface-active',
      '--color-border',
      '--color-border-muted',
      '--color-border-subtle',
      '--color-text-primary',
      '--color-text-secondary',
      '--color-text-muted',
      '--color-cta',
      '--color-cta-hover',
      '--color-cta-foreground',
      '--color-tooltip-bg',
      '--color-tooltip-text',
    ];

    for (const token of requiredLightTokens) {
      expect(lightBlock, `missing ${token} in :root.light`).toContain(`${token}:`);
    }

    const canvas = readHexToken(lightBlock, '--app-backdrop');
    const secondaryBg = readHexToken(lightBlock, '--color-background-secondary');
    const surface = readHexToken(lightBlock, '--color-surface');
    const textPrimary = readHexToken(lightBlock, '--color-text-primary');
    const textSecondary = readHexToken(lightBlock, '--color-text-secondary');
    const textMuted = readHexToken(lightBlock, '--color-text-muted');
    const ctaBg = readHexToken(lightBlock, '--color-cta');
    const ctaFg = readHexToken(lightBlock, '--color-cta-foreground');

    expect(surface).toBe('#ffffff');
    expect(canvas).not.toBeNull();
    expect(canvas).not.toBe('#ffffff');
    expect(secondaryBg).toBe(canvas);

    // High-contrast light text hierarchy on pure-white surfaces and neutral grey canvas.
    expect(textPrimary).not.toBeNull();
    expect(textSecondary).not.toBeNull();
    expect(textMuted).not.toBeNull();
    expect(contrastRatio(textPrimary!, surface!)).toBeGreaterThanOrEqual(12);
    expect(contrastRatio(textSecondary!, surface!)).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(textSecondary!, canvas!)).toBeGreaterThanOrEqual(6);
    expect(contrastRatio(textMuted!, surface!)).toBeGreaterThanOrEqual(4.5);

    // Light primary CTA uses vivid mint-emerald with white text (exceeds WCAG AA 4.5:1).
    expect(ctaBg).not.toBeNull();
    expect(ctaFg).not.toBeNull();
    expect(contrastRatio(ctaFg!, ctaBg!)).toBeGreaterThanOrEqual(5);
  });

  it('defines crisp dark-mode surface, text, CTA, and tooltip tokens', () => {
    expect(darkBlock).not.toBe('');

    const surface = readHexToken(darkBlock, '--color-surface');
    const background = readHexToken(darkBlock, '--color-background');
    const textPrimary = readHexToken(darkBlock, '--color-text-primary');
    const textSecondary = readHexToken(darkBlock, '--color-text-secondary');
    const ctaBg = readHexToken(darkBlock, '--color-cta');
    const ctaFg = readHexToken(darkBlock, '--color-cta-foreground');

    expect(background).not.toBeNull();
    expect(surface).not.toBeNull();
    expect(surface).not.toBe(background);
    expect(textPrimary).not.toBeNull();
    expect(textSecondary).not.toBeNull();
    expect(contrastRatio(textPrimary!, surface!)).toBeGreaterThanOrEqual(12);
    expect(contrastRatio(textSecondary!, surface!)).toBeGreaterThanOrEqual(7);
    expect(ctaBg).not.toBeNull();
    expect(ctaFg).not.toBeNull();
    expect(contrastRatio(ctaFg!, ctaBg!)).toBeGreaterThanOrEqual(12);
    expect(darkBlock).toContain('--color-tooltip-bg:');
    expect(darkBlock).toContain('--color-tooltip-text:');
  });

  it('defines all optional accent themes (lake, lavender, orange, rose) for both :root.light and dark', () => {
    const accentThemes = ['lake', 'lavender', 'orange', 'rose'] as const;
    const requiredAccentTokens = [
      '--color-accent',
      '--color-accent-hover',
      '--color-accent-muted',
      '--color-accent-text',
      '--color-accent-foreground',
    ];

    for (const theme of accentThemes) {
      const darkSelector = `:root:not(.light)[data-accent-theme='${theme}']`;
      const lightSelector = `:root.light[data-accent-theme='${theme}']`;

      const darkThemeBlock = extractCssBlock(globalsCss, darkSelector);
      const lightThemeBlock = extractCssBlock(globalsCss, lightSelector);

      expect(darkThemeBlock, `missing dark theme block for ${theme}`).not.toBe('');
      expect(lightThemeBlock, `missing light theme block for ${theme}`).not.toBe('');

      for (const token of requiredAccentTokens) {
        expect(darkThemeBlock, `missing ${token} in dark ${theme}`).toContain(`${token}:`);
        expect(lightThemeBlock, `missing ${token} in light ${theme}`).toContain(`${token}:`);
      }
    }
  });

  it('defaults accentTheme to mint in main config-store and renderer config-slice', () => {
    const configStore = read('src/main/config/config-store.ts');
    const configSlice = read('src/renderer/store/slices/config-slice.ts');

    expect(configStore).toMatch(/defaultConfig[\s\S]*?accentTheme:\s*'mint'/);
    expect(configSlice).toMatch(/defaultSettings[\s\S]*?accentTheme:\s*'mint'/);
  });

  it('exports all pill-styles.ts helpers using semantic tokens', () => {
    const pillStyles = read('src/renderer/components/ui/pill-styles.ts');
    const uiIndex = read('src/renderer/components/ui/index.ts');

    const expectedHelpers = [
      'pillPrimaryClass',
      'pillSecondaryClass',
      'pillGhostClass',
      'pillAccentClass',
      'pillDangerClass',
      'roundIconButtonClass',
      'pillFooterClass',
      'darkPillTooltipClass',
      'configCardClass',
      'configSectionTitleClass',
    ];

    for (const helper of expectedHelpers) {
      expect(pillStyles, `missing export ${helper} in pill-styles.ts`).toMatch(
        new RegExp(`export\\s+const\\s+${helper}\\b`)
      );
      expect(uiIndex, `missing re-export ${helper} in ui/index.ts`).toContain(helper);
    }

    // No hard-coded hex colors in pill-styles.ts; relies on semantic Tailwind tokens.
    expect(pillStyles).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(pillStyles).toContain('bg-cta');
    expect(pillStyles).toContain('text-cta-foreground');
    expect(pillStyles).toContain('bg-tooltip');
    expect(pillStyles).toContain('justify-end');
  });

  it('documents crisp-contrast and rounded-card rules in UI_STYLE_GUIDE.md and AGENTS.md', () => {
    const styleGuide = read('UI_STYLE_GUIDE.md');
    const agentsDoc = read('AGENTS.md');

    expect(styleGuide).toContain('对比度');
    expect(styleGuide).toContain('--color-text-primary');
    expect(styleGuide).toContain('--color-text-secondary');
    expect(styleGuide).toContain('--color-cta');
    expect(styleGuide).toContain('pillPrimaryClass');
    expect(styleGuide).toContain('pillFooterClass');
    expect(styleGuide).toContain('darkPillTooltipClass');
    expect(styleGuide).toContain('configCardClass');
    expect(styleGuide).toContain('mint');
    expect(styleGuide).toContain('lavender');
    expect(styleGuide).toContain('rounded-[20px]');

    expect(agentsDoc).toContain('UI_STYLE_GUIDE.md');
    expect(agentsDoc).toContain('pill-styles.ts');
    expect(agentsDoc).toContain('对比度');
  });
});
