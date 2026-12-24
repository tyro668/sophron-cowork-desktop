export type DesktopAuthEnvironment = 'dev' | 'prod';

export const DESKTOP_AUTH_ORIGINS: Record<DesktopAuthEnvironment, string> = {
  dev: 'http://127.0.0.1:3000',
  prod: 'https://api.sophron.ai',
};

export function getDesktopAuthEnvironment(): DesktopAuthEnvironment {
  return process.env.VITE_DEV_SERVER_URL ? 'dev' : 'prod';
}

export function normalizeDesktopAuthOrigin(value: string | null | undefined): string {
  return value?.trim().replace(/\/+$/, '') ?? '';
}

export function resolveDesktopAuthOrigin(configuredOrigin?: string | null): string {
  const configured = normalizeDesktopAuthOrigin(configuredOrigin);
  if (configured) {
    return configured;
  }

  const environmentOverride = normalizeDesktopAuthOrigin(process.env.SOPHRON_DESKTOP_AUTH_ORIGIN);
  if (environmentOverride) {
    return environmentOverride;
  }

  return DESKTOP_AUTH_ORIGINS[getDesktopAuthEnvironment()];
}

export function resolveDesktopLlmBaseUrl(configuredOrigin?: string | null): string {
  return `${resolveDesktopAuthOrigin(configuredOrigin)}/api/llm/v1`;
}

/** The data-only issuer is opt-in and must never become the desktop LLM base URL. */
export function resolveAnalysisOrigin(): string | undefined {
  const value = process.env.SOPHRON_ANALYSIS_ORIGIN?.trim();
  if (!value) return undefined;
  const url = URL.parse(value);
  const local = url && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (
    !url ||
    !(url.protocol === 'https:' || (local && url.protocol === 'http:')) ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash ||
    !/^https?:\/\/[^/?#\\\s@]+\/*$/i.test(value)
  ) {
    throw new Error('SOPHRON_ANALYSIS_ORIGIN must be an HTTPS origin or an HTTP loopback origin');
  }
  return url.origin;
}
