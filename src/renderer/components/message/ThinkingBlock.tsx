// Collapsible "thinking" row for models that expose reasoning traces.
import { Suspense, lazy, useState, memo } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronRight, Brain } from 'lucide-react';
import { PanelErrorBoundary } from '../PanelErrorBoundary';

const MessageMarkdown = lazy(() =>
  import('../MessageMarkdown').then((module) => ({ default: module.MessageMarkdown }))
);

// Render **bold** markers in thinking preview text.
// Only handles double-asterisk bold to avoid false positives with single * in math/code.
function renderThinkingPreview(raw: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const regex = /\*\*(.+?)\*\*/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = regex.exec(raw)) !== null) {
    if (match.index > lastIndex) {
      parts.push(raw.slice(lastIndex, match.index));
    }
    parts.push(
      <strong key={key++} className="font-medium not-italic">
        {match[1]}
      </strong>
    );
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < raw.length) {
    parts.push(raw.slice(lastIndex));
  }
  return parts;
}

function extractPreviewSnippet(text: string, isStreaming?: boolean): string {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const rawSource = isStreaming ? (lines.at(-1) ?? text.trim()) : (lines[0] ?? text.trim());
  const source = rawSource.replace(/^#{1,6}\s+/, '');
  let preview = source.length > 96 ? `${source.substring(0, 93)}...` : source;
  // Strip a trailing unclosed ** that truncation may have created
  preview = preview.replace(/\*{1,2}(?:\.{3})?$/, (m) => (m.endsWith('...') ? '...' : ''));
  // Strip an unmatched leading ** (e.g. a bold title whose closing ** was truncated or on the next line)
  const boldMarkerCount = (preview.match(/\*\*/g) ?? []).length;
  if (boldMarkerCount % 2 === 1 && preview.startsWith('**')) {
    preview = preview.slice(2).trimStart();
  }
  return preview;
}

interface ThinkingBlockProps {
  block: { type: 'thinking'; thinking: string };
  isStreaming?: boolean;
}

export const ThinkingBlock = memo(function ThinkingBlock({
  block,
  isStreaming,
}: ThinkingBlockProps) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const text = block.thinking || '';
  if (!text) return null;

  const previewNodes = renderThinkingPreview(extractPreviewSnippet(text, isStreaming));

  return (
    <div className="min-w-0">
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        aria-expanded={expanded}
        className="group/thinking inline-flex max-w-full items-center gap-2 py-0.5 text-left transition-colors"
      >
        <span
          className={`flex h-4 w-4 flex-shrink-0 items-center justify-center ${
            isStreaming ? 'text-accent' : 'text-text-muted'
          }`}
        >
          {isStreaming ? (
            <span className="stream-pulse h-2 w-2 rounded-full bg-accent" aria-hidden="true" />
          ) : (
            <Brain className="h-3.5 w-3.5" />
          )}
        </span>
        <span
          className={`flex-shrink-0 text-[13px] ${
            isStreaming
              ? 'stream-shimmer-text font-medium text-text-primary'
              : 'text-text-secondary group-hover/thinking:text-text-primary'
          }`}
        >
          {isStreaming ? t('messageCard.thinkingActive') : t('messageCard.thinking')}
        </span>
        {!expanded && (
          <span className="min-w-0 truncate text-[12.5px] text-text-muted/70">{previewNodes}</span>
        )}
        <ChevronRight
          className={`h-3.5 w-3.5 flex-shrink-0 text-text-muted/70 transition-all ${
            expanded ? 'rotate-90 opacity-100' : 'opacity-0 group-hover/thinking:opacity-100'
          }`}
        />
      </button>

      {expanded && (
        <div
          className={`mb-1.5 ml-2 mt-1.5 animate-fade-in border-l pb-0.5 pl-3.5 ${
            isStreaming ? 'border-accent/40' : 'border-border-subtle'
          }`}
        >
          <div className="prose-chat max-w-none text-[12.5px] leading-relaxed text-text-secondary">
            <PanelErrorBoundary
              name="ThinkingMarkdown"
              fallback={<div className="whitespace-pre-wrap">{text}</div>}
            >
              <Suspense fallback={<div className="whitespace-pre-wrap">{text}</div>}>
                <MessageMarkdown normalizedText={text} isStreaming={isStreaming} />
              </Suspense>
            </PanelErrorBoundary>
          </div>
        </div>
      )}
    </div>
  );
});
