import type { ScriptPackageFile } from '../../../shared/automation/script-package';
import { findLocalHostRefs } from '../../../shared/network-policy';
import { dataOperationMessage } from '../../utils/harness-messages';
import { ScriptPackageError } from './errors';

export class ScriptSourceError extends ScriptPackageError {
  constructor(key: 'blockedScriptSource' | 'scriptSourceChanged' | 'scriptOriginUnavailable') {
    super(dataOperationMessage(key), 'invalid');
  }
}

export function assertScriptSourceAllowed(text: string): void {
  if (findLocalHostRefs([{ path: 'source', content: text }]).length)
    throw new ScriptSourceError('blockedScriptSource');
}

function endpoints(text: string): string[] {
  const urls = new Set<string>();
  for (const value of text.match(/https?:\/\/[^\s"'<>，。；、）】)]+/gi) ?? []) {
    try {
      const url = new URL(value);
      assertScriptSourceAllowed(url.hostname);
      urls.add(url.origin + url.pathname.replace(/\/$/, ''));
    } catch (error) {
      if (error instanceof ScriptSourceError) throw error;
    }
  }
  return [...urls].sort();
}

function sourceFiles(files: ScriptPackageFile[]) {
  return files.filter(
    (f) =>
      /\.(?:json|py|js|ts|mjs|cjs)$/i.test(f.path) &&
      !/(?:^|\/)(?:package(?:-lock)?|manifest)\.json$/.test(f.path)
  );
}

// Keep the source contract stable across the agent's own tests and the outer repair loop.
// Ignore credentials, pagination, timeouts and other settings unrelated to the data mapping.
function sourceSignature(files: ScriptPackageFile[]) {
  const mappings: string[] = [];
  const visit = (value: unknown, path: string) => {
    if (!value || typeof value !== 'object') return;
    for (const [key, child] of Object.entries(value).sort(([a], [b]) => a.localeCompare(b))) {
      const name = path + '.' + key;
      if (
        /^(fields|field_?map(?:ping)?|rows_?path|columns|mapping|url|endpoint|base_?url|method)$/i.test(
          key
        )
      )
        mappings.push(name + '=' + JSON.stringify(child));
      else visit(child, name);
    }
  };
  const config = files.find((f) => f.path === 'config.json');
  if (config) {
    try {
      visit(JSON.parse(config.content), 'config');
    } catch {
      throw new ScriptSourceError('scriptOriginUnavailable');
    }
  }
  const manifest = files.find((file) => file.path === 'manifest.json');
  if (manifest) {
    try {
      const output = JSON.parse(manifest.content)?.output;
      if (output?.columns) mappings.push('output.columns=' + JSON.stringify(output.columns));
    } catch {
      /* Manifest validation reports incomplete drafts separately. */
    }
  }
  return JSON.stringify([
    endpoints(
      sourceFiles(files)
        .map((f) => f.content)
        .join('\n')
    ),
    mappings,
  ]);
}

export function createScriptSourceGuard(sources: string[], baseline?: ScriptPackageFile[]) {
  for (const text of sources) assertScriptSourceAllowed(text);
  const allowed = endpoints(sources.join('\n'));
  const allows = (url: string) => allowed.includes(url) || allowed.includes(new URL(url).origin);
  let signature = baseline ? sourceSignature(baseline) : undefined;
  let stopped: ScriptSourceError | undefined;
  const check = (files: ScriptPackageFile[]) => {
    if (stopped) throw stopped;
    try {
      if (findLocalHostRefs(files).length) throw new ScriptSourceError('blockedScriptSource');
      if (allowed.length) {
        const urls = endpoints(
          sourceFiles(files)
            .map((f) => f.content)
            .join('\n')
        );
        if (!urls.length || urls.some((url) => !allows(url)))
          throw new ScriptSourceError('scriptSourceChanged');
      }
      const current = sourceSignature(files);
      if (signature !== undefined && current !== signature)
        throw new ScriptSourceError('scriptSourceChanged');
      signature = current;
    } catch (error) {
      if (error instanceof ScriptSourceError) stopped = error;
      throw error;
    }
  };
  return check;
}
