import type { ContentBlock } from './contracts';

const SNIPPET_LEADING_CHARS = 28;
const SNIPPET_MAX_LENGTH = 96;

export function extractPlainTextFromBlocks(blocks: ContentBlock[] | string): string {
  if (typeof blocks === 'string') {
    return blocks;
  }
  if (!Array.isArray(blocks)) {
    return '';
  }
  const parts: string[] = [];
  for (const block of blocks) {
    if (!block || typeof block !== 'object') continue;
    if (block.type === 'text' && typeof block.text === 'string' && block.text.trim()) {
      parts.push(block.text.trim());
    }
  }
  return parts.join(' ');
}

export function extractPlainTextFromStoredContent(rawContent: string): string {
  if (!rawContent) return '';
  try {
    const parsed = JSON.parse(rawContent) as unknown;
    if (typeof parsed === 'string') {
      return parsed;
    }
    if (Array.isArray(parsed)) {
      return extractPlainTextFromBlocks(parsed as ContentBlock[]);
    }
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'type' in parsed &&
      parsed.type === 'text' &&
      'text' in parsed &&
      typeof parsed.text === 'string'
    ) {
      return parsed.text;
    }
    return '';
  } catch {
    return rawContent;
  }
}

// A trigram tokenizer alone cannot find a one- or two-character Han term.
// Pad each Han run, preserving substrings: 上海市 -> |上|海|市|. The markers
// are for indexing only; final matching always uses the original visible text.
export function searchableTrigrams(text: string): string {
  return text.replace(/[\u3400-\u9fff]+/gu, (run) => '|' + run.split('').join('|') + '|');
}

export function buildMatchSnippet(plainText: string, normalizedQuery: string): string | undefined {
  const collapsed = plainText.replace(/\s+/g, ' ').trim();
  if (!collapsed || !normalizedQuery) return undefined;

  const lower = collapsed.toLowerCase();
  const matchIndex = lower.indexOf(normalizedQuery);
  if (matchIndex < 0) return undefined;

  const start = Math.max(0, matchIndex - SNIPPET_LEADING_CHARS);
  const end = Math.min(collapsed.length, start + SNIPPET_MAX_LENGTH);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < collapsed.length ? '…' : '';
  return `${prefix}${collapsed.slice(start, end).trim()}${suffix}`;
}
