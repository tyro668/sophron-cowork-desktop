/**
 * @module main/network/system-proxy
 *
 * Resolves outbound HTTP/HTTPS/SOCKS5 proxies from explicit environment
 * variables (HTTP_PROXY / HTTPS_PROXY / ALL_PROXY / NO_PROXY) and Electron's
 * OS-level proxy configuration (`session.defaultSession.resolveProxy`), and
 * installs a global Undici dispatcher so Node `fetch` and `WebSocket` follow
 * the same proxy rules as Chromium and local CLI tools.
 */
import { EventEmitter } from 'node:events';
import { app, session } from 'electron';
import {
  Agent,
  Client,
  Dispatcher,
  Pool,
  ProxyAgent,
  errors as undiciErrors,
  install as installUndiciGlobals,
  setGlobalDispatcher,
} from 'undici';
import { isLoopbackHostname } from '../../shared/network/loopback';
import { log, logWarn } from '../utils/logger';

export type ProxyProtocol = 'http:' | 'https:' | 'socks5:';

export interface ResolvedProxy {
  protocol: ProxyProtocol;
  host: string;
  port: number;
  uri: string;
  username?: string;
  password?: string;
}

export interface EnvProxyResolution {
  matched: boolean;
  proxy: ResolvedProxy | null;
}

export interface ResolveProxyOptions {
  env?: NodeJS.ProcessEnv;
  resolveSystemProxy?: (url: string) => Promise<string>;
}

const DEFAULT_HTTP_IDLE_TIMEOUT_MS = 300_000;
// Node's 250ms Happy Eyeballs default can abort valid connections on higher-latency networks.
const DEFAULT_AUTO_SELECT_FAMILY_ATTEMPT_TIMEOUT_MS = 2_000;
const MAX_CACHED_PROXY_AGENTS = 16;

const DEFAULT_PORTS: Record<string, number> = {
  'http:': 80,
  'https:': 443,
  'ws:': 80,
  'wss:': 443,
  'socks5:': 1080,
};

function stripBrackets(host: string): string {
  return host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
}

function normalizeProxyProtocol(protocol: string): ProxyProtocol | null {
  switch (protocol.toLowerCase()) {
    case 'http:':
      return 'http:';
    case 'https:':
      return 'https:';
    case 'socks:':
    case 'socks5:':
    case 'socks5h:':
      return 'socks5:';
    default:
      return null;
  }
}

export function parseProxyUrl(
  raw: string,
  fallbackProtocol: ProxyProtocol = 'http:'
): ResolvedProxy | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }

  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
    ? trimmed
    : `${fallbackProtocol}//${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return null;
  }

  const protocol = normalizeProxyProtocol(parsed.protocol);
  if (!protocol || !parsed.hostname) {
    return null;
  }

  const host = stripBrackets(parsed.hostname);
  const port = parsed.port ? Number.parseInt(parsed.port, 10) : DEFAULT_PORTS[protocol];
  if (!Number.isFinite(port) || port <= 0 || port > 65535) {
    return null;
  }

  const username = parsed.username ? decodeURIComponent(parsed.username) : undefined;
  const password = parsed.password ? decodeURIComponent(parsed.password) : undefined;
  const formattedHost = host.includes(':') ? `[${host}]` : host;
  const authPrefix =
    username !== undefined
      ? `${encodeURIComponent(username)}${password !== undefined ? `:${encodeURIComponent(password)}` : ''}@`
      : '';

  return {
    protocol,
    host,
    port,
    uri: `${protocol}//${authPrefix}${formattedHost}:${port}`,
    ...(username !== undefined ? { username } : {}),
    ...(password !== undefined ? { password } : {}),
  };
}

/**
 * Parse a PAC-formatted proxy string returned by `session.defaultSession.resolveProxy(url)`,
 * e.g. `"PROXY 127.0.0.1:7890; SOCKS5 127.0.0.1:7890; DIRECT"`.
 */
export function parsePacProxyString(pacString: string): ResolvedProxy | null {
  if (!pacString) {
    return null;
  }

  for (const rawEntry of pacString.split(';')) {
    const entry = rawEntry.trim();
    if (!entry) continue;

    const upper = entry.toUpperCase();
    if (upper === 'DIRECT') {
      return null;
    }

    const parts = entry.split(/\s+/);
    if (parts.length < 2) continue;

    const directive = parts[0].toUpperCase();
    const authority = parts[1];
    if (directive === 'PROXY' || directive === 'HTTP') {
      const parsed = parseProxyUrl(authority, 'http:');
      if (parsed) return parsed;
    } else if (directive === 'HTTPS') {
      const parsed = parseProxyUrl(authority, 'https:');
      if (parsed) return parsed;
    } else if (directive === 'SOCKS5' || directive === 'SOCKS') {
      const parsed = parseProxyUrl(authority, 'socks5:');
      if (parsed) return parsed;
    }
  }

  return null;
}

function readEnvValue(env: NodeJS.ProcessEnv, key: string): string {
  const lower = env[key.toLowerCase()]?.trim();
  if (lower) return lower;
  return env[key.toUpperCase()]?.trim() ?? '';
}

interface NoProxyEntry {
  hostname: string;
  port: number;
  wildcard: boolean;
}

function parseNoProxyEntries(noProxyValue: string): NoProxyEntry[] {
  const entries: NoProxyEntry[] = [];
  for (const rawEntry of noProxyValue.split(/[,\s]/)) {
    const entry = rawEntry.trim();
    if (!entry) continue;

    let hostname: string;
    let port: number;

    const ipv6WithPort = /^\[(.+)\]:(\d+)$/.exec(entry);
    if (ipv6WithPort) {
      hostname = ipv6WithPort[1];
      port = Number.parseInt(ipv6WithPort[2], 10);
    } else {
      const unbracketed = stripBrackets(entry);
      const colonCount = (unbracketed.match(/:/g) || []).length;
      const hostPort = colonCount === 1 ? /^(.+):(\d+)$/.exec(unbracketed) : null;
      hostname = hostPort ? hostPort[1] : unbracketed;
      port = hostPort ? Number.parseInt(hostPort[2], 10) : 0;
    }

    const wildcard = entry.startsWith('*') && entry !== '*';
    const normalizedHost = hostname
      .replace(/^\*?\./, '')
      .replace(/^(.+)\.$/, '$1')
      .toLowerCase();

    if (normalizedHost) {
      entries.push({ hostname: normalizedHost, port, wildcard });
    }
  }
  return entries;
}

function isBypassedByNoProxy(hostname: string, port: number, noProxyValue: string): boolean {
  if (!noProxyValue) {
    return false;
  }

  let normalizedHost = stripBrackets(hostname).toLowerCase();
  if (normalizedHost.length > 1 && normalizedHost.endsWith('.')) {
    normalizedHost = normalizedHost.slice(0, -1);
  }

  for (const entry of parseNoProxyEntries(noProxyValue)) {
    if (entry.hostname === '*') {
      if (!entry.port || entry.port === port) {
        return true;
      }
      continue;
    }
    if (entry.port && entry.port !== port) {
      continue;
    }
    if (!entry.wildcard && normalizedHost === entry.hostname) {
      return true;
    }
    if (normalizedHost.endsWith(`.${entry.hostname}`)) {
      return true;
    }
  }
  return false;
}

function parseTargetUrl(targetUrl: string | URL): URL | null {
  if (targetUrl instanceof URL) {
    return targetUrl;
  }
  try {
    return new URL(targetUrl);
  } catch {
    return null;
  }
}

function normalizeResolutionUrl(url: URL): string {
  if (url.protocol === 'wss:' || url.protocol === 'ws:') {
    const copy = new URL(url.toString());
    copy.protocol = url.protocol === 'wss:' ? 'https:' : 'http:';
    return copy.toString();
  }
  return url.toString();
}

export function resolveEnvProxyForUrl(
  targetUrl: string | URL,
  env: NodeJS.ProcessEnv = process.env
): EnvProxyResolution {
  const parsed = parseTargetUrl(targetUrl);
  if (!parsed || !parsed.hostname) {
    return { matched: false, proxy: null };
  }

  const normalizedProtocol =
    parsed.protocol === 'wss:' ? 'https:' : parsed.protocol === 'ws:' ? 'http:' : parsed.protocol;
  if (normalizedProtocol !== 'http:' && normalizedProtocol !== 'https:') {
    return { matched: false, proxy: null };
  }

  const port = parsed.port ? Number.parseInt(parsed.port, 10) : DEFAULT_PORTS[normalizedProtocol];
  const noProxy = readEnvValue(env, 'no_proxy');
  if (isBypassedByNoProxy(parsed.hostname, port, noProxy)) {
    return { matched: true, proxy: null };
  }

  const protocolKey = normalizedProtocol === 'https:' ? 'https_proxy' : 'http_proxy';
  const rawProxy = readEnvValue(env, protocolKey) || readEnvValue(env, 'all_proxy');
  if (!rawProxy) {
    return { matched: false, proxy: null };
  }

  const parsedProxy = parseProxyUrl(rawProxy, 'http:');
  if (!parsedProxy) {
    return { matched: false, proxy: null };
  }
  return { matched: true, proxy: parsedProxy };
}

function getElectronSystemProxyResolver(): ((url: string) => Promise<string>) | null {
  try {
    if (typeof app?.isReady !== 'function' || !app.isReady()) {
      return null;
    }
    const defaultSession = session?.defaultSession;
    if (typeof defaultSession?.resolveProxy !== 'function') {
      return null;
    }
    return (url: string) => defaultSession.resolveProxy(url);
  } catch {
    return null;
  }
}

/**
 * Resolve the effective proxy for a target URL.
 * Precedence: loopback direct -> explicit env proxy / NO_PROXY -> OS system proxy via Electron.
 */
export async function resolveProxyForUrl(
  targetUrl: string | URL,
  options: ResolveProxyOptions = {}
): Promise<ResolvedProxy | null> {
  const parsed = parseTargetUrl(targetUrl);
  if (!parsed || !parsed.hostname || isLoopbackHostname(parsed.hostname)) {
    return null;
  }

  const envResolution = resolveEnvProxyForUrl(parsed, options.env ?? process.env);
  if (envResolution.matched) {
    return envResolution.proxy;
  }

  const resolver = options.resolveSystemProxy ?? getElectronSystemProxyResolver();
  if (!resolver) {
    return null;
  }

  try {
    const pacResult = await resolver(normalizeResolutionUrl(parsed));
    return parsePacProxyString(pacResult);
  } catch (error) {
    logWarn('[SystemProxy] Failed to resolve OS proxy:', error);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Global Undici Dispatcher
// ---------------------------------------------------------------------------

const ignoreUndiciDispatcherError = (_error: unknown): void => {};

// Undici can emit an internal Client "error" when terminating a mid-stream fetch body.
// Attaching a no-op listener prevents Node's EventEmitter from turning it into an uncaught exception.
function withUndiciErrorListener<T extends Dispatcher>(dispatcher: T): T {
  if (dispatcher instanceof EventEmitter) {
    EventEmitter.prototype.on.call(dispatcher, 'error', ignoreUndiciDispatcherError);
  }
  return dispatcher;
}

function createUndiciClient(origin: string | URL, options: Client.Options): Client {
  return withUndiciErrorListener(new Client(origin, options));
}

function createUndiciPool(origin: string | URL, options: Pool.Options): Pool {
  return withUndiciErrorListener(
    new Pool(origin, {
      ...options,
      factory: createUndiciClient,
    })
  );
}

function createUndiciOriginDispatcher(origin: string | URL, options: Pool.Options): Dispatcher {
  if (options.connections === 1) {
    return createUndiciClient(origin, options);
  }
  return createUndiciPool(origin, options);
}

function buildDispatchTargetUrl(opts: Dispatcher.DispatchOptions): URL | null {
  if (!opts.origin) {
    return null;
  }
  try {
    const originUrl = opts.origin instanceof URL ? opts.origin : new URL(String(opts.origin));
    const path = typeof opts.path === 'string' && opts.path.length > 0 ? opts.path : '/';
    return new URL(path, originUrl);
  } catch {
    return null;
  }
}

export interface SystemProxyDispatcherOptions {
  env?: NodeJS.ProcessEnv;
  resolveSystemProxy?: (url: string) => Promise<string>;
  idleTimeoutMs?: number;
}

export class SystemProxyDispatcher extends Dispatcher {
  private readonly directAgent: Agent;
  private readonly proxyAgents = new Map<string, ProxyAgent>();
  private readonly envOverride?: NodeJS.ProcessEnv;
  private readonly systemProxyResolverOverride?: (url: string) => Promise<string>;
  private readonly idleTimeoutMs: number;
  private isClosed = false;
  private isDestroyed = false;
  private loggedResolveError = false;

  constructor(options: SystemProxyDispatcherOptions = {}) {
    super();
    this.envOverride = options.env;
    this.systemProxyResolverOverride = options.resolveSystemProxy;
    this.idleTimeoutMs = options.idleTimeoutMs ?? DEFAULT_HTTP_IDLE_TIMEOUT_MS;
    this.directAgent = withUndiciErrorListener(
      new Agent({
        allowH2: false,
        bodyTimeout: this.idleTimeoutMs,
        headersTimeout: this.idleTimeoutMs,
        connect: {
          autoSelectFamilyAttemptTimeout: DEFAULT_AUTO_SELECT_FAMILY_ATTEMPT_TIMEOUT_MS,
        },
        factory: createUndiciOriginDispatcher,
      })
    );
  }

  private getOrCreateProxyAgent(proxy: ResolvedProxy): ProxyAgent {
    const existing = this.proxyAgents.get(proxy.uri);
    if (existing) {
      // Refresh insertion order for simple LRU eviction.
      this.proxyAgents.delete(proxy.uri);
      this.proxyAgents.set(proxy.uri, existing);
      return existing;
    }

    if (this.proxyAgents.size >= MAX_CACHED_PROXY_AGENTS) {
      const oldestKey = this.proxyAgents.keys().next().value;
      if (oldestKey) {
        const evicted = this.proxyAgents.get(oldestKey);
        this.proxyAgents.delete(oldestKey);
        void evicted?.close().catch(() => {});
      }
    }

    // Do not pass `proxyTls` unless the proxy itself uses HTTPS — Undici's
    // Socks5ProxyAgent interprets a truthy `proxyTls` as TLS-wrapped SOCKS5.
    const agent = withUndiciErrorListener(
      new ProxyAgent({
        uri: proxy.uri,
        allowH2: false,
        proxyTunnel: true,
        bodyTimeout: this.idleTimeoutMs,
        headersTimeout: this.idleTimeoutMs,
        clientFactory: createUndiciPool,
        factory: createUndiciOriginDispatcher,
      })
    );
    this.proxyAgents.set(proxy.uri, agent);
    return agent;
  }

  override dispatch(
    opts: Dispatcher.DispatchOptions,
    handler: Dispatcher.DispatchHandler
  ): boolean {
    if (this.isDestroyed) {
      handler.onResponseError?.(null as never, new undiciErrors.ClientDestroyedError());
      return false;
    }
    if (this.isClosed) {
      handler.onResponseError?.(null as never, new undiciErrors.ClientClosedError());
      return false;
    }

    const targetUrl = buildDispatchTargetUrl(opts);
    if (!targetUrl || isLoopbackHostname(targetUrl.hostname)) {
      return this.directAgent.dispatch(opts, handler);
    }

    const envResolution = resolveEnvProxyForUrl(targetUrl, this.envOverride ?? process.env);
    if (envResolution.matched) {
      const target = envResolution.proxy
        ? this.getOrCreateProxyAgent(envResolution.proxy)
        : this.directAgent;
      return target.dispatch(opts, handler);
    }

    const resolver = this.systemProxyResolverOverride ?? getElectronSystemProxyResolver();
    if (!resolver) {
      return this.directAgent.dispatch(opts, handler);
    }

    const resolutionUrl = normalizeResolutionUrl(targetUrl);
    void resolver(resolutionUrl)
      .then(
        (pacString) => parsePacProxyString(pacString),
        (error) => {
          if (!this.loggedResolveError) {
            this.loggedResolveError = true;
            logWarn(
              '[SystemProxy] Falling back to direct connection after resolveProxy error:',
              error
            );
          }
          return null;
        }
      )
      .then((proxy) => {
        if (this.isDestroyed || this.isClosed) {
          handler.onResponseError?.(
            null as never,
            this.isDestroyed
              ? new undiciErrors.ClientDestroyedError()
              : new undiciErrors.ClientClosedError()
          );
          return;
        }
        const target = proxy ? this.getOrCreateProxyAgent(proxy) : this.directAgent;
        try {
          target.dispatch(opts, handler);
        } catch (error) {
          if (typeof handler.onResponseError === 'function') {
            handler.onResponseError(null as never, error as Error);
          } else {
            throw error;
          }
        }
      });

    return true;
  }

  override close(): Promise<void>;
  override close(callback: () => void): void;
  override close(callback?: () => void): Promise<void> | void {
    this.isClosed = true;
    const agents: Dispatcher[] = [this.directAgent, ...this.proxyAgents.values()];
    this.proxyAgents.clear();
    const promise = Promise.all(agents.map((agent) => agent.close())).then(() => undefined);
    if (callback) {
      void promise.finally(callback);
      return;
    }
    return promise;
  }

  override destroy(): Promise<void>;
  override destroy(err: Error | null): Promise<void>;
  override destroy(callback: () => void): void;
  override destroy(err: Error | null, callback: () => void): void;
  override destroy(
    errOrCallback?: Error | null | (() => void),
    maybeCallback?: () => void
  ): Promise<void> | void {
    const err = typeof errOrCallback === 'function' ? null : (errOrCallback ?? null);
    const callback = typeof errOrCallback === 'function' ? errOrCallback : maybeCallback;
    this.isDestroyed = true;
    const agents: Dispatcher[] = [this.directAgent, ...this.proxyAgents.values()];
    this.proxyAgents.clear();
    const promise = Promise.all(agents.map((agent) => agent.destroy(err))).then(() => undefined);
    if (callback) {
      void promise.finally(callback);
      return;
    }
    return promise;
  }
}

let activeSystemProxyDispatcher: SystemProxyDispatcher | null = null;

/**
 * Install the system-proxy-aware Undici dispatcher globally and bind Node's
 * global `fetch` and `WebSocket` onto the same Undici implementation.
 */
export function installSystemProxyDispatcher(): SystemProxyDispatcher {
  if (activeSystemProxyDispatcher) {
    return activeSystemProxyDispatcher;
  }
  const dispatcher = withUndiciErrorListener(new SystemProxyDispatcher());
  setGlobalDispatcher(dispatcher);
  installUndiciGlobals();
  activeSystemProxyDispatcher = dispatcher;
  log('[SystemProxy] Installed global Undici dispatcher with OS/env proxy support');
  return dispatcher;
}

export async function closeSystemProxyDispatcher(): Promise<void> {
  const dispatcher = activeSystemProxyDispatcher;
  activeSystemProxyDispatcher = null;
  if (dispatcher) {
    await dispatcher.close();
  }
}
