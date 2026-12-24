import './pi-oauth-runtime';
import { createLmbpStream } from './lmbp-stream';
import { mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname } from 'path';
import { join } from 'path';
import { getAgentDir, ModelRegistry, ModelRuntime } from '@earendil-works/pi-coding-agent';
import type {
  AuthOperationOptions,
  Credential,
  CredentialInfo,
  CredentialStore,
} from '@earendil-works/pi-ai';

const CODEX_AUTH_SOURCE_FIELD = 'codexAuthSource';

/**
 * OAuth refresh handlers return a fresh credential object without app-specific
 * metadata, which would otherwise strip `codexAuthSource` and break CLI token
 * rotation tracking.
 */
export function preserveOAuthCredentialMetadata(
  current: Credential | undefined,
  next: Credential
): Credential {
  if (current?.type !== 'oauth' || next.type !== 'oauth') {
    return next;
  }
  const currentRecord = current as unknown as Record<string, unknown>;
  const nextRecord = next as unknown as Record<string, unknown>;
  const source = currentRecord[CODEX_AUTH_SOURCE_FIELD];
  if (
    (source === 'codex-cli' || source === 'app') &&
    nextRecord[CODEX_AUTH_SOURCE_FIELD] === undefined
  ) {
    return {
      ...next,
      [CODEX_AUTH_SOURCE_FIELD]: source,
    } as Credential;
  }
  return next;
}

/**
 * In-process credential store shared with ModelRuntime.
 * Synchronous get/set/remove keep the existing Codex login helpers and tests
 * working; ModelRuntime uses the async CredentialStore methods for refresh.
 */
class SharedCredentialStore implements CredentialStore {
  private data: Record<string, Credential> = {};
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly authPath: string) {
    this.reload();
  }

  reload(): void {
    try {
      const parsed = JSON.parse(readFileSync(this.authPath, 'utf8')) as unknown;
      this.data =
        parsed && typeof parsed === 'object' && !Array.isArray(parsed)
          ? (parsed as Record<string, Credential>)
          : {};
    } catch {
      this.data = {};
    }
  }

  get(providerId: string): Credential | undefined {
    return this.data[providerId];
  }

  set(providerId: string, credential: Credential): void {
    this.data[providerId] = credential;
    this.flush();
  }

  remove(providerId: string): void {
    delete this.data[providerId];
    this.flush();
  }

  async read(providerId: string): Promise<Credential | undefined> {
    return this.data[providerId];
  }

  async list(): Promise<readonly CredentialInfo[]> {
    return Object.entries(this.data).map(([providerId, credential]) => ({
      providerId,
      type: credential.type,
    }));
  }

  async modify(
    providerId: string,
    fn: (current: Credential | undefined) => Promise<Credential | undefined>,
    _options?: AuthOperationOptions
  ): Promise<Credential | undefined> {
    const run = this.queue.then(async () => {
      const current = this.data[providerId];
      const next = await fn(current);
      if (next === undefined) return current;
      const merged = preserveOAuthCredentialMetadata(current, next);
      this.data[providerId] = merged;
      this.flush();
      return merged;
    });
    this.queue = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  async delete(providerId: string): Promise<void> {
    this.remove(providerId);
  }

  private flush(): void {
    mkdirSync(dirname(this.authPath), { recursive: true });
    writeFileSync(this.authPath, JSON.stringify(this.data, null, 2), { mode: 0o600 });
  }
}

const sharedCredentials = new SharedCredentialStore(join(getAgentDir(), 'auth.json'));
let sharedModelRuntime: Promise<ModelRuntime> | null = null;

export function getSharedAuthStorage(): SharedCredentialStore {
  return sharedCredentials;
}

export function getSharedModelRuntime(): Promise<ModelRuntime> {
  sharedModelRuntime ??= ModelRuntime.create({
    credentials: sharedCredentials,
    refreshOnCreate: false,
  });
  return sharedModelRuntime;
}

export async function getProviderApiKey(providerId: string): Promise<string | undefined> {
  const runtime = await getSharedModelRuntime();
  // Recover an OAuth provider masked by an old one-shot runtime override.
  if (
    providerId === 'openai-codex' &&
    runtime.getProviderAuthStatus(providerId).source === 'runtime'
  ) {
    await runtime.removeRuntimeApiKey(providerId);
  }
  const result = await runtime.getAuth(providerId);
  return result?.auth.apiKey;
}

export async function createSessionModelRuntime(
  modelProvider: string,
  apiKey?: string,
  onLmbpActivity?: (signal: AbortSignal) => void
): Promise<ModelRuntime> {
  if (!apiKey || modelProvider === 'openai-codex') return getSharedModelRuntime();

  // The SDK looks up the key again on each request, including retries.
  const runtime = await ModelRuntime.create({
    credentials: sharedCredentials,
    refreshOnCreate: false,
  });
  if (modelProvider === 'lmbp' && onLmbpActivity) {
    runtime.registerProvider(modelProvider, {
      api: 'anthropic-messages',
      streamSimple: createLmbpStream(onLmbpActivity),
    });
  } else if (!runtime.getProvider(modelProvider)) {
    runtime.registerProvider(modelProvider, { name: modelProvider });
  }
  await runtime.setRuntimeApiKey(modelProvider, apiKey);
  return runtime;
}

export { ModelRegistry, ModelRuntime };
