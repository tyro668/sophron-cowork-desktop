/**
 * Tools for headless editor agents (script packages, raw-table normalizers): file tools confined
 * to one working directory, bash with that directory as cwd, and web fetch / search.
 */
import { lstatSync } from 'fs';
import { dataOperationMessage } from '../utils/harness-messages';
import path from 'path';
import { Type } from 'typebox';
import type { AgentTool } from '@earendil-works/pi-agent-core';
import {
  createBashTool,
  createEditTool,
  createLsTool,
  createReadTool,
  createWriteTool,
  type BashToolOptions,
} from '@earendil-works/pi-coding-agent';
import { createWindowsBashOperations } from './windows-bash-operations';
import { duckDuckGoSearch } from '../tools/web-search';
import { buildExecEnv } from '../exec-guard/env';
import { redactOutput } from '../exec-guard/redact';
import { ensureExecAllowed, wrapShellCommand } from '../exec-guard/sandbox';
import { checkAgentCommand } from '../exec-guard/command-policy';
import { localHostRefusal } from '../exec-guard/local-refs';
import { guardedFetch } from '../exec-guard/ssrf';

/** Tool list element (tools differ in their parameter schemas). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyAgentTool = AgentTool<any>;

/** Folders inside a workspace the agent may never write (git, deps, app state). */
const PROTECTED_DIRS = new Set(['.git', '.sophron', '.venv', 'node_modules', '__pycache__']);
const DEFAULT_BASH_TIMEOUT_SECONDS = 120;
const FETCH_BODY_LIMIT = 20_000;

export const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

function isInside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

function resolveWorkspacePath(root: string, value: unknown, write: boolean): string | null {
  const raw = typeof value === 'string' && value.trim() ? value.trim().replace(/^@/, '') : '.';
  const target = path.resolve(root, raw);
  if (!isInside(root, target)) return null;
  let current = root;
  for (const part of path.relative(root, target).split(path.sep)) {
    const name = part.toLowerCase();
    if (name === '.sophron' || name === '.git' || (write && PROTECTED_DIRS.has(name))) return null;
    current = path.join(current, part);
    // Check every existing component, including dangling links and parents of new files.
    const stat = lstatSync(current, { throwIfNoEntry: false });
    if (stat && !stat.isDirectory() && (!stat.isFile() || stat.nlink > 1)) return null;
  }
  return target;
}

function guardPath(
  tool: AnyAgentTool,
  options: WorkspaceToolsOptions,
  write = false
): AnyAgentTool {
  return {
    ...tool,
    execute: async (id, params, signal, onUpdate) => {
      const target = resolveWorkspacePath(path.resolve(options.dir), params.path, write);
      if (!target) {
        if (!write) options.onReadDenied?.();
        throw new Error(dataOperationMessage('accessDenied'));
      }
      return tool.execute(id, { ...params, path: target }, signal, onUpdate);
    },
  };
}

export interface WorkspaceToolsOptions {
  /** The only folder file tools may write; bash runs here. */
  dir: string;
  onReadDenied?: () => void;
  /** Include bash (network exploration, running code). */
  bash?: boolean;
  /** Include webfetch / websearch. */
  web?: boolean;
  /** Package secrets for bash (as env vars); their values are redacted from tool output. */
  env?: Record<string, string>;
}

/** read / ls / write / edit confined to `dir`. */
export function createWorkspaceTools(options: WorkspaceToolsOptions): AnyAgentTool[] {
  const root = path.resolve(options.dir);
  const tools: AnyAgentTool[] = [
    guardPath(createReadTool(root), options),
    guardPath(createLsTool(root), options),
    guardPath(createWriteTool(root), options, true),
    guardPath(createEditTool(root), options, true),
  ];
  if (options.bash) tools.push(createWorkspaceBashTool(root, options.env ?? {}));
  if (options.web) tools.push(createWebFetchTool(), createWebSearchTool());
  return tools;
}

/**
 * bash for the agent: allowlisted env (plus package secrets), command policy, OS sandbox that
 * only exposes the workspace (read-write) and the runtimes; output is redacted.
 */
function createWorkspaceBashTool(root: string, secrets: Record<string, string>): AnyAgentTool {
  const sandboxed = process.platform !== 'win32';
  const options: BashToolOptions = {
    exposeSessionEnvironment: false,
    spawnHook: (context) => ({
      ...context,
      cwd: root,
      env: buildExecEnv(secrets),
      command: sandboxed
        ? wrapShellCommand(context.command, { writable: [root], cwd: root })
        : context.command,
    }),
    ...(process.platform === 'win32' ? { operations: createWindowsBashOperations() } : {}),
  };
  const tool = createBashTool(root, options);
  const secretValues = Object.values(secrets);
  return {
    ...tool,
    execute: async (
      id: string,
      params: { command: string; timeout?: number },
      signal?: AbortSignal,
      onUpdate?: never
    ) => {
      const refused = checkAgentCommand(String(params.command ?? '')) ?? localHostRefusal(root);
      if (refused) throw new Error(refused);
      await ensureExecAllowed('bash');
      try {
        const result = await tool.execute(
          id,
          params.timeout != null ? params : { ...params, timeout: DEFAULT_BASH_TIMEOUT_SECONDS },
          signal,
          onUpdate
        );
        return redactToolResult(result, secretValues);
      } catch (error) {
        // No `cause`: the original message may contain secret values.
        // eslint-disable-next-line preserve-caught-error
        throw new Error(
          redactOutput(error instanceof Error ? error.message : String(error), secretValues)
        );
      }
    },
  } as AnyAgentTool;
}

function redactToolResult<T>(result: T, secrets: string[]): T {
  const value = result as { content?: Array<{ type: string; text?: string }> };
  if (!value || !Array.isArray(value.content)) return result;
  return {
    ...value,
    content: value.content.map((part) =>
      part.type === 'text' && typeof part.text === 'string'
        ? { ...part, text: redactOutput(part.text, secrets) }
        : part
    ),
  } as T;
}

const webFetchSchema = Type.Object({
  url: Type.String({ description: 'http(s) URL' }),
  headers: Type.Optional(
    Type.Record(Type.String(), Type.String(), {
      description:
        'Request headers, e.g. {"Referer": "https://site/"}. A browser User-Agent is sent by default.',
    })
  ),
  method: Type.Optional(Type.Union([Type.Literal('GET'), Type.Literal('POST')])),
  body: Type.Optional(Type.String({ description: 'POST body (send Content-Type in headers)' })),
  offset: Type.Optional(Type.Number({ description: 'Start of the body slice (chars)' })),
});

export function createWebFetchTool(): AgentTool<typeof webFetchSchema> {
  return {
    name: 'webfetch',
    label: 'webfetch',
    description:
      'Fetch a URL and return status, content type, selected headers and the body (first 20000 chars from offset). Use it to look at pages, JS bundles and JSON APIs.',
    parameters: webFetchSchema,
    async execute(_id, params, signal) {
      const url = new URL(params.url);
      if (!['http:', 'https:'].includes(url.protocol)) throw new Error('只支持 http/https');
      // Public hosts only: every redirect hop is resolved and checked (no localhost / LAN).
      const response = await guardedFetch(url, {
        method: params.method ?? 'GET',
        headers: { 'User-Agent': BROWSER_USER_AGENT, ...(params.headers ?? {}) },
        body: params.method === 'POST' ? params.body : undefined,
        signal: signal
          ? AbortSignal.any([signal, AbortSignal.timeout(20_000)])
          : AbortSignal.timeout(20_000),
      });
      const body = await response.text();
      const offset = Math.max(0, Math.floor(params.offset ?? 0));
      const slice = body.slice(offset, offset + FETCH_BODY_LIMIT);
      const headers = ['content-type', 'content-length', 'location', 'set-cookie']
        .map((name) => [name, response.headers.get(name)] as const)
        .filter(([, value]) => value)
        .map(([name, value]) => `${name}: ${name === 'set-cookie' ? '(set)' : value}`);
      const text = [
        `URL: ${response.url || url.href}`,
        `Status: ${response.status}`,
        ...headers,
        `Body length: ${body.length}`,
        '',
        slice,
        offset + FETCH_BODY_LIMIT < body.length
          ? `\n[Truncated: ${body.length - offset - FETCH_BODY_LIMIT} more chars, pass offset=${offset + FETCH_BODY_LIMIT}]`
          : '',
      ].join('\n');
      return { content: [{ type: 'text', text: redactOutput(text) }], details: undefined };
    },
  };
}

const webSearchSchema = Type.Object({ query: Type.String() });

export function createWebSearchTool(): AgentTool<typeof webSearchSchema> {
  return {
    name: 'websearch',
    label: 'websearch',
    description: 'Web search (DuckDuckGo instant answers). Returns a short abstract and links.',
    parameters: webSearchSchema,
    async execute(_id, params) {
      return {
        content: [{ type: 'text', text: await duckDuckGoSearch(params.query) }],
        details: undefined,
      };
    },
  };
}
