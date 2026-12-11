import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const RENDERER_DIR = path.resolve(process.cwd(), 'src/renderer');

function collectRendererFiles(dir: string): string[] {
  const result: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      result.push(...collectRendererFiles(fullPath));
    } else if (/\.(?:ts|tsx|css)$/.test(entry.name)) {
      result.push(fullPath);
    }
  }
  return result;
}

const rendererFiles = collectRendererFiles(RENDERER_DIR).map((filePath) => ({
  relPath: path.relative(process.cwd(), filePath),
  content: readFileSync(filePath, 'utf8'),
}));

function findMatches(pattern: RegExp | string): string[] {
  const hits: string[] = [];
  for (const file of rendererFiles) {
    const matched =
      typeof pattern === 'string' ? file.content.includes(pattern) : pattern.test(file.content);
    if (matched) {
      hits.push(file.relPath);
    }
  }
  return hits;
}

describe('renderer QwenWork clean design regressions', () => {
  it('has zero full-height vertical divider cells (h-full ... border-l)', () => {
    expect(findMatches(/h-full[^"'`]*border-l/)).toEqual([]);
  });

  it('has zero rounded-none classes', () => {
    expect(findMatches('rounded-none')).toEqual([]);
  });

  it('has zero divide-y classes', () => {
    expect(findMatches('divide-y')).toEqual([]);
  });

  it('has zero border-l-2 left accent bars', () => {
    expect(findMatches('border-l-2')).toEqual([]);
  });

  it('raw-source-wizard uses pillFooterClass and pillPrimaryClass', () => {
    const wizard = readFileSync(
      path.resolve(process.cwd(), 'src/renderer/components/data-view/raw-source-wizard.tsx'),
      'utf8'
    );
    expect(wizard).toContain('pillFooterClass');
    expect(wizard).toContain('pillPrimaryClass');
  });

  it('composer panels use a 20px radius', () => {
    for (const file of [
      'src/renderer/components/chat/ChatComposerForm.tsx',
      'src/renderer/components/WelcomeView.tsx',
      'src/renderer/components/LlmPromptComposer.tsx',
    ]) {
      const source = readFileSync(path.resolve(process.cwd(), file), 'utf8');
      expect(source).toContain('rounded-[20px]');
    }
  });
});
