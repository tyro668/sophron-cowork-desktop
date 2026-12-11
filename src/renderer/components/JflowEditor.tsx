/**
 * CodeMirror 6 editor for jflow/1. All language intelligence comes from the Chevrotain-based
 * shared module: lexer tokens → decorations, parse/bind/validate → @codemirror/lint,
 * content assist + bound schema → @codemirror/autocomplete. Full reparse, debounced by lint.
 */
import { useEffect, useRef } from 'react';
import {
  autocompletion,
  startCompletion,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { linter, lintGutter, type Diagnostic } from '@codemirror/lint';
import { Compartment, EditorState, RangeSetBuilder } from '@codemirror/state';
import {
  Decoration,
  EditorView,
  ViewPlugin,
  keymap,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import {
  jflowCompletions,
  jflowHighlightTokens,
  jflowLintDiagnostics,
  jflowStepCompletions,
  jflowStepLint,
  applyJflowFix,
  type JflowCatalog,
  type JflowColumn,
} from '../../shared/jflow';
import type { JflowStepContext } from '../../shared/jflow';

const EMPTY_CATALOG: JflowCatalog = { tables: [] };

const marks = new Map<string, Decoration>();
const mark = (cls: string) => {
  let m = marks.get(cls);
  if (!m) marks.set(cls, (m = Decoration.mark({ class: `cm-jflow-${cls}` })));
  return m;
};

function buildDecorations(view: EditorView): DecorationSet {
  const b = new RangeSetBuilder<Decoration>();
  const text = view.state.doc.toString();
  for (const t of jflowHighlightTokens(text)) {
    if (t.cls === 'operator' || t.to <= t.from) continue;
    b.add(t.from, Math.min(t.to, text.length), mark(t.cls));
  }
  return b.finish();
}

const jflowHighlight = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = buildDecorations(view);
    }
    update(u: ViewUpdate) {
      if (u.docChanged) this.decorations = buildDecorations(u.view);
    }
  },
  { decorations: (v) => v.decorations }
);

const jflowTheme = EditorView.theme({
  '&': {
    height: '100%',
    fontSize: '12.5px',
    backgroundColor: 'var(--color-surface)',
    color: 'var(--color-text-primary)',
  },
  '&.cm-focused': {
    outline: 'none',
  },
  '.cm-scroller': {
    fontFamily: "'JetBrains Mono', 'SF Mono', Menlo, Consolas, monospace",
    lineHeight: '1.6',
  },
  '.cm-content': {
    padding: '10px 12px',
    caretColor: 'var(--color-accent)',
  },
  '.cm-gutters': {
    backgroundColor: 'var(--color-surface-muted)',
    color: 'var(--color-text-muted)',
    borderRight: '1px solid var(--color-border-subtle)',
  },
  '.cm-activeLineGutter': {
    backgroundColor: 'var(--color-surface-hover)',
  },
  '.cm-activeLine': {
    backgroundColor: 'color-mix(in srgb, var(--color-surface-hover) 55%, transparent)',
  },
  '.cm-tooltip': {
    borderRadius: '12px',
    overflow: 'hidden',
    border: '1px solid var(--color-border-muted)',
    backgroundColor: 'var(--color-surface)',
    color: 'var(--color-text-primary)',
    boxShadow: 'var(--shadow-elevated)',
  },
  '.cm-tooltip-autocomplete > ul > li': {
    padding: '4px 10px',
  },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
    backgroundColor: 'var(--color-accent-muted)',
    color: 'var(--color-accent-text, var(--color-accent))',
  },
  '.cm-jflow-verb': { color: 'var(--color-syntax-verb)', fontWeight: '600' },
  '.cm-jflow-keyword': { color: 'var(--color-syntax-keyword)' },
  '.cm-jflow-type': { color: 'var(--color-syntax-keyword)', fontWeight: '500' },
  '.cm-jflow-field': { color: 'var(--color-syntax-field)' },
  '.cm-jflow-string': { color: 'var(--color-syntax-string)' },
  '.cm-jflow-number': { color: 'var(--color-syntax-number)' },
  '.cm-jflow-comment': { color: 'var(--color-text-muted)', fontStyle: 'italic' },
  '.cm-jflow-pragma': { color: 'var(--color-text-muted)' },
  '.cm-jflow-ref': { color: 'var(--color-syntax-variable)', fontWeight: '500' },
  '.cm-jflow-param': { color: 'var(--color-syntax-namespace)' },
  '.cm-jflow-invalid': { textDecoration: 'underline wavy var(--color-error)' },
});

/** Single-step mode: the doc is one pipe step of a node with this type and input schema. */
export interface JflowEditorStep extends JflowStepContext {
  expectedType: string;
  columns: JflowColumn[] | null;
}

export interface JflowEditorProps {
  value: string;
  catalog?: JflowCatalog;
  step?: JflowEditorStep;
  readOnly?: boolean;
  onChange?: (value: string) => void;
  className?: string;
}

export function JflowEditor({
  value,
  catalog = EMPTY_CATALOG,
  step,
  readOnly = false,
  onChange,
  className,
}: JflowEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const catalogRef = useRef(catalog);
  const stepRef = useRef(step);
  stepRef.current = step;
  const onChangeRef = useRef(onChange);
  const ro = useRef(new Compartment());
  catalogRef.current = catalog;
  onChangeRef.current = onChange;

  useEffect(() => {
    if (!host.current) return;
    const complete = (ctx: CompletionContext): CompletionResult | null => {
      const doc = ctx.state.doc.toString();
      const r = stepRef.current
        ? jflowStepCompletions(doc, ctx.pos, stepRef.current.columns)
        : jflowCompletions(doc, ctx.pos, catalogRef.current);
      if (!r || r.options.length === 0) return null;
      if (
        !ctx.explicit &&
        r.from === ctx.pos &&
        !/[[('|]$/.test(ctx.state.sliceDoc(ctx.pos - 1, ctx.pos)) &&
        !r.options[0]?.label.startsWith('over')
      )
        return null;
      return { from: r.from, options: r.options, validFor: undefined };
    };
    const v = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: value,
        extensions: [
          history(),
          keymap.of([indentWithTab, ...defaultKeymap, ...historyKeymap]),
          jflowHighlight,
          jflowTheme,
          lintGutter(),
          linter(
            (ev) => {
              const doc = ev.state.doc.toString();
              const step = stepRef.current;
              const diagnostics = step
                ? jflowStepLint(doc, step)
                : jflowLintDiagnostics(doc, catalogRef.current);
              return diagnostics.map(({ fix, ...d }): Diagnostic => {
                // A per-node editor holds one step: multi-step rewrites belong to the workflow DSL.
                if (!fix || (step && fix.text.includes('\n'))) return d;
                return {
                  ...d,
                  actions: [
                    {
                      name: fix.title,
                      apply: (target) => {
                        const current = target.state.doc.toString();
                        target.dispatch({
                          changes: {
                            from: 0,
                            to: current.length,
                            insert: applyJflowFix(current, fix),
                          },
                        });
                      },
                    },
                  ],
                };
              });
            },
            { delay: 300 }
          ),
          autocompletion({ override: [complete], activateOnTyping: true }),
          EditorView.inputHandler.of((ev, _from, _to, text) => {
            if (
              text === '[' ||
              text === '|' ||
              text === "'" ||
              (text === ' ' && /\)\s*$/.test(ev.state.sliceDoc(Math.max(0, _from - 40), _from)))
            )
              setTimeout(() => startCompletion(ev), 0);
            return false;
          }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) onChangeRef.current?.(u.state.doc.toString());
          }),
          ro.current.of(EditorState.readOnly.of(readOnly)),
        ],
      }),
    });
    view.current = v;
    return () => {
      v.destroy();
      view.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const v = view.current;
    if (v && v.state.doc.toString() !== value) {
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } });
    }
  }, [value]);

  useEffect(() => {
    view.current?.dispatch({ effects: ro.current.reconfigure(EditorState.readOnly.of(readOnly)) });
  }, [readOnly]);

  return <div ref={host} className={className} data-testid="jflow-editor" />;
}
